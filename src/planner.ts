// Exact planner. Backward induction over (beat, labelled pose, stall used).
//
// A pose is a base-18 number with A as the most significant digit, so comparing two
// codes is the same as comparing target arrays from A onward. That gives the paper's
// tie-break for free. The stall flag is part of the state because it decides which
// outcomes are still possible.
//
// Salt wall history: a breach depends on the pair (previous pose, new pose), so it is
// judged on the transition and need not be stored in the state.
import { Model, lossFor } from "./light";
import { CELLS, Cue, Score, adjacent, pixelsOf } from "./tower";

const FAIL = -1;
const MASKS = Array.from({ length: CELLS }, (_, c) => {
  const [e, w, r] = pixelsOf(c);
  return (1 << e) | (1 << (6 + w)) | (1 << (12 + r));
});
const MARKS = Array.from({ length: CELLS }, (_, c) => 1 << pixelsOf(c)[3]);
const bits = (n: number) => {
  let k = 0;
  for (; n; n &= n - 1) k++;
  return k;
};
export const maskBits = (masks: number[][]) =>
  masks.reduce((n, m, k) => m.reduce((a, p) => a | (1 << (k * 6 + p)), n), 0);

export const encode = (pose: number[]) =>
  pose.reduce((a, v) => a * CELLS + v, 0);
export const decode = (code: number, n: number) => {
  const out = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--, code = Math.floor(code / CELLS))
    out[i] = code % CELLS;
  return out;
};

export class Board {
  readonly n: number;
  readonly size: number;
  readonly pow: number[];
  readonly H: number;
  readonly seal: number;
  readonly homeCode: number;
  readonly poses: Int32Array; // every legal pose
  readonly cells: Int8Array; // cells[code * n + i]
  readonly mask: Int32Array;
  readonly mark: Int16Array;
  readonly far: Int8Array; // total distance home
  readonly farthest: Int8Array; // longest single-cube distance home
  readonly near: number[][];
  constructor(readonly score: Score) {
    const n = (this.n = score.home.length);
    this.size = CELLS ** n;
    this.pow = score.home.map((_, i) => CELLS ** (n - 1 - i));
    this.H = score.haze.length;
    this.seal = score.seal.reduce((a, p) => a | (1 << p), 0);
    this.homeCode = encode(score.home);
    this.near = Array.from({ length: CELLS }, (_, a) =>
      Array.from({ length: CELLS }, (_, b) => b).filter(
        (b) => adjacent(a, b) && !score.blocked.includes(b),
      ),
    );
    this.cells = new Int8Array(this.size * n);
    this.mask = new Int32Array(this.size);
    this.mark = new Int16Array(this.size);
    this.far = new Int8Array(this.size);
    this.farthest = new Int8Array(this.size);
    const poses: number[] = [];
    const dist = (a: number, b: number) =>
      Math.abs((a % 3) - (b % 3)) +
      Math.abs((Math.floor(a / 3) % 3) - (Math.floor(b / 3) % 3)) +
      Math.abs(Math.floor(a / 9) - Math.floor(b / 9));
    const visit = (i: number, pose: number[]) => {
      if (i === n) {
        const c = encode(pose);
        poses.push(c);
        pose.forEach((v, k) => {
          this.cells[c * n + k] = v;
          this.mask[c] |= MASKS[v];
          this.mark[c] |= MARKS[v];
          const d = dist(v, score.home[k]);
          this.far[c] += d;
          if (d > this.farthest[c]) this.farthest[c] = d;
        });
        return;
      }
      for (let v = 0; v < CELLS; v++)
        if (!score.blocked.includes(v) && !pose.includes(v))
          visit(i + 1, [...pose, v]);
    };
    visit(0, []);
    this.poses = Int32Array.from(poses);
  }
  /** Calls fn(full, stallFirst, stallSecond, energy, moved). -1 = no such outcome, -2 = collision. */
  each(
    code: number,
    fn: (
      full: number,
      a: number,
      b: number,
      energy: number,
      moved: number,
    ) => void,
  ) {
    const { n, pow, near, cells } = this,
      base = code * n;
    fn(code, -1, -1, 0, 0);
    for (let i = 0; i < n; i++) {
      const ci = cells[base + i],
        ni = near[ci];
      for (let x = 0; x < ni.length; x++) {
        const ti = ni[x],
          di = (ti - ci) * pow[i],
          ei = ti - ci === 9 || ci - ti === 9 ? 2 : 1;
        let taken = -1; // cube currently in ti
        for (let k = 0; k < n; k++) if (cells[base + k] === ti) taken = k;
        if (taken < 0) fn(code + di, code, -1, ei, 1);
        for (let j = i + 1; j < n; j++) {
          if (taken >= 0 && taken !== j) continue;
          const cj = cells[base + j],
            nj = near[cj];
          for (let y = 0; y < nj.length; y++) {
            const tj = nj[y];
            if (tj === ti) continue;
            if (taken === j && tj === ci) continue; // exchange
            let other = -1;
            for (let k = 0; k < n; k++) if (cells[base + k] === tj) other = k;
            if (other >= 0 && other !== i) continue;
            const dj = (tj - cj) * pow[j];
            fn(
              code + di + dj,
              other === i ? -2 : code + dj,
              taken === j ? -2 : code + di,
              ei + (tj - cj === 9 || cj - tj === 9 ? 2 : 1),
              2,
            );
          }
        }
      }
    }
  }
}

