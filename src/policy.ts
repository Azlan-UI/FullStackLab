// Explanations built on top of the planner: every instruction's fate, comparison
// directors, and the exportable certificate.
import { Model } from "./light";
import { Node, Policy, Value, choiceAt, valueAt } from "./planner";
import {
  Position,
  Score,
  coord,
  identity,
  instructions,
  label,
  opening,
  outcomesOf,
  placements,
  scoreId,
  step,
} from "./tower";

export const compareValue = (a: Value, b: Value) =>
  a === b ? 0 : !a ? 1 : !b ? -1 : a.energy - b.energy || a.loss - b.loss;
const add = (c: { energy: number; loss: number }, v: Value): Value =>
  v && { energy: c.energy + v.energy, loss: c.loss + v.loss };
const plain = (s: Node): Position => ({
  ...s,
  previous: null,
  energy: 0,
  loss: 0,
});
const keyOf = (s: Node) => `${s.tick}:${s.cells.join(",")}:${Number(s.fault)}`;

/** All outcomes of one instruction and its guaranteed value. */
export function judge(
  score: Score,
  model: Model,
  policy: Policy,
  s: Node,
  target: number[],
) {
  const outcomes = outcomesOf(s, target).map((stall) => {
    const f = step(score, model, plain(s), target, stall);
    const next = f.legal ? valueAt(policy, f.next!) : null;
    return {
      stall,
      outcome: f.outcome,
      cells: f.next?.cells ?? null,
      cost: f.cost,
      remaining: next,
      value: f.legal ? add(f.cost!, next) : null,
      reason: f.legal
        ? next
          ? null
          : "No guaranteed continuation from this pose"
        : f.reasons.join("; "),
    };
  });
  const value = outcomes.reduce<Value>(
    (w, o) => (compareValue(o.value, w) > 0 ? o.value : w),
    outcomes[0].value,
  );
  return { target, value, admissible: value !== null, outcomes };
}

export function decisions(score: Score, model: Model, policy: Policy, s: Node) {
  if (s.tick >= score.haze.length)
    return { possible: 0, admissible: 0, preferred: null, options: [] };
  const all = instructions(score, s.cells).map((t) =>
    judge(score, model, policy, s, t),
  );
  return {
    possible: all.length,
    admissible: all.filter((o) => o.admissible).length,
    preferred: choiceAt(policy, s),
    options: all.sort((a, b) => compareValue(a.value, b.value)),
  };
}

/** The preferred route, following the outcome chosen by pick at every beat. */
function follow(
  score: Score,
  model: Model,
  policy: Policy,
  from: Node,
  pick: (o: ReturnType<typeof judge>) => number,
) {
  const beats = [];
  let p = plain(from);
  while (p.tick < score.haze.length) {
    const target = choiceAt(policy, p);
    if (!target) return null;
    const o = judge(score, model, policy, p, target);
    const stall = pick(o);
    const f = step(score, model, p, target, stall);
    beats.push({
      beat: p.tick + 1,
      target,
      stall,
      outcome: f.outcome,
      cells: f.next!.cells,
      energy: f.next!.energy,
      loss: f.next!.loss,
    });
    p = f.next!;
  }
  return { beats, total: { energy: p.energy, loss: p.loss } };
}
export function routes(score: Score, model: Model, policy: Policy, s: Node) {
  const worst = follow(
    score,
    model,
    policy,
    s,
    (o) => o.outcomes.find((x) => compareValue(x.value, o.value) === 0)!.stall,
  );
  const uninterrupted = follow(score, model, policy, s, () => -1);
  return { worst, uninterrupted };
}

/**
 * A fixed sequence repeats the uninterrupted targets whatever happens. Each possible
 * single stall is played against it and against the adaptive policy.
 */
