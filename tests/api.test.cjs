const { test, before, after } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const {
    start,
    api,
    pg,
    passwords,
    key,
    name,
    scoreIdOf,
  } = require("./harness.cjs"),
  { replay } = require("../scripts/replay.cjs");
let one, two, a, b, db;
const tok = {};
let orbitId;
before(async () => {
  [one, two] = await Promise.all([start(4101), start(4102)]);
  a = api(one.base);
  b = api(two.base);
  db = await pg();
  for (const r of ["director", "operator", "critic"])
    tok[r] = (
      await a("login", "", {
        name: r,
        password: passwords[r.toUpperCase() + "_PASSWORD"],
      })
    ).data.token;
  orbitId = scoreIdOf("orbit");
});
after(async () => {
  one?.stop();
  two?.stop();
  await db?.end();
});
const act = (call, id, action, version, extra = {}, who, k = key()) =>
  call(
    "api/show/" + id,
    tok[
      who ??
        (action === "record"
          ? "operator"
          : action === "publish"
            ? "critic"
            : "director")
    ],
    { action, version, key: k, ...extra },
  );
const fresh = async () => {
  const id = name("t");
  assert.equal(
    (await a("api/shows", tok.director, { id, scoreId: orbitId })).status,
    201,
  );
  return id;
};
const T1 = { target: [3, 5, 16] };

