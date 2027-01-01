// Challenges a running console with scores it has never seen: node scripts/challenge.cjs [seed]
// Expected answers come from plain recursion over the verifier's rules, not from the planner.
const { call, logins, perform, findScore } = require("./client.cjs"),
  { verify, makeRules } = require("./verify.cjs"),
  { replay } = require("./replay.cjs");
const model = require("../data/model.json"),
  publicScores = [require("../data/orbit.json"), require("../data/tide.json")];
let seed = Number(process.argv[2]) || (Date.now() % 1e6) + 1,
  failed = 0;
const first = seed;
const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail}`);
};
const worse = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
function exhaustive(score) {
  const R = makeRules(score, model),
    memo = new Map();
  const go = (s) => {
    if (s.tick === R.H)
      return s.cells.join() === score.home.join() ? [0, 0] : null;
    const k = `${s.tick}|${s.cells}|${s.fault}`;
    if (memo.has(k)) return memo.get(k);
    let best = null;
    for (const t of R.targets(s.cells)) {
      let worst = [-1, -1];
      for (const o of R.outcomes(s, t)) {
        const r = R.play(s, t, o),
          v = r.violation ? null : go(r.next);
        if (!v) {
          worst = null;
          break;
        }
        const c = [v[0] + r.cost[0], v[1] + r.cost[1]];
        if (worse(c, worst)) worst = c;
      }
      if (worst && (!best || worse(best, worst))) best = worst;
    }
    memo.set(k, best);
    return best;
  };
  return go({ tick: 0, cells: score.home, previous: null, fault: false });
}
/** Changes one or two things in a public score, as an examiner would. */
function variation(i) {
  const s = structuredClone(publicScores[i % 2]);
  s.title = `Challenge ${first}-${i}`;
  for (let n = 0; n <= rnd(2); n++) {
    const kind = rnd(5);
    if (kind === 0) s.haze[rnd(s.haze.length)] = rnd(26);
    if (kind === 1) s.cues.splice(rnd(s.cues.length), 1);
    if (kind === 2) s.blocked.pop();
    if (kind === 3)
      s.seal = [...new Set([rnd(10), rnd(10), rnd(10)])].sort((a, b) => a - b);
    if (kind === 4) {
      const mask = s.cues[0].masks[rnd(3)];
      if (mask.length > 1) mask.pop();
    }
  }
  return s;
}
const pair = (v) => v && [v.energy, v.loss];
async function scores(tokens) {
  const all = Array.from({ length: 16 }, (_, i) => variation(i));
  let possible = 0;
  for (let i = 0; i < all.length; i += 4)
    await Promise.all(
      all.slice(i, i + 4).map(async (score) => {
        const body = { score },
          [a, c] = await Promise.all([
            call("api/scores/analyse", { token: tokens.critic, body }),
            call("api/scores/certificate", { token: tokens.critic, body }),
          ]);
        const mine = exhaustive(score),
          theirs = a.ok ? pair(a.data.guaranteed) : "status " + a.status;
        if (mine) possible++;
        const v = c.ok && verify(score, model, c.data.certificate);
        check(
          score.title,
          JSON.stringify(mine) === JSON.stringify(theirs) && v.valid,
          `expected ${mine ?? "impossible"}, got ${theirs ?? "impossible"}, certificate ${v ? v.verdict + (v.valid ? "" : " REJECTED: " + v.rejectedClaim) : "status " + c.status}`,
        );
      }),
    );
  console.log(`     ${possible} of ${all.length} can be guaranteed`);
}
async function shows(tokens) {
  const runs = await Promise.all([
    perform(`challenge-${first}-a`, "The Twins", (beat, moving) =>
      beat === 3 ? moving[0] : -1,
    ),
    perform(`challenge-${first}-b`, "The Ferryman", (beat, moving) =>
      beat === 5 ? moving.at(-1) : -1,
    ),
  ]);
  for (const [i, r] of runs.entries()) {
    const again = replay(r.journal);
    check(
      `show challenge-${first}-${"ab"[i]} with a stall`,
      r.state.phase === "Published" && again.agrees,
      `${r.report.total.energy} energy, ${r.report.total.loss} loss, journal replayed`,
    );
  }
}
async function commands(tokens) {
  const id = `challenge-${first}-c`,
    d = tokens.director,
    path = "api/show/" + id;
  const scoreId = await findScore("The Twins", d);
  await call("api/shows", { token: d, body: { id, scoreId } });
  const send = (body, token = d) =>
    call(path, { token, body: { key: crypto.randomUUID(), ...body } });
  const open = { action: "open", version: 0, key: crypto.randomUUID() };
  const same = await Promise.all(Array.from({ length: 5 }, () => send(open)));
  check(
    "five copies of one command, one result",
    same.every((r) => r.status === 200 && r.data.version === 1),
  );
  const queue = { action: "queue", version: 1, target: [3, 5, 16] };
  const expect = async (name, status, body, token) => {
    const r = await send(body, token);
    check(name, r.status === status, `${r.status}, expected ${status}`);
  };
  await expect("operator cannot direct", 403, queue, tokens.operator);
  await expect("no session", 401, queue, "");
  await expect("target of two cubes", 400, { ...queue, target: [3, 5] });
  await expect("cell 18", 400, { ...queue, target: [3, 5, 18] });
  await expect("unknown field", 400, { ...queue, cells: [1, 2, 3] });
  await expect("text as version", 400, { ...queue, version: "1" });
  await expect("possible but not guaranteed", 409, {
    ...queue,
    target: [0, 1, 7],
  });
  await expect("old version", 409, { ...queue, version: 0 });
  await expect(
    "publish too early",
    409,
    { action: "publish", version: 1 },
    tokens.critic,
  );
  const race = await Promise.all(Array.from({ length: 8 }, () => send(queue)));
  const won = race.filter((r) => r.status === 200).length;
  check(
    "eight directors at once, one accepted",
    won === 1 && race.every((r) => [200, 409].includes(r.status)),
    race.map((r) => r.status).join(" "),
  );
  await expect(
    "stall of a cube that waits",
    409,
    { action: "record", version: 2, stall: 2 },
    tokens.operator,
  );
  const s = await call(path, { token: d });
  check(
    "nothing refused was recorded",
    s.data.version === 2,
    "v" + s.data.version,
  );
  // The console reports a show nobody made as Dark at version 0, not as an error.
  const missing = (await call("api/show/never-made", { token: d })).data;
  check(
    "a show nobody made is Dark and marked as not existing",
    missing.phase === "Dark" &&
      missing.version === 0 &&
      missing.exists === false,
  );
}
(async () => {
  console.log("Seed", first);
  const tokens = await logins();
  await Promise.all([scores(tokens), shows(tokens), commands(tokens)]);
  console.log(failed ? `${failed} FAILED` : "All checks passed");
  process.exitCode = failed ? 1 : 0;
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
