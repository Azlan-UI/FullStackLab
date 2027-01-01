// Seeded load: 1,000 operations from 20 clients, with at least 100 decisions on independent shows.
// node scripts/load.cjs <healthy|interrupted> [seed]
// "interrupted" stops one replica partway and starts it again through Docker Compose.
const fs = require("node:fs");
const { execFile } = require("node:child_process");
const {
  call,
  request,
  logins,
  findScore,
  deskFor,
  base,
} = require("./client.cjs");
const { replay } = require("./replay.cjs");
const mode = process.argv[2] || "healthy",
  seed = Number(process.argv[3] || 2026);
const OPS = 1000,
  CLIENTS = 20;
let x = seed;
const random = () => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296;
const rank = (a, q) =>
  +[...a].sort((m, n) => m - n)[Math.ceil(a.length * q) - 1].toFixed(1);
const docker = (...a) =>
  new Promise((ok) =>
    execFile(
      "docker",
      ["compose", "-p", process.env.PROJECT || "parallax", ...a],
      (e, o, s) => ok(e ? s : o),
    ),
  );
(async () => {
  const tokens = await logins(),
    scoreId = await findScore("The Twins", tokens.critic),
    script = JSON.parse(fs.readFileSync("data/premiere.json"));
  const run = `load-${mode}-${Date.now().toString(36)}`,
    shows = Array.from({ length: CLIENTS }, (_, i) => `${run}-${i}`);
  for (const id of shows)
    await request("api/shows", tokens.director, { id, scoreId });
  await request(`api/show/${shows[0]}/plan`, tokens.critic);
  // 100 warm reads, one at a time, before the mixed run.
  await request("api/show/premiere", tokens.critic);
  const warm = [];
  for (let i = 0; i < 100; i++) {
    const t = performance.now();
    await request("api/show/premiere", tokens.critic);
    warm.push(performance.now() - t);
  }
  // The same seed always gives the same plan of work.
  const work = shows.map((id) =>
    Array.from({ length: OPS / CLIENTS }, (_, n) =>
      n % 7 === 0
        ? "decide"
        : n % 25 === 24
          ? "stale"
          : ["show", "plan", "analysis", "events"][Math.floor(random() * 4)],
    ),
  );
  const reads = [],
    writes = [],
    perNode = {},
    versions = Object.fromEntries(shows.map((s) => [s, 0]));
  let failures = 0,
    conflicts = 0,
    decisions = 0,
    retries = 0,
    recovered = 0,
    unexpected = 0,
    done = 0,
    lost = null,
    back = null;
  const count = (r) => {
    perNode[r.node ?? "edge"] = (perNode[r.node ?? "edge"] ?? 0) + 1;
  };
  let stopping;
  const disturb = async () => {
    lost = Date.now();
    await docker("stop", "-t", "1", "west");
    await new Promise((r) =>
      setTimeout(r, Number(process.env.OUTAGE_MS || 25000)),
    );
    await docker("start", "west");
    while (!(await docker("ps", "west")).includes("healthy"))
      await new Promise((r) => setTimeout(r, 500));
    back = Date.now();
  };
  const began = Date.now();
  await Promise.all(
    shows.map(async (id, k) => {
      for (const op of work[k]) {
        const t = performance.now();
        if (op === "decide" || op === "stale") {
          const c =
            op === "stale"
              ? { action: "open", version: 0 }
              : script[versions[id]];
          const body = {
            ...c,
            version: op === "stale" ? 0 : versions[id],
            key: crypto.randomUUID(),
          };
          let r,
            tries = 0;
          // A lost reply is retried with the same key, which is what makes the retry safe.
          do {
            r = await call(`api/show/${id}`, {
              token: tokens[deskFor(c.action)],
              body,
            }).catch(() => ({ status: 0 }));
            if (r.status === 0 || r.status >= 502) {
              retries++;
              await new Promise((s) => setTimeout(s, 150));
            }
          } while ((r.status === 0 || r.status >= 502) && ++tries < 8);
          writes.push(performance.now() - t);
          count(r);
          if (r.status === 409 && op === "stale") conflicts++;
          else if (r.ok) {
            decisions++;
            if (tries) recovered++;
            versions[id] = r.data.version;
          } else if (r.status === 409) unexpected++;
          else failures++;
        } else {
          const r = await call(
            `api/show/${id}${op === "show" ? "" : "/" + op}`,
            { token: tokens.critic },
          ).catch(() => ({ status: 0 }));
          reads.push(performance.now() - t);
          count(r);
          if (!r.ok) failures++;
        }
        if (++done === 300 && mode === "interrupted") stopping = disturb();
        // Paced, so the interrupted run keeps working while one replica is away.
        if (mode === "interrupted" || process.env.PACE)
          await new Promise((s) =>
            setTimeout(s, Number(process.env.PACE || 400)),
          );
      }
    }),
  );
  const seconds = (Date.now() - began) / 1000;
  await stopping;
  const journals = await Promise.all(
    shows.map((id) => request(`api/show/${id}/journal`, tokens.critic)),
  );
  const recorded = journals.reduce((n, j) => n + j.events.length, 0);
  const all = [...reads, ...writes];
  const result = {
    at: new Date().toISOString(),
    base,
    mode,
    seed,
    clients: CLIENTS,
    operations: done,
    seconds: +seconds.toFixed(1),
    perSecond: +(done / seconds).toFixed(1),
    warmReads: {
      count: warm.length,
      p50: rank(warm, 0.5),
      p95: rank(warm, 0.95),
    },
    all: { p50: rank(all, 0.5), p95: rank(all, 0.95) },
    reads: {
      count: reads.length,
      p50: rank(reads, 0.5),
      p95: rank(reads, 0.95),
    },
    writes: {
      count: writes.length,
      p50: rank(writes, 0.5),
      p95: rank(writes, 0.95),
    },
    failures,
    failureRate: failures / done,
    expectedConflicts: conflicts,
    unexpectedConflicts: unexpected,
    retries,
    recoveredByRetry: recovered,
    perInstance: perNode,
    redundancyLostSeconds: back ? +((back - lost) / 1000).toFixed(1) : 0,
    reconciliation: {
      accepted: decisions,
      journalEntries: recorded,
      agrees: recorded === decisions,
      replayed: journals.every((j) => replay(j).agrees),
    },
  };
  result.passed =
    result.all.p95 < 500 &&
    result.failureRate < 0.01 &&
    decisions >= 100 &&
    result.reconciliation.agrees &&
    result.reconciliation.replayed &&
    !unexpected;
  console.log(JSON.stringify(result, null, 2));
  if (process.env.OUT)
    fs.writeFileSync(process.env.OUT, JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