export function fixedComparison(score: Score, model: Model, policy: Policy) {
  const plan = routes(score, model, policy, opening(score)).uninterrupted;
  if (!plan) return null;
  const traces = [];
  let p: Position = opening(score);
  for (const { target, beat } of plan.beats) {
    for (const stall of outcomesOf(p, target).filter((o) => o >= 0)) {
      let fixed = step(score, model, p, target, stall),
        mine: Position = fixed.next!;
      let failure: string | null = null,
        failedAt: number | null = null,
        changed: { beat: number; fixed: number[]; adaptive: number[] } | null =
          null;
      for (let t = beat; t < plan.beats.length; t++) {
        const want = plan.beats[t].target,
          choice = choiceAt(policy, mine)!;
        if (!changed && choice.join() !== want.join())
          changed = { beat: t + 1, fixed: want, adaptive: choice };
        if (!failure) {
          fixed = step(score, model, fixed.next!, want);
          if (!fixed.legal) {
            failure = fixed.reasons.join("; ");
            failedAt = t + 1;
          }
        }
        mine = step(score, model, mine, choice).next!;
      }
      traces.push({
        stallBeat: beat,
        cube: label(stall),
        fixed: failure
          ? { completed: false, failedAt, reason: failure }
          : {
              completed: true,
              energy: fixed.next!.energy,
              loss: fixed.next!.loss,
            },
        adaptive: { completed: true, energy: mine.energy, loss: mine.loss },
        firstDifference: changed,
      });
    }
    p = step(score, model, p, target).next!;
  }
  const differing = traces
    .filter((t) => t.firstDifference)
    .map((t) => t.firstDifference!.beat);
  return {
    targets: plan.beats.map((b) => b.target),
    traces,
    earliestDifference: differing.length ? Math.min(...differing) : null,
    explanation: differing.length
      ? `After a stall the adaptive policy first departs from the fixed sequence at beat ${Math.min(...differing)}.`
      : "No such decision exists: after every permitted stall the policy still sends the same targets, because each already names an absolute pose that the delayed cube can rejoin.",
  };
}

const distance = (a: number[], b: number[]) =>
  a.reduce(
    (n, c, i) =>
      n + coord(c).reduce((m, v, k) => m + Math.abs(v - coord(b[i])[k]), 0),
    0,
  );
const permutations = (a: number[]): number[][] =>
  a.length < 2
    ? [a]
    : a.flatMap((v, i) =>
        permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [
          v,
          ...r,
        ]),
      );

/** The director who only chases the next cue, and every way a single stall can undo them. */
export function chaser(score: Score, model: Model, policy: Policy) {
  const goals = new Map<number, number[][]>();
  const choose = (p: Position) => {
    const cue = score.cues.find((c) => c.tick > p.tick);
    if (!goals.has(cue?.tick ?? 0))
      goals.set(
        cue?.tick ?? 0,
        cue
          ? placements(score, cue.masks).sets.flatMap(permutations)
          : [score.home],
      );
    const goal = goals.get(cue?.tick ?? 0)!;
    let best: { target: number[]; d: number } | null = null;
    for (const t of instructions(score, p.cells)) {
      if (!step(score, model, p, t).legal) continue;
      const d = goal.reduce((m, g) => Math.min(m, distance(t, g)), Infinity);
      if (!best || d < best.d) best = { target: t, d };
    }
    return best?.target ?? null;
  };
  type Trace = {
    stall: string | null;
    completed: boolean;
    failedAt?: number;
    reason?: string;
    energy?: number;
    loss?: number;
    targets: number[][];
    firstUnsafe: number | null;
  };
  const traces: Trace[] = [];
  const walk = (
    p: Position,
    stall: string | null,
    targets: number[][],
    unsafe: number | null,
  ) => {
    if (p.tick === score.haze.length)
      return void traces.push({
        stall,
        completed: true,
        energy: p.energy,
        loss: p.loss,
        targets,
        firstUnsafe: unsafe,
      });
    const target = choose(p);
    if (!target)
      return void traces.push({
        stall,
        completed: false,
        failedAt: p.tick + 1,
        reason: "No legal instruction remains",
        targets,
        firstUnsafe: unsafe,
      });
    const risky =
      unsafe ??
      (judge(score, model, policy, p, target).admissible ? null : p.tick + 1);
    for (const o of outcomesOf(p, target)) {
      const f = step(score, model, p, target, o),
        name = o < 0 ? stall : `${label(o)} at beat ${p.tick + 1}`;
      if (!f.legal)
        traces.push({
          stall: name,
          completed: false,
          failedAt: p.tick + 1,
          reason: f.reasons.join("; "),
          targets: [...targets, target],
          firstUnsafe: risky,
        });
      else walk(f.next!, name, [...targets, target], risky);
    }
  };
  walk(opening(score), null, [], null);
  return {
    branches: traces.length,
    completed: traces.filter((t) => t.completed).length,
    uninterrupted: traces.find((t) => t.stall === null) ?? null,
    firstFailure: traces.find((t) => !t.completed) ?? null,
    traces,
  };
}