export type Policy = {
  n: number;
  energy: Int16Array[]; // [tick * 2 + fault][code], FAIL when losing
  loss: Int32Array[];
  choice: Int32Array[];
  states: number;
  winning: number;
  ms: number;
};

export function solve(
  score: Score,
  model: Model,
  board = new Board(score),
): Policy {
  const began = performance.now();
  const { H, size, poses, mark, seal } = board;
  const cues = new Map(score.cues.map((c) => [c.tick, maskBits(c.masks)]));
  const energy: Int16Array[] = [],
    loss: Int32Array[] = [],
    choice: Int32Array[] = [];
  for (let k = 0; k < 2 * (H + 1); k++) {
    energy.push(new Int16Array(size).fill(FAIL));
    loss.push(new Int32Array(size));
    choice.push(new Int32Array(size).fill(-1));
  }
  energy[2 * H][board.homeCode] = energy[2 * H + 1][board.homeCode] = 0;
  const last = cues.get(H);
  if (last !== undefined && last !== board.mask[board.homeCode])
    energy[2 * H][board.homeCode] = energy[2 * H + 1][board.homeCode] = FAIL;
  let states = 2,
    winning = energy[2 * H][board.homeCode] === 0 ? 2 : 0;
  for (let t = H - 1; t >= 0; t--) {
    const want = cues.get(t),
      left = H - t;
    const fee = [0, 1, 2, 3, 4].map((m) =>
      [0, 1, 2].map((v) =>
        lossFor(model, {
          contrast: 20 * m,
          focus: 100 - 20 * v,
          haze: score.haze[t],
        }),
      ),
    );
    for (let f = 1; f >= 0; f--) {
      const E = energy[2 * t + f],
        L = loss[2 * t + f],
        C = choice[2 * t + f];
      const E0 = energy[2 * (t + 1) + f],
        L0 = loss[2 * (t + 1) + f],
        E1 = energy[2 * (t + 1) + 1],
        L1 = loss[2 * (t + 1) + 1];
      for (let q = 0; q < poses.length; q++) {
        const s = poses[q];
        // Reachability bounds: two cube-steps per beat from home and back again.
        if (
          board.far[s] > 2 * Math.min(t, left) ||
          board.farthest[s] > Math.min(t, left)
        )
          continue;
        if (want !== undefined && board.mask[s] !== want) continue;
        states++;
        const before = mark[s];
        let be = 32767,
          bl = 0,
          bc = -1;
        board.each(s, (full, a, b, cost, moved) => {
          if (E0[full] < 0 || ((before | mark[full]) & seal) === seal) return;
          let we = E0[full],
            wl = L0[full] + fee[bits(mark[full])][moved];
          if (f === 0) {
            for (let o = 0; o < moved; o++) {
              const r = o ? b : a;
              if (r < 0 || E1[r] < 0 || ((before | mark[r]) & seal) === seal)
                return;
              const re = E1[r],
                rl = L1[r] + fee[bits(mark[r])][moved - 1];
              if (re > we || (re === we && rl > wl)) {
                we = re;
                wl = rl;
              }
            }
          }
          we += cost;
          if (we < be || (we === be && (wl < bl || (wl === bl && full < bc)))) {
            be = we;
            bl = wl;
            bc = full;
          }
        });
        if (bc >= 0) {
          E[s] = be;
          L[s] = bl;
          C[s] = bc;
          winning++;
        }
      }
    }
  }
  return {
    n: board.n,
    energy,
    loss,
    choice,
    states,
    winning,
    ms: performance.now() - began,
  };
}

