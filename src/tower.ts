// Rules of the tower: geometry, projections, one beat of motion, score validation.
// Pure functions. Nothing here knows about HTTP, the database or the planner.
import { createHash } from "node:crypto";
import { Model, lossFor } from "./light";

export type Cue = { tick: number; masks: number[][] };
export type Score = {
  title: string;
  home: number[];
  blocked: number[];
  seal: number[];
  haze: number[];
  cues: Cue[];
};
export type Position = {
  cells: number[];
  previous: number[] | null; // pose one beat earlier, needed for the salt wall
  tick: number;
  energy: number;
  loss: number;
  fault: boolean; // true once the single permitted stall has been used
};

export const CELLS = 18;
export const SCREENS = ["East", "West", "Roof"];
const PIXELS = [6, 6, 9];
export const label = (i: number) => String.fromCharCode(65 + i);
export const coord = (c: number) => [
  c % 3,
  Math.floor(c / 3) % 3,
  Math.floor(c / 9),
];
export const unique = (a: number[]) =>
  Array.from(new Set(a)).sort((x, y) => x - y);
export const pixelsOf = (cell: number) => {
  const [x, y, z] = coord(cell);
  return [x + 3 * z, y + 3 * z, x + 3 * y, x + y + 5 * z];
};
export const project = (cells: number[]) =>
  [0, 1, 2, 3].map((k) => unique(cells.map((c) => pixelsOf(c)[k])));

// Legal single-step neighbours. Coordinates, not cell-number differences: 2 and 3
// differ by one but are on different rows.
export function adjacent(a: number, b: number) {
  const p = coord(a),
    q = coord(b);
  return p.reduce((n, v, i) => n + Math.abs(v - q[i]), 0) === 1;
}

/** The salt wall shows this beat's marks plus those retained from the previous beat. */
export function wall(
  previous: number[] | null,
  cells: number[],
  seal: number[],
) {
  const now = project(cells)[3],
    before = previous ? project(previous)[3] : [];
  const visible = unique([...before, ...now]);
  const cubes = (pose: number[] | null, p: number) =>
    (pose ?? []).flatMap((c, i) => (pixelsOf(c)[3] === p ? [label(i)] : []));
  return {
    previous: before,
    current: now,
    visible,
    fresh: now.filter((p) => !before.includes(p)),
    persisting: before.filter((p) => !now.includes(p)),
    both: now.filter((p) => before.includes(p)),
    breach: seal.every((p) => visible.includes(p)),
    marks: visible.map((p) => ({
      pixel: p,
      seal: seal.includes(p),
      previous: cubes(previous, p),
      current: cubes(cells, p),
    })),
  };
}

export function cueDifference(score: Score, tick: number, cells: number[]) {
  const cue = score.cues.find((c) => c.tick === tick);
  if (!cue) return null;
  const masks = project(cells);
  return cue.masks.map((want, i) => ({
    screen: SCREENS[i],
    missing: want.filter((p) => !masks[i].includes(p)).sort((a, b) => a - b),
    extra: masks[i].filter((p) => !want.includes(p)),
  }));
}

/** Is this target a possible instruction (geometry and motion under full execution)? */
export function instructionFault(
  score: Score,
  cells: number[],
  target: unknown,
) {
  if (!Array.isArray(target) || target.length !== cells.length)
    return `Target needs exactly ${cells.length} cells in label order`;
  const t = target as number[];
  for (let i = 0; i < t.length; i++) {
    if (!Number.isInteger(t[i]) || t[i] < 0 || t[i] >= CELLS)
      return `${label(i)} is sent outside the lattice`;
    if (score.blocked.includes(t[i]))
      return `${label(i)} is sent to blocked cell ${t[i]}`;
    if (t[i] !== cells[i] && !adjacent(cells[i], t[i]))
      return `${label(i)} must change exactly one coordinate by one (${cells[i]} to ${t[i]})`;
  }
  if (new Set(t).size !== t.length) return "Two cubes share a destination";
  if (t.filter((c, i) => c !== cells[i]).length > 2)
    return "At most two cubes may move in one beat";
  for (let i = 0; i < t.length; i++)
    for (let j = i + 1; j < t.length; j++)
      if (t[i] !== cells[i] && t[i] === cells[j] && t[j] === cells[i])
        return `${label(i)} and ${label(j)} would meet while exchanging places`;
  return null;
}

export const movingCubes = (cells: number[], target: number[]) =>
  target.flatMap((c, i) => (c !== cells[i] ? [i] : []));