test("no session gives 401, and a wrong phrase gives 401", async () => {
  assert.equal((await a("api/shows")).status, 401);
  assert.equal(
    (await a("login", "", { name: "director", password: "wrong-phrase" }))
      .status,
    401,
  );
});
test("each desk is limited to its own commands with 403", async () => {
  const id = await fresh();
  assert.equal((await act(a, id, "open", 0, {}, "operator")).status, 403);
  await act(a, id, "open", 0);
  await act(a, id, "queue", 1, T1);
  assert.equal(
    (await act(a, id, "record", 2, { stall: -1 }, "director")).status,
    403,
  );
  assert.equal((await act(a, id, "publish", 2, {}, "operator")).status, 403);
  assert.equal(
    (await a("api/shows", tok.operator, { id: name("t"), scoreId: orbitId }))
      .status,
    403,
  );
});
test("malformed, unknown and misplaced fields give 400 with a request identifier", async () => {
  const id = await fresh();
  for (const body of [
    { action: "open", version: 0, key: key(), colour: 1 },
    { action: "open", version: 0, key: key(), target: [1] },
    { action: "open", version: "0", key: key() },
    { action: "dance", version: 0, key: key() },
    { action: "record", version: 0, key: key() },
  ]) {
    const r = await a("api/show/" + id, tok.director, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.ok(r.data.request);
    assert.equal(r.data.request, r.headers.get("x-request-id"));
  }
  assert.equal(
    (await a("api/show/" + id, tok.director, "{broken")).status,
    400,
  );
  assert.equal(
    (await a(`api/show/${id}/check`, tok.critic, { target: "x" })).status,
    400,
  );
  assert.equal((await a("api/show/Bad_Name", tok.critic)).status, 400);
});
test("possible but not admissible instructions give 409 and record nothing", async () => {
  const id = await fresh();
  await act(a, id, "open", 0);
  assert.equal(
    (await act(a, id, "queue", 1, { target: [0, 2, 16] })).status,
    409,
  );
  assert.equal(
    (await act(a, id, "queue", 1, { target: [17, 2, 16] })).status,
    409,
  );
  assert.equal((await a("api/show/" + id, tok.critic)).data.version, 1);
});
test("a show that cannot be guaranteed will not open", async () => {
  const s = JSON.parse(fs.readFileSync("data/orbit.json"));
  s.cues[0].tick = 1;
  const saved = await a("api/scores", tok.director, { score: s });
  const id = name("t");
  await a("api/shows", tok.director, { id, scoreId: saved.data.id });
  const r = await act(a, id, "open", 0);
  assert.equal(r.status, 409);
  assert.equal((await a("api/show/" + id, tok.critic)).data.version, 0);
});
test("repeating a key returns the original result, from either replica, even later", async () => {
  const id = await fresh(),
    k = key(),
    first = await act(a, id, "open", 0, {}, "director", k);
  await act(a, id, "queue", 1, T1);
  const again = await act(b, id, "open", 0, {}, "director", k);
  assert.equal(again.status, 200);
  assert.deepEqual(again.data, first.data);
  assert.equal(again.headers.get("x-replayed"), "true");
  assert.equal((await a(`api/show/${id}/events`, tok.critic)).data.length, 2);
});
test("the same key with another meaning or desk gives 409", async () => {
  const id = await fresh(),
    k = key();
  await act(a, id, "open", 0, {}, "director", k);
  assert.equal((await act(a, id, "queue", 1, T1, "director", k)).status, 409);
});
test("eight simultaneous commands across two replicas give one success", async () => {
  const id = await fresh();
  await act(a, id, "open", 0);
  const r = await Promise.all(
    Array.from({ length: 8 }, (_, i) => act(i % 2 ? a : b, id, "queue", 1, T1)),
  );
  assert.deepEqual(r.map((x) => x.status).sort(), [200, ...Array(7).fill(409)]);
  assert.equal((await a(`api/show/${id}/events`, tok.critic)).data.length, 2);
});
test("simultaneous copies of one command all receive the one result", async () => {
  const id = await fresh(),
    k = key(),
    r = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        act(i % 2 ? a : b, id, "open", 0, {}, "director", k),
      ),
    );
  assert.ok(r.every((x) => x.status === 200 && x.data.version === 1));
  assert.equal((await a(`api/show/${id}/events`, tok.critic)).data.length, 1);
});
test("a held show gives a bounded refusal while another show proceeds", async () => {
  const id = await fresh(),
    other = await fresh(),
    holder = await pg();
  await act(a, id, "open", 0);
  await holder.query("BEGIN");
  await holder.query("SELECT * FROM show WHERE id=$1 FOR UPDATE", [id]);
  const t = Date.now(),
    blocked = act(a, id, "queue", 1, T1);
  assert.equal((await act(b, other, "open", 0)).status, 200);
  assert.ok(Date.now() - t < 2000);
  const r = await blocked;
  await holder.query("ROLLBACK");
  await holder.end();
  assert.equal(r.status, 503);
  assert.ok(Date.now() - t < 5000);
  assert.equal((await act(a, id, "queue", 1, T1)).status, 200);
});
test("sign-out is honoured by the other replica", async () => {
  const t = (
    await a("login", "", {
      name: "critic",
      password: passwords.CRITIC_PASSWORD,
    })
  ).data.token;
  assert.equal((await b("api/session", t)).status, 200);
  assert.equal((await a("api/logout", t, {})).status, 200);
  assert.equal((await b("api/session", t)).status, 401);
});
test("sessions expire", async () => {
  const c = await start(4103, { SESSION_SECONDS: "1" });
  try {
    const call = api(c.base),
      t = (
        await call("login", "", {
          name: "critic",
          password: passwords.CRITIC_PASSWORD,
        })
      ).data.token;
    await new Promise((r) => setTimeout(r, 1600));
    const r = await call("api/session", t);
    assert.equal(r.status, 401);
    assert.match(r.data.message, /expired/i);
  } finally {
    c.stop();
  }
});
test("reads go cold, then warm, then cold again after a decision", async () => {
  const id = await fresh(),
    state = async (c = a) =>
      (await c("api/show/" + id, tok.critic)).headers.get("x-cache");
  await act(a, id, "open", 0);
  assert.equal(await state(), "miss");
  assert.equal(await state(b), "hit");
  await act(a, id, "queue", 1, T1);
  const r = await b("api/show/" + id, tok.critic);
  assert.equal(r.headers.get("x-cache"), "miss");
  assert.equal(r.data.version, 2);
});
test("without Redis the truth is still served from PostgreSQL", async () => {
  const c = await start(4104, { REDIS_URL: "redis://127.0.0.1:1" });
  try {
    const id = await fresh();
    await act(a, id, "open", 0);
    const r = await api(c.base)("api/show/" + id, tok.critic);
    assert.equal(r.data.version, 1);
    assert.equal(r.headers.get("x-cache"), "bypass");
  } finally {
    c.stop();
  }
});
test("version 0 is the opening and a version past the end is refused", async () => {
  const id = await fresh();
  await act(a, id, "open", 0);
  assert.equal((await a(`api/show/${id}?at=0`, tok.critic)).data.phase, "Dark");
  assert.equal((await a(`api/show/${id}?at=9`, tok.critic)).status, 400);
});
test("PostgreSQL itself refuses to edit or delete a decision", async () => {
  const id = await fresh();
  await act(a, id, "open", 0);
  await assert.rejects(
    db.query(`UPDATE decision SET actor='critic' WHERE show=$1`, [id]),
  );
  await assert.rejects(db.query(`DELETE FROM decision WHERE show=$1`, [id]));
});
test("private previews never change the show", async () => {
  const id = await fresh();
  await act(a, id, "open", 0);
  const r = await a(`api/show/${id}/check`, tok.critic, {
    target: [1, 2, 16],
    stall: 0,
  });
  assert.equal(r.status, 200);
  assert.equal((await a("api/show/" + id, tok.critic)).data.version, 1);
});
test("the premiere plays to publication, replays exactly, and then is frozen", async () => {
  const id = await fresh();
  let v = 0;
  for (const { action, ...x } of JSON.parse(
    fs.readFileSync("data/premiere.json"),
  )) {
    const r = await act(v % 2 ? a : b, id, action, v, x);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    v = r.data.version;
  }
  const j = (await a(`api/show/${id}/journal`, tok.critic)).data,
    rep = (await b(`api/show/${id}/report`, tok.critic)).data;
  assert.equal(j.state.phase, "Published");
  assert.equal(replay(j).agrees, true);
  assert.deepEqual(rep.total, { energy: 12, loss: 1936 });
  assert.equal((await act(a, id, "open", v)).status, 409);
  await assert.rejects(
    db.query("UPDATE show SET state='{}' WHERE id=$1", [id]),
  );
  const forged = structuredClone(j);
  forged.events[3].command.target = [3, 5, 17];
  assert.equal(replay(forged).divergence.version, 4);
});
test("the encore records B's stall at beat 1", async () => {
  const id = name("t"),
    tide = scoreIdOf("tide");
  await a("api/shows", tok.director, { id, scoreId: tide });
  let v = 0;
  for (const { action, ...x } of JSON.parse(
    fs.readFileSync("data/encore.json"),
  ))
    v = (await act(a, id, action, v, x)).data.version;
  const r = (await a(`api/show/${id}/report`, tok.critic)).data;
  assert.equal(r.beats[0].outcome, "B stalls");
  assert.equal(r.classification, "Valid alternative performance");
});
test("an accepted concession makes a linked show and leaves the original alone", async () => {
  const s = JSON.parse(fs.readFileSync("data/orbit.json"));
  s.cues[0].tick = 1;
  const saved = (await a("api/scores", tok.director, { score: s })).data.id,
    parentShow = name("t"),
    newShow = name("t");
  await a("api/shows", tok.director, { id: parentShow, scoreId: saved });
  assert.equal(
    (await a("api/concessions/accept", tok.critic, { parentShow, newShow }))
      .status,
    403,
  );
  const r = await a("api/concessions/accept", tok.director, {
    parentShow,
    newShow,
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.edits.length, 6);
  const n = (await a("api/show/" + newShow, tok.critic)).data;
  assert.equal(n.parentShow, parentShow);
  assert.notEqual(n.scoreId, saved);
  assert.equal(
    (await a("api/show/" + parentShow, tok.critic)).data.scoreId,
    saved,
  );
  assert.equal((await act(a, newShow, "open", 0)).status, 200);
});
test("responses name their replica and echo a caller's request identifier", async () => {
  const r = await b("api/shows", tok.critic, undefined, {
    "X-Request-Id": "examiner-0001",
  });
  assert.equal(r.headers.get("x-node"), "test-4102");
  assert.equal(r.headers.get("x-request-id"), "examiner-0001");
});
