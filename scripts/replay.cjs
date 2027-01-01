// Rebuilds a performance from an exported journal: node scripts/replay.cjs <journal.json> [version]
// Uses the verifier's rules, not the application's, so agreement is evidence.
const fs = require("node:fs");
const { makeRules } = require("./verify.cjs");
function replay(j, at = j.events.length) {
  if (!Number.isInteger(at) || at < 0 || at > j.events.length)
    throw Error("Unknown version");
  const R = makeRules(j.score, j.model);
  const s = {
    phase: "Dark",
    version: 0,
    pending: [],
    cells: j.score.home,
    previous: null,
    tick: 0,
    energy: 0,
    loss: 0,
    fault: false,
  };
  const desk = {
    open: "director",
    queue: "director",
    record: "operator",
    submit: "director",
    publish: "critic",
  };
  let divergence = null;
  const fail = (v, why) => {
    divergence ??= { version: v, reason: why };
  };
  for (const e of j.events.slice(0, at)) {
    const c = e.command,
      v = e.version;
    if (v !== s.version + 1 || c.version !== s.version) {
      fail(v, "versions are not consecutive");
      break;
    }
    if (desk[c.action] !== e.actor) {
      fail(v, `${e.actor} may not ${c.action}`);
      break;
    }
    if (c.action === "open" && s.phase === "Dark") s.phase = "Live";
    else if (c.action === "queue" && s.phase === "Live") {
      if (!R.targets(s.cells).some((t) => t.join() === c.target.join())) {
        fail(v, "impossible instruction");
        break;
      }
      s.pending = c.target;
      s.phase = "Pending";
    } else if (c.action === "record" && s.phase === "Pending") {
      if (!R.outcomes(s, s.pending).includes(c.stall)) {
        fail(v, "forbidden outcome");
        break;
      }
      const r = R.play(s, s.pending, c.stall);
      if (r.violation) {
        fail(v, r.violation);
        break;
      }
      Object.assign(s, {
        previous: s.cells,
        cells: r.next.cells,
        tick: r.next.tick,
        fault: r.next.fault,
        energy: s.energy + r.cost[0],
        loss: s.loss + r.cost[1],
        pending: [],
        phase: "Live",
      });
    } else if (c.action === "submit" && s.phase === "Live" && s.tick === R.H)
      s.phase = "Review";
    else if (c.action === "publish" && s.phase === "Review")
      s.phase = "Published";
    else {
      fail(v, `${c.action} is not available while ${s.phase}`);
      break;
    }
    s.version = v;
    for (const k of Object.keys(s))
      if (JSON.stringify(s[k]) !== JSON.stringify(e.snapshot[k])) {
        fail(v, `stored ${k} differs`);
        break;
      }
    if (divergence) break;
  }
  const compared = at === j.events.length && j.state;
  const differs = compared
    ? Object.keys(s).filter(
        (k) => JSON.stringify(s[k]) !== JSON.stringify(j.state[k]),
      )
    : [];
  if (differs.length)
    fail(s.version, `published ${differs.join(", ")} differs`);
  return {
    show: j.show,
    scoreId: j.scoreId,
    modelId: j.modelId,
    state: s,
    divergence,
    agrees: !divergence,
  };
}
module.exports = { replay };
if (require.main === module) {
  const r = replay(
    JSON.parse(fs.readFileSync(process.argv[2])),
    process.argv[3] === undefined ? undefined : Number(process.argv[3]),
  );
  console.log(JSON.stringify(r, null, 2));
  if (!r.agrees) process.exitCode = 1;
}