export const outcomesOf = (
  p: { cells: number[]; fault: boolean },
  t: number[],
) => [-1, ...(p.fault ? [] : movingCubes(p.cells, t))];
export const instructedEnergy = (cells: number[], target: number[]) =>
  movingCubes(cells, target).reduce(
    (n, i) => n + (Math.abs(target[i] - cells[i]) === 9 ? 2 : 1),
    0,
  );

export type Frame = {
  target: number[];
  stall: number;
  outcome: string;
  moving: string[];
  next: Position | null; // null only when the realised pose does not exist
  legal: boolean;
  reasons: string[];
  cost: { energy: number; loss: number } | null;
  masks: number[][] | null;
  wall: ReturnType<typeof wall> | null;
  cue: ReturnType<typeof cueDifference>;
};

/** One beat with a chosen outcome. Never throws: every refusal carries a reason. */
export function step(
  score: Score,
  model: Model,
  p: Position,
  target: number[],
  stall = -1,
): Frame {
  const frame: Frame = {
    target,
    stall,
    outcome: stall === -1 ? "Full execution" : `${label(stall)} stalls`,
    moving: [],
    next: null,
    legal: false,
    reasons: [],
    cost: null,
    masks: null,
    wall: null,
    cue: null,
  };
  const refuse = (why: string) => {
    frame.reasons.push(why);
    return frame;
  };
  if (p.tick >= score.haze.length) return refuse("The performance has ended");
  const bad = instructionFault(score, p.cells, target);
  if (bad) return refuse(bad);
  const moving = movingCubes(p.cells, target);
  frame.moving = moving.map(label);
  if (stall !== -1 && p.fault)
    return refuse("The single permitted stall has already been used");
  if (stall !== -1 && !moving.includes(stall))
    return refuse("Only a moving cube can stall");
  const cells = target.map((c, i) => (i === stall ? p.cells[i] : c));
  if (new Set(cells).size !== cells.length) {
    const hit = cells.findIndex((c, i) => i !== stall && c === cells[stall]);
    return refuse(
      `${label(hit)} collides with stalled ${label(stall)} in cell ${cells[stall]}`,
    );
  }
  const tick = p.tick + 1,
    moved = movingCubes(p.cells, cells).length,
    masks = project(cells);
  frame.masks = masks;
  frame.wall = wall(p.cells, cells, score.seal);
  frame.cue = cueDifference(score, tick, cells);
  frame.cost = {
    energy: instructedEnergy(p.cells, target),
    // Contrast counts the distinct marks cast by the realised frame itself,
    // not those the wall retained from the previous beat.
    loss: lossFor(model, {
      contrast: 20 * masks[3].length,
      focus: 100 - 20 * moved,
      haze: score.haze[tick - 1],
    }),
  };
  frame.next = {
    cells,
    previous: p.cells,
    tick,
    energy: p.energy + frame.cost.energy,
    loss: p.loss + frame.cost.loss,
    fault: p.fault || stall !== -1,
  };
  if (frame.wall.breach)
    frame.reasons.push(
      `The salt wall reveals the seal ${score.seal.join(", ")} at beat ${tick}`,
    );
  for (const d of frame.cue ?? [])
    if (d.missing.length || d.extra.length)
      frame.reasons.push(
        `${d.screen} misses its cue at beat ${tick}` +
          (d.missing.length ? `, missing ${d.missing.join(", ")}` : "") +
          (d.extra.length ? `, extra ${d.extra.join(", ")}` : ""),
      );
  if (tick === score.haze.length && cells.some((c, i) => c !== score.home[i]))
    frame.reasons.push("Cubes are not all home at the closing beat");
  frame.legal = frame.reasons.length === 0;
  return frame;
}

/** Every geometrically possible instruction, in target order. */
export function instructions(score: Score, cells: number[]) {
  const out: number[][] = [];
  const choices = cells.map((c) =>
    Array.from({ length: CELLS }, (_, d) => d).filter(
      (d) => d === c || (adjacent(c, d) && !score.blocked.includes(d)),
    ),
  );
  const visit = (t: number[], moves: number) => {
    const i = t.length;
    if (i === cells.length) {
      if (!instructionFault(score, cells, t)) out.push(t);
      return;
    }
    for (const d of choices[i]) {
      const m = moves + Number(d !== cells[i]);
      if (m <= 2) visit([...t, d], m);
    }
  };
  visit([], 0);
  return out;
}

