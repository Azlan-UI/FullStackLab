// Repeatable training: npm run train. No randomness, so the output is byte-identical.
// Fit on sessions 1-75, select on 76-90, refit the winner's family on 1-90, and
// only then look at sessions 91-140.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const raw = fs.readFileSync("data/studio.json");
const rows = JSON.parse(raw);
const between = (a, b) => rows.filter((r) => r.batch >= a && r.batch <= b);
const fit = between(1, 75),
  select = between(76, 90),
  refit = between(1, 90),
  final = between(91, 140);
const features = (s) => [1, s.contrast / 100, s.focus / 100, s.haze / 25];

function constant(data) {
  return {
    kind: "constant",
    p: data.reduce((n, r) => n + r.visible, 0) / data.length,
  };
}
// Newton's method on the log-likelihood. Converges to the unique maximum.
function logit(data) {
  let w = [0, 0, 0, 0];
  for (let pass = 0; pass < 25; pass++) {
    const g = [0, 0, 0, 0],
      h = g.map(() => [0, 0, 0, 0]);
    for (const r of data) {
      const x = features(r),
        p = 1 / (1 + Math.exp(-x.reduce((a, v, i) => a + v * w[i], 0)));
      x.forEach((v, i) => {
        g[i] += v * (r.visible - p);
        x.forEach((u, j) => (h[i][j] += u * v * p * (1 - p)));
      });
    }
    const m = h.map((row, i) => [...row, g[i]]);
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const f = m[j][i] / m[i][i];
        for (let k = i; k < 5; k++) m[j][k] -= f * m[i][k];
      }
    }
    const d = [0, 0, 0, 0];
    for (let i = 3; i >= 0; i--) {
      d[i] = m[i][4];
      for (let j = i + 1; j < 4; j++) d[i] -= m[i][j] * d[j];
      d[i] /= m[i][i];
    }
    w = w.map((v, i) => v + d[i]);
  }
  return { kind: "logit", w: w.map((v) => +v.toFixed(10)) };
}
// Third method: observed rate in a 4x4x3 grid, shrunk towards the overall rate.
function grid(data) {
  const n = [4, 4, 3],
    base = constant(data).p,
    sum = Array.from({ length: 4 }, () =>
      Array.from({ length: 4 }, () => Array.from({ length: 3 }, () => [0, 0])),
    );
  const bin = (v, max, k) => Math.min(k - 1, Math.floor((v / max) * k));
  for (const r of data) {
    const c =
      sum[bin(r.contrast, 100, n[0])][bin(r.focus, 100, n[1])][
        bin(r.haze, 25, n[2])
      ];
    c[0] += r.visible;
    c[1]++;
  }
  return {
    kind: "grid",
    cells: sum.map((a) =>
      a.map((b) => b.map(([y, m]) => +((y + 5 * base) / (m + 5)).toFixed(10))),
    ),
  };
}
function predict(m, s) {
  if (m.kind === "constant") return m.p;
  if (m.kind === "grid") {
    const bin = (v, max, k) => Math.min(k - 1, Math.floor((v / max) * k));
    return m.cells[bin(s.contrast, 100, 4)][bin(s.focus, 100, 4)][
      bin(s.haze, 25, 3)
    ];
  }
  return (
    1 / (1 + Math.exp(-features(s).reduce((a, v, i) => a + v * m.w[i], 0)))
  );
}
const mse = (m, data) =>
  data.reduce((n, r) => n + (predict(m, r) - r.visible) ** 2, 0) / data.length;
function bands(m, data) {
  const b = Array.from({ length: 5 }, () => []);
  for (const r of data) {
    const p = predict(m, r);
    b[Math.min(4, Math.floor(p * 5))].push([p, r.visible]);
  }
  const mean = (a, k) =>
    a.length ? a.reduce((n, v) => n + v[k], 0) / a.length : null;
  return b.map((a, i) => ({
    from: i / 5,
    to: (i + 1) / 5,
    count: a.length,
    empty: a.length === 0,
    predicted: mean(a, 0),
    observed: mean(a, 1),
  }));
}
const families = { constant, logit, grid };
const report = {
  protocol: "fit 1-75, select 76-90, refit 1-90, evaluate 91-140",
  methods: {},
};
for (const [name, train] of Object.entries(families)) {
  const first = train(fit);
  report.methods[name] = {
    fitCount: fit.length,
    selectionCount: select.length,
    selectionError: mse(first, select),
  };
}
const chosen = Object.entries(report.methods).sort(
  (a, b) => a[1].selectionError - b[1].selectionError,
)[0][0];
report.selected = chosen;
const dataId = createHash("sha256").update(raw).digest("hex").slice(0, 16);
fs.mkdirSync("data/models", { recursive: true });
for (const [name, train] of Object.entries(families)) {
  const m = {
    version: name + "-2",
    ...train(refit),
    features: ["1", "contrast/100", "focus/100", "haze/25"],
    trainingSessions: "1-90",
    trainingRows: refit.length,
    calibration: {
      dataset: "data/studio.json",
      sha256: dataId,
      sessions: "91-140",
    },
  };
  fs.writeFileSync(
    `data/models/${m.version}.json`,
    JSON.stringify(m, null, 2) + "\n",
  );
  if (name === chosen)
    fs.writeFileSync("data/model.json", JSON.stringify(m, null, 2) + "\n");
  Object.assign(report.methods[name], {
    version: m.version,
    finalCount: final.length,
    finalError: mse(m, final),
    bands: bands(m, final),
  });
  if (name === chosen) {
    const sessions = Array.from({ length: 50 }, (_, i) =>
      between(91 + i, 91 + i),
    ).map((d) => ({
      session: d[0].batch,
      count: d.length,
      error: mse(m, d),
      predicted: d.reduce((n, r) => n + predict(m, r), 0) / d.length,
      observed: d.reduce((n, r) => n + r.visible, 0) / d.length,
    }));
    report.worstSession = sessions.sort((a, b) => b.error - a.error)[0];
    report.worstSession.rows = between(
      report.worstSession.session,
      report.worstSession.session,
    ).map((r) => ({
      ...r,
      p: predict(m, r),
    }));
    // Recorded inputs used to prove that the deployed service agrees with this file.
    report.recorded = final.slice(0, 25).map(({ contrast, focus, haze }) => ({
      contrast,
      focus,
      haze,
      p: predict(m, { contrast, focus, haze }),
    }));
  }
}
report.dataset = { sha256: dataId, rows: rows.length, sessions: 140 };
fs.writeFileSync(
  "data/evaluation.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log("selected", chosen);
console.table(
  Object.fromEntries(
    Object.entries(report.methods).map(([k, v]) => [
      k,
      { selection: v.selectionError, final: v.finalError, n: v.finalCount },
    ]),
  ),
);