export type Node = { tick: number; cells: number[]; fault: boolean };
export type Value = { energy: number; loss: number } | null;
export function valueAt(p: Policy, s: Node): Value {
  const k = 2 * s.tick + Number(s.fault),
    c = encode(s.cells);
  return p.energy[k][c] < 0
    ? null
    : { energy: p.energy[k][c], loss: p.loss[k][c] };
}
export function choiceAt(p: Policy, s: Node): number[] | null {
  const c = p.choice[2 * s.tick + Number(s.fault)][encode(s.cells)];
  return c < 0 ? null : decode(c, p.n);
}

// ---------- The smallest artistic concession ----------
export type Edit = { beat: number; screen: number; pixel: number };
const cueEdits = (tick: number, from: number, to: number): Edit[] =>
  Array.from({ length: 21 }, (_, b) => b)
    .filter((b) => ((from ^ to) >> b) & 1)
    .map((b) => {
      const screen = b < 6 ? 0 : b < 12 ? 1 : 2;
      return { beat: tick, screen, pixel: b - 6 * screen };
    });
const compareEdits = (a: Edit[], b: Edit[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const d =
      a[i].beat - b[i].beat ||
      a[i].screen - b[i].screen ||
      a[i].pixel - b[i].pixel;
    if (d) return d;
  }
  return a.length - b.length;
};
export function applyEdits(score: Score, edits: Edit[]): Score {
  const cues: Cue[] = structuredClone(score.cues);
  for (const e of edits) {
    const m = cues.find((c) => c.tick === e.beat)!.masks,
      has = m[e.screen].includes(e.pixel);
    m[e.screen] = has
      ? m[e.screen].filter((p) => p !== e.pixel)
      : [...m[e.screen], e.pixel].sort((a, b) => a - b);
  }
  return { ...score, cues };
}

/**
 * Fewest pixel toggles that make the score guaranteed.
 *
 * At a cue beat every branch must show one image, and that image must be castable by
 * some legal pose. So instead of trying pixel sets we try castable images per cue:
 * for k = 0, 1, 2... list every combination of images at total distance exactly k,
 * sort by the resulting edit list, and return the first that is guaranteed feasible.
 * Smaller k were exhausted first, so the result is minimal and lexicographically first.
 * Winning sets are memoised by the images of the later cues, which they depend on.
 */
