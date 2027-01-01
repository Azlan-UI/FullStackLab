// Evidence from a scratch database: upgrade with existing data, locking, and the query plan.
// node scripts/database-drill.cjs <scratch DATABASE_URL>   (creates and fills tables there)
const { Client } = require("pg");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const connectionString = process.argv[2];
if (!/scratch/.test(connectionString || ""))
  throw Error("Pass the address of a database whose name contains 'scratch'");
const open = async () => {
  const c = new Client({ connectionString });
  await c.connect();
  return c;
};
const migrate = () =>
  execFileSync(process.execPath, ["dist/migrate.js"], {
    env: { ...process.env, DATABASE_URL: connectionString },
  })
    .toString()
    .trim();
(async () => {
  const a = await open(),
    b = await open(),
    out = (...x) => console.log(...x);
  out("# 1. Upgrade of a database made by the starter");
  const before = (
    await a.query(
      "SELECT (SELECT count(*) FROM show) shows, (SELECT count(*) FROM decision) decisions, (SELECT md5(string_agg(command||snapshot, '' ORDER BY seq)) FROM decision) AS content",
    )
  ).rows[0];
  const old = (
    await a.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='show' ORDER BY 1",
    )
  ).rows.map((r) => r.column_name);
  out("before:", before, "show columns:", old.join(", "));
  out(migrate());
  out("again:", migrate());
  const after = (
    await a.query(
      "SELECT (SELECT count(*) FROM show) shows, (SELECT count(*) FROM decision) decisions, (SELECT count(*) FROM score) scores",
    )
  ).rows[0];
  const cols = (
    await a.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='show' ORDER BY 1",
    )
  ).rows.map((r) => r.column_name);
  out("after:", after, "show columns:", cols.join(", "));
  const s = (await a.query("SELECT id, state FROM show ORDER BY id LIMIT 1"))
    .rows[0];
  out("existing show:", s.id, s.state);

  out("\n# 2. Two independent connections compete for one show");
  await a.query("BEGIN");
  await a.query("SELECT 1 FROM show WHERE id=$1 FOR UPDATE", [s.id]);
  out(
    "A holds the row for",
    s.id,
    "pid",
    (await a.query("SELECT pg_backend_pid() p")).rows[0].p,
  );
  await b.query("BEGIN");
  await b.query("SET LOCAL lock_timeout='1s'");
  let t = Date.now();
  await b
    .query("SELECT 1 FROM show WHERE id=$1 FOR UPDATE", [s.id])
    .catch((e) =>
      out(
        `B stopped waiting after ${Date.now() - t} ms: ${e.code} ${e.message}`,
      ),
    );
  await b.query("ROLLBACK");
  await b.query("BEGIN");
  t = Date.now();
  const wait = b.query("SELECT 1 FROM show WHERE id=$1 FOR UPDATE", [s.id]);
  setTimeout(() => a.query("COMMIT"), 300);
  await wait;
  out(`B waited ${Date.now() - t} ms and continued when A committed`);
  await b.query("COMMIT");

  out("\n# 3. Journal query on a synthetic dataset");
  await a.query(
    `INSERT INTO show (${cols.includes("score_id") ? "id,state,score_id,model_id" : "id,state"}) SELECT 'synthetic-'||g, '{}'${cols.includes("score_id") ? ",(SELECT score_id FROM show LIMIT 1),(SELECT model_id FROM show LIMIT 1)" : ""} FROM generate_series(1,20000) g`,
  );
  await a.query(
    `INSERT INTO decision (show,version,actor,key,command,snapshot,"at",score_id,model_id) SELECT 'synthetic-'||g, v, 'director', 'k'||v, '{}', '{}', '2026-01-01', (SELECT score_id FROM show LIMIT 1), (SELECT model_id FROM show LIMIT 1) FROM generate_series(1,20000) g, generate_series(1,19) v`,
  );
  await a.query("ANALYZE");
  out("rows:", (await a.query("SELECT count(*) FROM decision")).rows[0].count);
  const q = `EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM decision WHERE show='synthetic-777' ORDER BY version`;
  const plan = async () =>
    (await a.query(q)).rows.map((r) => r["QUERY PLAN"]).join("\n");
  out(await plan());
  await a.query("BEGIN");
  await a.query("SET LOCAL enable_indexscan=off");
  await a.query("SET LOCAL enable_bitmapscan=off");
  out("\nWithout the index:\n" + (await plan()));
  await a.query("ROLLBACK");
  await a.end();
  await b.end();
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
