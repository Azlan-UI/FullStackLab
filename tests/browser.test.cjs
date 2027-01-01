// Three journeys in a real browser. Needs Playwright's Chromium.
const { test, before, after } = require("node:test"),
  assert = require("node:assert/strict");
const { chromium } = require("playwright"),
  { start, api, passwords, key, name, scoreIdOf } = require("./harness.cjs");
let app, browser, a;
const tok = {};
before(async () => {
  app = await start(4110);
  a = api(app.base);
  browser = await chromium.launch();
  for (const r of ["director", "operator", "critic"])
    tok[r] = (
      await a("login", "", {
        name: r,
        password: passwords[r.toUpperCase() + "_PASSWORD"],
      })
    ).data.token;
});
after(async () => {
  await browser?.close();
  app?.stop();
});
async function desk(role, path) {
  const c = await browser.newContext(),
    p = await c.newPage();
  p.setDefaultTimeout(9000);
  await p.goto(app.base + path);
  await p.getByLabel("Desk").selectOption(role);
  await p
    .getByLabel("Access phrase")
    .fill(passwords[role.toUpperCase() + "_PASSWORD"]);
  await p.getByRole("button", { name: "Sign in" }).click();
  return p;
}
const orbit = async () => scoreIdOf("orbit");
test("director queues, operator confirms in a separate browser, both see the same beat", async () => {
  const id = name("j");
  await a("api/shows", tok.director, { id, scoreId: await orbit() });
  const [d, o] = await Promise.all([
    desk("director", `/show/${id}/stage`),
    desk("operator", `/show/${id}/stage`),
  ]);
  await d.getByRole("button", { name: "Open the show" }).click();
  await d.getByText("Accepted: open, version 1").waitFor();
  await d.getByRole("button", { name: "Use preferred move" }).click();
  await d.getByRole("button", { name: "Queue target" }).click();
  await d.getByText("Accepted: queue, version 2").waitFor();
  await o.getByText("A from 0 to 3").waitFor();
  assert.equal(
    await o.getByRole("button", { name: "Queue target" }).count(),
    0,
  );
  await o.getByRole("button", { name: "A stalled" }).click();
  await o.getByText("Accepted: record, version 3").waitFor();
  await d.getByText("1 of 8", { exact: true }).waitFor();
  await d.getByText("used", { exact: true }).waitFor();
  await d.context().close();
  await o.context().close();
});
test("a pinned address stays pinned while the show goes on", async () => {
  const id = name("j");
  await a("api/shows", tok.director, { id, scoreId: await orbit() });
  await a("api/show/" + id, tok.director, {
    action: "open",
    version: 0,
    key: key(),
  });
  const p = await desk("critic", `/show/${id}/stage?at=0`);
  await p.getByText("Pinned at v0: Dark").waitFor();
  await a("api/show/" + id, tok.director, {
    action: "queue",
    version: 1,
    target: [3, 5, 16],
    key: key(),
  });
  await p.context().setOffline(true);
  await p.waitForTimeout(500);
  await p.context().setOffline(false);
  await p.reload();
  await p.getByText("Pinned at v0: Dark").waitFor();
  await p.getByRole("button", { name: "Return to live" }).click();
  await p.getByText("Live: Pending").waitFor();
  await p.context().close();
});
test("Matinee is refused, explained, and revised into a linked show", async () => {
  const id = name("j");
  await a("api/shows", tok.director, { id, scoreId: await orbit() });
  const p = await desk("director", `/show/${id}/score`);
  await p.getByRole("button", { name: /Matinee/ }).click();
  await p.getByRole("button", { name: "Check feasibility" }).click();
  await p.getByText("Possible, but a single stall can ruin it").waitFor();
  await p.getByRole("button", { name: "Find smallest concession" }).click();
  await p.getByText("6 pixel edits").waitFor();
  const fresh = name("j");
  await p.getByLabel("New show name").last().fill(fresh);
  await p
    .getByRole("button", { name: "Accept and create linked show" })
    .click();
  await p.waitForURL(`**/show/${fresh}/stage`);
  await p.getByRole("button", { name: "Open the show" }).waitFor();
  await p.context().close();
});
test("a caretaker can compare movement with a stall using only the keyboard", async () => {
  const p = await desk("critic", "/studio");
  await p.getByText("The seal appears in the photograph").waitFor();
  await p.getByRole("button", { name: "A stalls" }).focus();
  await p.keyboard.press("Enter");
  await p.getByText("The seal does not appear.").waitFor();
  await p.context().close();
});
test("the director imports an examiner's model and starts a show with it", async () => {
  const model = structuredClone(require("../data/models/logit-2.json"));
  model.version = name("examiner");
  model.w = model.w.map((v) => v / 2);
  const file = (body) => ({
    name: "model.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(body)),
  });
  const p = await desk("director", "/lab");
  await p
    .getByLabel("Import a fixed model")
    .setInputFiles(file({ version: "x" }));
  await p.getByText("Model must be a logit").waitFor();
  await p.getByLabel("Import a fixed model").setInputFiles(file(model));
  await p.getByText("is ready as").waitFor();
  await p.getByRole("button", { name: "Predict", exact: true }).click();
  await p.getByText(`${model.version}: probability`).waitFor();
  const id = name("j");
  await p.goto(app.base + "/show/night/score");
  await p.getByRole("button", { name: "Check feasibility" }).click();
  await p.getByLabel("New show name").fill(id);
  await p.getByLabel("Lighting model").selectOption({ label: model.version });
  await p.getByRole("button", { name: "Create show with this score" }).click();
  await p.waitForURL(`**/show/${id}/stage`);
  await p.goto(app.base + `/show/${id}/policy`);
  await p.getByText(`The Twins, v0, ${model.version}`).waitFor();
  await p.context().close();
});
