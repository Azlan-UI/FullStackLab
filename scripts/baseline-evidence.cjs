// Shows each baseline defect with a minimal input, before and after the change.
//   git worktree add /tmp/starter starter-baseline   (or: git archive <baseline commit>)
//   build it, then: node scripts/baseline-evidence.cjs /tmp/starter
const path = require("node:path");
const starter = path.resolve(process.argv[2] || "../starter");
const now = require("../dist/tower"),
  planner = require("../dist/planner"),
  policy = require("../dist/policy");
const model = require("../data/model.json"),
  orbit = require("../data/orbit.json");
process.chdir(starter);
const old = require(path.join(starter, "dist/stage.js")),
  oldShow = require(path.join(starter, "dist/show.js"));
const original = structuredClone(old.score);
const use = (s) => Object.assign(old.score, structuredClone(s));
const base = {
  title: "Small",
  home: [0, 2, 16],
  blocked: [],
  seal: [9],
  haze: [0, 0, 0, 0],
  cues: [],
};
const from = (s, x = {}) => ({
  tick: 0,
  cells: s.home,
  previous: null,
  energy: 0,
  loss: 0,
  fault: false,
  ...x,
});
const rows = [];
const add = (defect, input, expected, before, after, why) =>
  rows.push({ defect, input, expected, before, after, why });
const both = (s, p, t, o = -1) => {
  use(s);
  const a = old.inspect(p, t, o),
    b = now.step(s, model, p, t, o);
  return [
    a ? "accepted" : "refused",
    b.legal ? "accepted" : "refused: " + b.reasons.join("; "),
    a,
    b,
  ];
};
{
  const s = { ...base, seal: [0, 1, 2] },
    [a, b] = both(s, from(s), [3, 2, 16]);
  add(
    "Salt wall forgets the previous beat",
    "home 0,2,16, seal 0,1,2, move A to 3",
    "refused",
    a,
    b,
    "The seal test used only the realised frame. The wall shows two frames.",
  );
}
{
  const s = { ...base, cues: [{ tick: 1, masks: [[0], [0], [0]] }] },
    [a, b] = both(s, from(s), s.home);
  add(
    "Extra shadow ignored at a cue",
    "cue wants pixel 0 only, three cubes cast more",
    "refused",
    a,
    b,
    "Only missing pixels were counted. A cue needs equality in both directions.",
  );
}
{
  const s = { ...base, home: [2, 7, 16] },
    [a, b] = both(s, from(s), [3, 7, 16]);
  add(
    "Jump between rows accepted as a neighbour",
    "A from 2 to 3",
    "refused",
    a,
    b,
    "Adjacency compared cell numbers. Cells 2 and 3 are (2,0,0) and (0,1,0).",
  );
}
{
  const s = { ...base },
    p = from(s, { fault: true });
  use(s);
  const a = old.inspect(p, [1, 2, 16]),
    b = now.step(s, model, p, [1, 2, 16], -1);
  add(
    "Stall allowance returns after a clean beat",
    "stall already used, then a full execution",
    "stall stays used",
    "stall " + (a.fault ? "used" : "available again"),
    "stall " + (b.next.fault ? "used" : "available again"),
    "The flag was overwritten with the latest outcome.",
  );
}
{
  const s = { ...base };
  use(s);
  const a = old.inspect(from(s), [1, 2, 16], 0),
    b = old.inspect(from(s), [1, 2, 16], -1),
    c = now.step(s, model, from(s), [1, 2, 16], 0);
  add(
    "Focus blames a cube that did not move",
    "A sent to 1 but stalls",
    "focus 100, no cube moved",
    `loss ${a.loss}, using one mover`,
    `loss ${c.cost.loss}, using no movers`,
    "Focus used the instruction. It is defined by realised changes.",
  );
}
{
  const s = { ...base },
    p = from(s, { tick: 3, cells: [1, 2, 16], previous: [1, 2, 16] }),
    [a, b] = both(s, p, [1, 2, 16]);
  add(
    "A performance may end away from home",
    "closing beat with A in 1, home 0",
    "refused",
    a,
    b,
    "Nothing compared the closing pose with the labelled home.",
  );
}
{
  use(original);
  const s = oldShow.opening();
  s.phase = "Live";
  s.version = 1;
  let a;
  try {
    oldShow.decide(
      s,
      { action: "queue", version: 1, key: "k", target: [0, 2, 16] },
      "director",
    );
    a = "accepted";
  } catch {
    a = "refused";
  }
  const p = planner.solve(orbit, model),
    d = policy.decisions(orbit, model, p, from(orbit)),
    o = d.options.find((x) => x.target.join() === "0,2,16");
  add(
    "Queue accepts a move that loses the guarantee",
    "The Twins, beat 1, wait",
    "refused",
    a,
    o.admissible
      ? "accepted"
      : "refused: " +
          (o.outcomes.find((x) => !x.value).reason ??
            "no guaranteed continuation"),
    "Only full execution of one beat was checked, not every later outcome.",
  );
}
{
  const s = structuredClone(orbit);
  s.cues[0].tick = 1;
  use(s);
  const r = old.recommend({
      tick: 0,
      cells: s.home,
      energy: 0,
      loss: 0,
      fault: false,
    }),
    p = planner.solve(s, model);
  add(
    "Plan ignores stalls",
    "Matinee, the first cue at beat 1",
    "no guarantee",
    r.plan ? `plan offered, energy ${r.plan.cost}` : "no plan",
    planner.valueAt(p, from(s)) ? "guaranteed" : "no guarantee",
    "The search followed full execution only. Its memo also merged labelled cubes.",
  );
}
{
  use(original);
  let a;
  try {
    oldShow.decide(
      Object.assign(oldShow.opening(), {
        phase: "Pending",
        pending: [1, 2, 16],
        version: 2,
      }),
      { action: "record", version: 2, key: "k" },
      "operator",
    );
    a = "accepted as full execution";
  } catch (e) {
    a = "refused";
  }
  const { normalise } = require("../dist/show");
  let b;
  try {
    normalise({ action: "record", version: 2, key: "k" });
    b = "accepted";
  } catch {
    b = "refused (400)";
  }
  add(
    "Record without an outcome is guessed",
    "record with no stall field",
    "refused",
    a,
    b,
    "A missing receipt was read as full movement, which invents evidence.",
  );
}
console.log(
  "# Baseline defects\n\nEach row is printed by `scripts/baseline-evidence.cjs`, which runs the untouched starter and the current build on the same input. The same rules are kept as tests in `tests/engine.test.cjs` and `tests/api.test.cjs`.\n",
);
rows.forEach((r, i) =>
  console.log(
    `## ${i + 1}. ${r.defect}\n\n- Input: ${r.input}\n- Expected: ${r.expected}\n- Starter: ${r.before}\n- Now: ${r.after}\n- Reason: ${r.why}\n`,
  ),
);
