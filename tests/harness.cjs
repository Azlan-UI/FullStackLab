// Starts real console processes on spare ports against real PostgreSQL and Redis.
const { spawn } = require("node:child_process");
const { randomUUID, randomBytes } = require("node:crypto");
const { Client } = require("pg");
const DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://lab:lab@localhost:5432/parallax";
const REDIS_URL = process.env.REDIS_URL || "redis://127.0.0.1:6379";
const secret = process.env.JWT_SECRET || randomBytes(32).toString("hex");
const passwords = {
  DIRECTOR_PASSWORD: "director-test",
  OPERATOR_PASSWORD: "operator-test",
  CRITIC_PASSWORD: "critic-test",
};
async function start(port, extra = {}) {
  const child = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...process.env,
      DATABASE_URL,
      REDIS_URL,
      JWT_SECRET: secret,
      ...passwords,
      PORT: String(port),
      INSTANCE_ID: "test-" + port,
      ...extra,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let errors = "";
  child.stderr.on("data", (d) => (errors += d));
  const base = "http://127.0.0.1:" + port;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null)
      throw Error("Console stopped: " + errors.slice(0, 600));
    if (
      await fetch(base + "/health").then(
        (r) => r.ok,
        () => false,
      )
    )
      return { base, stop: () => child.kill() };
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Console did not start: " + errors.slice(0, 600));
}
const api = (base) => async (path, token, body, headers) => {
  const r = await fetch(base + "/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...headers,
    },
    body: body && (typeof body === "string" ? body : JSON.stringify(body)),
  });
  return {
    status: r.status,
    data: await r.json().catch(() => null),
    headers: r.headers,
  };
};
const pg = async () => {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
};
const scoreIdOf = (f) =>
  require("../dist/tower").scoreId(require(`../data/${f}.json`));
module.exports = {
  scoreIdOf,
  start,
  api,
  pg,
  passwords,
  DATABASE_URL,
  key: randomUUID,
  secret,
  name: (p) => p + "-" + randomUUID().slice(0, 8),
};
