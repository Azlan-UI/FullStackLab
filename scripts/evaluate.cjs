// Prints the saved evaluation, then checks that the compiled service model gives the
// same probabilities as the offline file on the recorded inputs.
const report = require("../data/evaluation.json");
const { probability } = require("../dist/light");
const model = require("../data/model.json");
const gap = Math.max(
  ...report.recorded.map((r) => Math.abs(probability(model, r) - r.p)),
);
console.log(
  JSON.stringify(
    {
      selected: report.selected,
      methods: report.methods,
      worstSession: { ...report.worstSession, rows: undefined },
    },
    null,
    2,
  ),
);
console.log(
  "Largest offline/service difference on",
  report.recorded.length,
  "recorded inputs:",
  gap,
);
if (gap > 1e-12) process.exitCode = 1;