/**
 * Certificate. Every node carries its exact remaining value. Nodes reached by the
 * chosen instruction form the policy; the others are kept because their values are
 * what rules out the alternatives.
 */
export function certificate(score: Score, model: Model, policy: Policy) {
  const nodes: Record<string, unknown> = {},
    root: Node = { tick: 0, cells: score.home, fault: false };
  const rootValue = valueAt(policy, root),
    queue = [root],
    seen = new Set([keyOf(root)]);
  const want = (s: Node) => {
    if (!seen.has(keyOf(s))) {
      seen.add(keyOf(s));
      queue.push(s);
    }
    return keyOf(s);
  };
  while (queue.length) {
    const s = queue.pop()!,
      value = valueAt(policy, s),
      pick = value && choiceAt(policy, s);
    if (s.tick === score.haze.length) {
      nodes[keyOf(s)] = {
        value: value && [value.energy, value.loss],
        closing: true,
      };
      continue;
    }
    const refutations: unknown[] = [];
    let outcomes: Record<string, string> | undefined;
    for (const t of instructions(score, s.cells)) {
      const frames = outcomesOf(s, t).map((o) => ({
        o,
        f: step(score, model, plain(s), t, o),
      }));
      if (pick && t.join() === pick.join()) {
        outcomes = Object.fromEntries(
          frames.map(({ o, f }) => [o, want(f.next!)]),
        );
        continue;
      }
      const broken = frames.find(({ f }) => !f.legal);
      if (broken) {
        if (!value)
          refutations.push({
            target: t,
            stall: broken.o,
            violation: broken.f.reasons[0],
          });
        continue;
      }
      // One outcome that is already bad enough is sufficient evidence against t.
      const strict =
        pick !== null &&
        t.findIndex((c, i) => c !== pick[i]) >= 0 &&
        lower(t, pick);
      const enough = frames.filter(({ f }) => {
        const d = compareValue(add(f.cost!, valueAt(policy, f.next!)), value);
        return value
          ? strict
            ? d > 0
            : d >= 0
          : valueAt(policy, f.next!) === null;
      });
      const witness =
        enough.find(({ f }) => seen.has(keyOf(f.next!))) ?? enough[0];
      const next = want(witness.f.next!);
      if (!value) refutations.push({ target: t, stall: witness.o, next });
    }
    nodes[keyOf(s)] = value
      ? { value: [value.energy, value.loss], target: pick, outcomes }
      : { value: null, ...(rootValue ? {} : { refutations }) };
  }
  const r = routes(score, model, policy, root);
  return {
    format: "parallax-certificate/1",
    verdict: rootValue ? "guaranteed" : "impossible",
    score: scoreId(score),
    title: score.title,
    model: { version: model.version, id: identity(model) },
    root: keyOf(root),
    value: rootValue && [rootValue.energy, rootValue.loss],
    worstPath: r.worst?.beats.map((b) => b.stall) ?? null,
    nodeCount: Object.keys(nodes).length,
    nodes,
  };
}
const lower = (a: number[], b: number[]) => {
  const i = a.findIndex((c, k) => c !== b[k]);
  return i >= 0 && a[i] < b[i];
};
