// The operational visibility model. Training lives in scripts/train.cjs.
export type Light = { contrast: number; focus: number; haze: number };
export type Model = {
  version: string;
  kind?: "logit" | "constant" | "grid"; // absent means logit, as in the starter file
  w?: number[];
  p?: number;
  cells?: number[][][];
  [extra: string]: unknown;
};
export function probability(m: Model, s: Light): number {
  if (m.kind === "constant") return m.p!;
  if (m.kind === "grid") {
    const g = m.cells!,
      bin = (v: number, max: number, n: number) =>
        Math.min(n - 1, Math.floor((v / max) * n));
    return g[bin(s.contrast, 100, g.length)][bin(s.focus, 100, g[0].length)][
      bin(s.haze, 25, g[0][0].length)
    ];
  }
  const x = [1, s.contrast / 100, s.focus / 100, s.haze / 25];
  return 1 / (1 + Math.exp(-x.reduce((a, v, i) => a + v * m.w![i], 0)));
}
/** 1000 * (1 - p), halves rounded upward. */
export const lossFor = (m: Model, s: Light) =>
  Math.floor(1000 * (1 - probability(m, s)) + 0.5);
export function validateModel(m: unknown): m is Model {
  const v = m as Model;
  const prob = (p: unknown) => typeof p === "number" && p >= 0 && p <= 1;
  if (!v || typeof v.version !== "string" || !v.version) return false;
  if (v.kind === "constant") return prob(v.p);
  if (v.kind === "grid")
    return (
      Array.isArray(v.cells) &&
      v.cells.length > 0 &&
      v.cells.flat(2).every(prob)
    );
  return Array.isArray(v.w) && v.w.length === 4 && v.w.every(Number.isFinite);
}
