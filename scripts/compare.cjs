// One frozen score, two visibility models: which conclusions move and which do not.
const fs = require("node:fs"),
  { solve, valueAt } = require("../dist/planner"),
  { decisions, routes } = require("../dist/policy");
const read = (f) => JSON.parse(fs.readFileSync(f)),
  root = (s) => ({ tick: 0, cells: s.home, fault: false });
for (const f of ["orbit", "tide"]) {
  const s = read(`data/${f}.json`),
    r = ["logit-2", "constant-2", "grid-2"].map((m) => {
      const model = read(`data/models/${m}.json`),
        p = solve(s, model),
        d = decisions(s, model, p, root(s));
      return {
        model: m,
        guaranteed: valueAt(p, root(s)),
        admissible: d.admissible,
        possible: d.possible,
        states: p.states,
        route: routes(s, model, p, root(s))
          .uninterrupted.beats.map((b) => b.target.join(","))
          .join(" "),
      };
    });
  console.log("# " + s.title);
  for (const x of r)
    console.log(
      x.model.padEnd(11),
      `guaranteed ${x.guaranteed.energy}, ${x.guaranteed.loss} | possible ${x.possible}, admissible ${x.admissible} | states ${x.states}\n            ${x.route}`,
    );
}
