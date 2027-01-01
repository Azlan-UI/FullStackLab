// Small HTTP client shared by the command-line tools.
const base = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(
  /\/$/,
  "",
);
async function call(path, { token, body, headers, timeout = 15000 } = {}) {
  const r = await fetch(base + "/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...headers,
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { message: text.slice(0, 200) };
  }
  return {
    status: r.status,
    ok: r.ok,
    data,
    node: r.headers.get("x-node"),
    cache: r.headers.get("x-cache"),
    request: r.headers.get("x-request-id"),
    replayed: r.headers.get("x-replayed"),
  };
}
async function request(path, token, body) {
  const r = await call(path, { token, body });
  if (!r.ok) throw Error(r.status + " " + JSON.stringify(r.data));
  return r.data;
}
async function login(name) {
  return (
    await request("login", "", {
      name,
      password:
        process.env[name.toUpperCase() + "_PASSWORD"] || name + "-local",
    })
  ).token;
}
const logins = async () => ({
  director: await login("director"),
  operator: await login("operator"),
  critic: await login("critic"),
});
const deskFor = (action) =>
  action === "record"
    ? "operator"
    : action === "publish"
      ? "critic"
      : "director";
/** The identity of a shipped score. Titles are not unique: a revision may keep one. */
async function findScore(title, token) {
  const score = ["orbit", "tide"]
    .map((f) => require(`../data/${f}.json`))
    .find((s) => s.title === title);
  if (!score) throw Error("No shipped score called " + title);
  return (await request("api/scores/validate", token, { score })).id;
}
/** Plays a command file through the three desks. */
async function field(actions, id, title) {
  const tokens = await logins(),
    path = "api/show/" + id;
  if (title)
    await request("api/shows", tokens.director, {
      id,
      scoreId: await findScore(title, tokens.director),
    });
  let s = await request(path, tokens.director);
  if (s.version !== 0) throw Error("Choose an unopened show");
  for (const cmd of actions)
    s = await request(path, tokens[deskFor(cmd.action)], {
      ...cmd,
      key: crypto.randomUUID(),
      version: s.version,
    });
  return {
    state: s,
    journal: await request(path + "/journal", tokens.critic),
    report: await request(path + "/report", tokens.critic),
    tokens,
  };
}
/** Plays the preferred policy, letting stallAt pick an outcome at each beat. */
async function perform(id, title, stallAt = () => -1) {
  const tokens = await logins(),
    path = "api/show/" + id;
  await request("api/shows", tokens.director, {
    id,
    scoreId: await findScore(title, tokens.director),
  });
  const send = (action, version, extra) =>
    request(path, tokens[deskFor(action)], {
      action,
      version,
      key: crypto.randomUUID(),
      ...extra,
    });
  let s = await send("open", 0);
  while (s.tick < s.closing) {
    const plan = await request(path + "/plan", tokens.director);
    const from = s.cells;
    s = await send("queue", s.version, { target: plan.target });
    const moving = s.pending.flatMap((c, i) => (c !== from[i] ? [i] : []));
    const pick = s.fault ? -1 : stallAt(s.tick + 1, moving);
    s = await send("record", s.version, {
      stall: moving.includes(pick) ? pick : -1,
    });
  }
  s = await send("submit", s.version);
  s = await send("publish", s.version);
  return {
    state: s,
    journal: await request(path + "/journal", tokens.critic),
    report: await request(path + "/report", tokens.critic),
    tokens,
  };
}
module.exports = {
  base,
  call,
  request,
  login,
  logins,
  field,
  perform,
  findScore,
  deskFor,
};