/** Every labelled placement matching a cue, from masks, cell limits and blocks alone. */
export function placements(score: Score, masks: number[][]) {
  const allowed = Array.from({ length: CELLS }, (_, c) => c).filter(
    (c) =>
      !score.blocked.includes(c) &&
      masks.every((m, k) => m.includes(pixelsOf(c)[k])),
  );
  const want = JSON.stringify(masks.map(unique)),
    sets: number[][] = [],
    n = score.home.length;
  const visit = (from: number, set: number[]) => {
    if (set.length === n) {
      if (JSON.stringify(project(set).slice(0, 3)) === want) sets.push(set);
      return;
    }
    for (let i = from; i < allowed.length; i++)
      visit(i + 1, [...set, allowed[i]]);
  };
  visit(0, []);
  const factorial = Array.from({ length: n }, (_, i) => i + 1).reduce(
    (a, b) => a * b,
    1,
  );
  return {
    sets,
    occupiedSets: sets.length,
    labelledAssignments: sets.length * factorial,
  };
}

/** Reports every problem. Unattainable but well-formed images are not an error. */
export function validateScore(input: unknown): {
  score?: Score;
  errors: string[];
} {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { errors: ["Score must be an object"] };
  const s = input as Record<string, unknown>;
  const fields = ["title", "home", "blocked", "seal", "haze", "cues"];
  for (const k of Object.keys(s))
    if (!fields.includes(k)) errors.push(`Unknown field ${k}`);
  for (const k of fields) if (!(k in s)) errors.push(`Missing field ${k}`);
  const ints = (
    name: string,
    v: unknown,
    lo: number,
    hi: number,
    min: number,
    max: number,
    distinct = true,
  ) => {
    if (!Array.isArray(v)) return void errors.push(`${name} must be an array`);
    if (v.length < min || v.length > max)
      errors.push(`${name} must have ${min} to ${max} entries`);
    if (!v.every((n) => Number.isInteger(n) && n >= lo && n <= hi))
      errors.push(`${name} entries must be integers from ${lo} to ${hi}`);
    if (distinct && new Set(v).size !== v.length)
      errors.push(`${name} has duplicates`);
  };
  if (typeof s.title !== "string" || !s.title.trim() || s.title.length > 120)
    errors.push("title must be 1 to 120 characters");
  ints("home", s.home, 0, 17, 2, 4);
  ints("blocked", s.blocked, 0, 17, 0, 4);
  ints("seal", s.seal, 0, 9, 1, 10);
  ints("haze", s.haze, 0, 25, 4, 8, false);
  if (Array.isArray(s.home) && Array.isArray(s.blocked))
    for (const c of s.home)
      if (s.blocked.includes(c)) errors.push(`home cell ${c} is blocked`);
  if (!Array.isArray(s.cues)) errors.push("cues must be an array");
  else {
    let last = 0;
    const H = Array.isArray(s.haze) ? s.haze.length : 8;
    s.cues.forEach((c: unknown, n: number) => {
      const at = `cues[${n}]`;
      if (!c || typeof c !== "object" || Array.isArray(c))
        return void errors.push(`${at} must be an object`);
      const cue = c as Record<string, unknown>;
      for (const k of Object.keys(cue))
        if (k !== "tick" && k !== "masks")
          errors.push(`${at} has unknown field ${k}`);
      if (
        !Number.isInteger(cue.tick) ||
        (cue.tick as number) < 1 ||
        (cue.tick as number) > H
      )
        errors.push(`${at}.tick must be an integer from 1 to ${H}`);
      else {
        if ((cue.tick as number) <= last)
          errors.push(`${at}.tick must be later than the cue before it`);
        last = cue.tick as number;
      }
      if (!Array.isArray(cue.masks) || cue.masks.length !== 3)
        errors.push(`${at}.masks must hold East, West and Roof`);
      else
        cue.masks.forEach((m, k) =>
          ints(`${at} ${SCREENS[k]}`, m, 0, PIXELS[k] - 1, 0, PIXELS[k]),
        );
    });
  }
  if (errors.length) return { errors };
  const v = input as Score;
  if (wall(null, v.home, v.seal).breach)
    return { errors: ["The opening pose already reveals the seal"] };
  return { score: canonical(v), errors };
}

/** Array order has no meaning in masks, so equal scores share one identity. */
export const canonical = (s: Score): Score => ({
  title: s.title,
  home: [...s.home],
  blocked: unique(s.blocked),
  seal: unique(s.seal),
  haze: [...s.haze],
  cues: s.cues.map((c) => ({ tick: c.tick, masks: c.masks.map(unique) })),
});
export const identity = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
export const scoreId = (s: Score) => identity(canonical(s));

export const opening = (score: Score): Position => ({
  cells: [...score.home],
  previous: null,
  tick: 0,
  energy: 0,
  loss: 0,
  fault: false,
});