export function concession(score: Score, budgetMs = 45000) {
  const began = performance.now();
  const board = new Board(score);
  const { H, size, poses, mark, seal } = board;
  type Layer = { free: Uint8Array; used: Uint8Array; any: boolean };
  // Which images can appear at each cue, given distance to and from home.
  const images = score.cues.map((c) => {
    const want = maskBits(c.masks),
      seen = new Set<number>(),
      left = Math.min(c.tick, H - c.tick);
    for (const s of poses)
      if (board.far[s] <= 2 * left && board.farthest[s] <= left)
        seen.add(board.mask[s]);
    return Array.from(seen, (m) => ({
      m,
      d: bits(m ^ want),
      edits: cueEdits(c.tick, want, m),
    })).sort((a, b) => a.d - b.d || compareEdits(a.edits, b.edits));
  });
  const closing: Layer = {
    free: new Uint8Array(size),
    used: new Uint8Array(size),
    any: true,
  };
  closing.free[board.homeCode] = closing.used[board.homeCode] = 1;
  const back = (next: Layer, t: number, want: number | undefined): Layer => {
    const out: Layer = {
      free: new Uint8Array(size),
      used: new Uint8Array(size),
      any: false,
    };
    if (!next.any) return out;
    const left = Math.min(t, H - t);
    for (let q = 0; q < poses.length; q++) {
      const s = poses[q];
      if (board.far[s] > 2 * left || board.farthest[s] > left) continue;
      if (want !== undefined && board.mask[s] !== want) continue;
      const before = mark[s],
        ok = (r: number, set: Uint8Array) =>
          set[r] === 1 && ((before | mark[r]) & seal) !== seal;
      let used = 0,
        free = 0;
      board.each(s, (full, a, b, _e, moved) => {
        if (!used && ok(full, next.used)) used = 1;
        if (
          !free &&
          ok(full, next.free) &&
          (moved < 1 || (a >= 0 && ok(a, next.used))) &&
          (moved < 2 || (b >= 0 && ok(b, next.used)))
        )
          free = 1;
      });
      out.used[s] = used;
      out.free[s] = free;
      if (free) out.any = true;
    }
    return out;
  };
  // memo[i] : images of cues i.. -> winning layer at the beat of cue i
  const memo = new Map<string, Layer>();
  let solved = 0;
  const wins = (chosen: number[], i: number): Layer => {
    if (i === chosen.length) return closing;
    const key = i + ":" + chosen.slice(i).join(",");
    const known = memo.get(key);
    if (known) return known;
    const t = score.cues[i].tick,
      later = i + 1 < chosen.length ? score.cues[i + 1].tick : H;
    let layer = wins(chosen, i + 1);
    if (t === H) {
      const set = Uint8Array.from(closing.free);
      if (board.mask[board.homeCode] !== chosen[i]) set.fill(0);
      layer = { free: set, used: set, any: set[board.homeCode] === 1 };
    } else
      for (let b = later - 1; b >= t; b--)
        layer = back(layer, b, b === t ? chosen[i] : undefined);
    solved++;
    if (memo.size > 400) memo.clear();
    memo.set(key, layer);
    return layer;
  };
  const feasible = (chosen: number[]) => {
    let layer = wins(chosen, 0);
    for (let b = (score.cues[0]?.tick ?? H) - 1; b >= 0 && layer.any; b--)
      layer = back(layer, b, undefined);
    return layer.free[board.homeCode] === 1;
  };
  const floor = images.reduce((n, l) => n + (l[0]?.d ?? 99), 0);
  let tested = 0;
  for (let k = floor; k <= 21 * score.cues.length; k++) {
    const combos: { masks: number[]; edits: Edit[] }[] = [];
    const rest = images.map((_, i) =>
      images.slice(i + 1).reduce((n, l) => n + l[0].d, 0),
    );
    const pick = (i: number, left: number, masks: number[], edits: Edit[]) => {
      if (i === images.length) {
        if (left === 0) combos.push({ masks, edits });
        return;
      }
      for (const o of images[i]) {
        if (o.d + rest[i] > left) break;
        pick(i + 1, left - o.d, [...masks, o.m], [...edits, ...o.edits]);
      }
    };
    pick(0, k, [], []);
    combos.sort((a, b) => compareEdits(a.edits, b.edits));
    for (const c of combos) {
      if (performance.now() - began > budgetMs)
        return {
          found: false as const,
          exhausted: false,
          atLeast: k,
          tested,
          ms: performance.now() - began,
        };
      tested++;
      if (feasible(c.masks))
        return {
          found: true as const,
          edits: c.edits,
          score: applyEdits(score, c.edits),
          count: k,
          tested,
          solved,
          ms: performance.now() - began,
        };
    }
  }
  return {
    found: false as const,
    exhausted: true,
    atLeast: null,
    tested,
    ms: performance.now() - began,
  };
}
