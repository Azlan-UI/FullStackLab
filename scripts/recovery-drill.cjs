// Cache, outage, interruption and backup evidence against the running Compose stack.
// node scripts/recovery-drill.cjs        (PROJECT names the Compose project, default parallax)
const { execFileSync } = require("node:child_process");
const { call, request, logins, findScore } = require("./client.cjs");
const { replay } = require("./replay.cjs");
const project = process.env.PROJECT || "parallax";
const dc = (...a) =>
  execFileSync("docker", ["compose", "-p", project, ...a], {
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 1e8,
  });
const show = (label, r) =>
  console.log(
    label.padEnd(44),
    "status",
    r.status,
    "| version",
    r.data.version ?? "-",
    "| cache",
    r.cache ?? "-",
    "| node",
    r.node ?? "-",
    r.ok ? "" : `| ${r.data.error}: ${r.data.message}`,
  );
(async () => {
  const tok = await logins(),
    id = "drill-" + Date.now().toString(36),
    path = "api/show/" + id,
    read = () => call(path, { token: tok.critic });
  await request("api/shows", tok.director, {
    id,
    scoreId: await findScore("The Twins", tok.director),
  });
  const send = (who, body) => call(path, { token: tok[who], body });
  console.log("# 1. Cache: cold, warm, and after an accepted decision");
  show(
    "open",
    await send("director", {
      action: "open",
      version: 0,
      key: crypto.randomUUID(),
    }),
  );
  show("cold read", await read());
  show("warm read", await read());
  const key = crypto.randomUUID(),
    queue = { action: "queue", version: 1, target: [3, 5, 16], key };
  show("queue", await send("director", queue));
  show("read after the decision", await read());
  show("warm again", await read());
  console.log("\n# 2. Redis outage");
  dc("stop", "cache");
  await new Promise((r) => setTimeout(r, 500));
  show("read without Redis", await read());
  show("health without Redis", await call("health"));
  dc("start", "cache");
  await new Promise((r) => setTimeout(r, 3000));
  show("read after Redis returned", await read());
  console.log(
    "\n# 3. Interrupted performance: both replicas restart while an instruction is pending",
  );
  dc("restart", "east", "west");
  dc(
    "up",
    "-d",
    "--no-build",
    "--wait",
    "--wait-timeout",
    "60",
    "east",
    "west",
  );
  const held = await read();
  show("state after the restart", held);
  console.log("phase", held.data.phase, "pending", held.data.pending.join(","));
  const again = await send("director", queue);
  show("repeated queue, same key", again);
  console.log(
    "replayed:",
    again.replayed,
    "events:",
    (await request(path + "/events", tok.critic)).length,
  );
  show(
    "director tries to record",
    await send("director", {
      action: "record",
      version: 2,
      stall: 0,
      key: crypto.randomUUID(),
    }),
  );
  show(
    "operator resumes",
    await send("operator", {
      action: "record",
      version: 2,
      stall: 0,
      key: crypto.randomUUID(),
    }),
  );
  console.log("\n# 4. PostgreSQL outage is not the same as an unopened show");
  dc("stop", "-t", "2", "db");
  show("existing show, database down", await read());
  show("health, database down", await call("health"));
  dc("start", "db");
  for (let i = 0; i < 40 && !(await call("health").catch(() => ({}))).ok; i++)
    await new Promise((r) => setTimeout(r, 500));
  show("existing show, database back", await read());
  show(
    "show that was never opened",
    await call("api/show/never-opened", { token: tok.critic }),
  );
  console.log(
    "\n# 5. Backup restored into a separate PostgreSQL instance, then replayed",
  );
  const dump = dc(
      "exec",
      "-T",
      "db",
      "pg_dump",
      "-U",
      "stage",
      "-d",
      "stage",
      "-Fc",
    ),
    box = project + "-restore",
    d = (a, input) =>
      execFileSync("docker", a, {
        input,
        maxBuffer: 1e8,
        stdio: ["pipe", "pipe", "ignore"],
      }).toString();
  d([
    "run",
    "-d",
    "--rm",
    "--name",
    box,
    "-e",
    "POSTGRES_PASSWORD=restore-only",
    "-e",
    "POSTGRES_USER=stage",
    "postgres:17-alpine",
  ]);
  try {
    for (let i = 0; i < 60; i++) {
      try {
        d(["exec", box, "pg_isready", "-h", "127.0.0.1", "-U", "stage"]);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    d(
      [
        "exec",
        "-i",
        box,
        "pg_restore",
        "-U",
        "stage",
        "-d",
        "stage",
        "--exit-on-error",
      ],
      dump,
    );
    const sql = (q) =>
      d(["exec", box, "psql", "-U", "stage", "-d", "stage", "-Atc", q]).trim();
    console.log(
      "backup bytes",
      dump.length,
      "| restored shows",
      sql("SELECT count(*) FROM show"),
      "| decisions",
      sql("SELECT count(*) FROM decision"),
    );
    for (const name of ["premiere", "encore", id]) {
      const j = JSON.parse(
        sql(
          `SELECT json_build_object('show', s.id, 'scoreId', s.score_id, 'modelId', s.model_id, 'score', c.body::json, 'model', m.body::json, 'state', s.state::json, 'events', (SELECT json_agg(json_build_object('version', version, 'actor', actor, 'command', command::json, 'snapshot', snapshot::json) ORDER BY version) FROM decision WHERE show = s.id)) FROM show s JOIN score c ON c.id = s.score_id JOIN model m ON m.id = s.model_id WHERE s.id = '${name}'`,
        ),
      );
      const r = replay(j),
        live = await request(`api/show/${name}/journal`, tok.critic);
      console.log(
        name.padEnd(18),
        "restored version",
        r.state.version,
        r.state.phase,
        "| replay agrees",
        r.agrees,
        "| equals the live journal",
        JSON.stringify(live.events.map((e) => e.snapshot)) ===
          JSON.stringify(j.events.map((e) => e.snapshot)),
      );
    }
  } finally {
    d(["stop", "-t", "1", box]);
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
