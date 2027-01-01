// Independent certificate verifier. Shares no code with src: geometry is done on
// coordinate triples, motion by comparing trajectories at every quarter beat.
// node scripts/verify.cjs <score.json> <model.json> <certificate.json>
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const id = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const sorted = (a) => [...new Set(a)].sort((x, y) => x - y);

function makeRules(score, model) {
  const H = score.haze.length;
  const xyz = (c) => ({
    x: c % 3,
    y: ((c - (c % 3)) / 3) % 3,
    z: c >= 9 ? 1 : 0,
  });
  const cell = ({ x, y, z }) => x + 3 * y + 9 * z;
  const STEPS = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  const reach = (c) => {
    const p = xyz(c);
    return STEPS.map(([x, y, z]) => ({ x: p.x + x, y: p.y + y, z: p.z + z }))
      .filter(
        (q) =>
          q.x >= 0 && q.x < 3 && q.y >= 0 && q.y < 3 && q.z >= 0 && q.z < 2,
      )
      .map(cell)
      .filter((c2) => !score.blocked.includes(c2));
  };
  const meets = (from, to) => {
    for (let q = 1; q <= 4; q++) {
      const at = from.map((c, i) => {
        const a = xyz(c),
          b = xyz(to[i]);
        return [
          a.x + ((b.x - a.x) * q) / 4,
          a.y + ((b.y - a.y) * q) / 4,
          a.z + ((b.z - a.z) * q) / 4,
        ].join();
      });
      if (new Set(at).size < at.length) return true;
    }
    return false;
  };
  const salt = (cells) =>
    sorted(
      cells.map((c) => {
        const p = xyz(c);
        return p.x + p.y + 5 * p.z;
      }),
    );
  const screens = (cells) => {
    const p = cells.map(xyz);
    return [
      sorted(p.map((q) => q.x + 3 * q.z)),
      sorted(p.map((q) => q.y + 3 * q.z)),
      sorted(p.map((q) => q.x + 3 * q.y)),
    ];
  };
  const chance = (contrast, focus, haze) => {
    if (model.kind === "constant") return model.p;
    if (model.kind === "grid") {
      const g = model.cells,
        b = (v, n) => Math.min(n - 1, Math.floor(v * n));
      return g[b(contrast / 100, g.length)][b(focus / 100, g[0].length)][
        b(haze / 25, g[0][0].length)
      ];
    }
    const [a, b, c, d] = model.w;
    return (
      1 /
      (1 +
        Math.exp(
          -(a + (contrast / 100) * b + (focus / 100) * c + (haze / 25) * d),
        ))
    );
  };
  function targets(cells) {
    const out = [cells];
    for (let i = 0; i < cells.length; i++)
      for (const a of reach(cells[i])) {
        out.push(cells.map((c, k) => (k === i ? a : c)));
        for (let j = i + 1; j < cells.length; j++)
          for (const b of reach(cells[j]))
            out.push(cells.map((c, k) => (k === i ? a : k === j ? b : c)));
      }
    return out.filter((t) => !meets(cells, t));
  }
  // Returns { violation } or { next, cost }.
  function play(state, target, stall) {
    const now = target.map((c, i) => (i === stall ? state.cells[i] : c)),
      tick = state.tick + 1;
    if (meets(state.cells, now)) return { violation: "collision" };
    const seen = new Set([...salt(state.cells), ...salt(now)]);
    if (score.seal.every((p) => seen.has(p)))
      return { violation: "seal revealed" };
    const cue = score.cues.find((c) => c.tick === tick);
    if (
      cue &&
      JSON.stringify(screens(now)) !== JSON.stringify(cue.masks.map(sorted))
    )
      return { violation: "cue missed" };
    if (tick === H && now.some((c, i) => c !== score.home[i]))
      return { violation: "not home" };
    let energy = 0;
    target.forEach((c, i) => {
      if (c !== state.cells[i])
        energy += xyz(c).z !== xyz(state.cells[i]).z ? 2 : 1;
    });
    const moved = now.filter((c, i) => c !== state.cells[i]).length;
    const p = chance(
      20 * salt(now).length,
      100 - 20 * moved,
      score.haze[tick - 1],
    );
    return {
      next: { tick, cells: now, fault: state.fault || stall >= 0 },
      cost: [energy, Math.floor(1000 * (1 - p) + 0.5)],
    };
  }
  const outcomes = (state, target) => [
    -1,
    ...(state.fault
      ? []
      : target.flatMap((c, i) => (c !== state.cells[i] ? [i] : []))),
  ];
  return { H, targets, play, outcomes };
}
const keyOf = (s) => `${s.tick}:${s.cells.join(",")}:${Number(s.fault)}`;
const parse = (k) => {
  const [t, c, f] = k.split(":");
  return { tick: Number(t), cells: c.split(",").map(Number), fault: f === "1" };
};
const cmp = (a, b) =>
  a === null
    ? b === null
      ? 0
      : 1
    : b === null
      ? -1
      : a[0] - b[0] || a[1] - b[1];
const less = (a, b) => {
  const i = a.findIndex((c, k) => c !== b[k]);
  return i >= 0 && a[i] < b[i];
};

function verify(score, model, cert) {
  const R = makeRules(score, model);
  const reject = (claim, at, legal = false) => ({
    valid: false,
    legal,
    optimal: false,
    verdict: cert.verdict,
    rejectedClaim: claim,
    at,
  });
  const canon = {
    title: score.title,
    home: score.home,
    blocked: sorted(score.blocked),
    seal: sorted(score.seal),
    haze: score.haze,
    cues: score.cues.map((c) => ({ tick: c.tick, masks: c.masks.map(sorted) })),
  };
  if (cert.score !== id(canon))
    return reject("Certificate belongs to a different score", "score");
  if (cert.model?.id !== id(model))
    return reject("Certificate belongs to a different model", "model");
  const root = { tick: 0, cells: score.home, fault: false };
  if (cert.root !== keyOf(root))
    return reject("Root is not the opening pose", "root");
  const node = (k) =>
    Object.hasOwn(cert.nodes, k) ? cert.nodes[k] : undefined;
  if (!node(cert.root)) return reject("Opening state is absent", cert.root);
  if (cmp(node(cert.root).value, cert.value ?? null) !== 0)
    return reject("Headline value differs from the opening state", cert.root);
  if ((cert.verdict === "guaranteed") !== (cert.value !== null))
    return reject("Verdict contradicts the value", cert.root);

  // 1. The performance: walk the chosen instructions through every permitted outcome.
  let policyStates = 0;
  if (cert.verdict === "guaranteed") {
    const stack = [cert.root],
      seen = new Set(stack);
    while (stack.length) {
      const k = stack.pop(),
        n = node(k),
        s = parse(k);
      policyStates++;
      if (!n) return reject("Absent branch", k);
      if (n.value === null) return reject("Policy reaches a losing state", k);
      if (s.tick === R.H) {
        if (s.cells.some((c, i) => c !== score.home[i]))
          return reject("Unreachable claim of success", k);
        if (cmp(n.value, [0, 0]))
          return reject("Closing state must cost (0, 0)", k);
        continue;
      }
      if (
        !Array.isArray(n.target) ||
        !R.targets(s.cells).some((t) => t.join() === n.target.join())
      )
        return reject("Instruction is not possible", k);
      const need = R.outcomes(s, n.target);
      if (Object.keys(n.outcomes ?? {}).length !== need.length)
        return reject("Absent or surplus outcome", k);
      let worst = null,
        first = true;
      for (const o of need) {
        const r = R.play(s, n.target, o);
        if (r.violation) return reject(`Outcome ${o}: ${r.violation}`, k);
        const claimed = n.outcomes[o];
        if (claimed === undefined)
          return reject(`Absent branch for outcome ${o}`, k);
        if (parse(claimed).tick !== s.tick + 1)
          return reject("Successor does not advance one beat (cycle)", k);
        if (claimed !== keyOf(r.next))
          return reject(`Outcome ${o} names the wrong successor`, k);
        const m = node(claimed);
        if (!m) return reject(`Absent branch for outcome ${o}`, claimed);
        if (m.value === null)
          return reject("Policy reaches a losing state", claimed);
        const v = [r.cost[0] + m.value[0], r.cost[1] + m.value[1]];
        if (first || cmp(v, worst) > 0) worst = v;
        first = false;
        if (!seen.has(claimed)) {
          seen.add(claimed);
          stack.push(claimed);
        }
      }
      if (cmp(worst, n.value))
        return reject(`Value ${n.value} should be ${worst}`, k);
    }
    let s = root,
      total = [0, 0];
    for (const o of cert.worstPath ?? []) {
      const r = R.play(s, node(keyOf(s)).target, o);
      if (!r.next || (o >= 0 && s.fault))
        return reject("Worst path is not playable", keyOf(s));
      total = [total[0] + r.cost[0], total[1] + r.cost[1]];
      s = r.next;
    }
    if (s.tick !== R.H || cmp(total, cert.value))
      return reject("Worst path does not attain the guaranteed pair", keyOf(s));
  }

  // 2. Optimality or impossibility: every node in the table must be exactly right.
  const legal = cert.verdict === "guaranteed";
  let checked = 0;
  for (const k of Object.keys(cert.nodes)) {
    const n = node(k),
      s = parse(k);
    if (keyOf(s) !== k || s.tick < 0 || s.tick > R.H)
      return reject("Malformed state", k, legal);
    if (s.tick === R.H) {
      const home = s.cells.every((c, i) => c === score.home[i]);
      if (home !== (n.value !== null))
        return reject("Closing value is wrong", k, legal);
      if (home && cmp(n.value, [0, 0]))
        return reject("Closing state must cost (0, 0)", k, legal);
      continue;
    }
    let chosen = false;
    for (const t of R.targets(s.cells)) {
      checked++;
      const same = n.value !== null && t.join() === (n.target ?? []).join();
      let worst = null,
        first = true,
        refuted = false;
      for (const o of R.outcomes(s, t)) {
        const r = R.play(s, t, o),
          m = r.next && node(keyOf(r.next));
        const v = r.violation
          ? null
          : m
            ? m.value && [r.cost[0] + m.value[0], r.cost[1] + m.value[1]]
            : undefined;
        if (v === undefined) {
          if (same) return reject("Absent branch", keyOf(r.next), legal);
          continue;
        }
        if (first || cmp(v, worst) > 0) worst = v;
        first = false;
        const d = cmp(v, n.value);
        if (n.value === null ? v === null : less(t, n.target) ? d > 0 : d >= 0)
          refuted = true;
      }
      if (same) {
        chosen = true;
        if (cmp(worst, n.value))
          return reject(`Value ${n.value} should be ${worst}`, k, legal);
      } else if (!refuted)
        return reject(`Instruction ${t.join()} is not ruled out`, k, legal);
      if (cert.verdict === "impossible" && n.value === null) {
        const r = (n.refutations ?? []).find(
          (x) => x.target.join() === t.join(),
        );
        if (!r) return reject(`Instruction ${t.join()} is unexplained`, k);
        if (!R.outcomes(s, t).includes(r.stall))
          return reject("Refutation uses a forbidden outcome", k);
        const p = R.play(s, t, r.stall);
        if (
          r.violation
            ? !p.violation
            : p.violation ||
              keyOf(p.next) !== r.next ||
              node(r.next)?.value !== null
        )
          return reject(`Refutation of ${t.join()} does not hold`, k);
      }
    }
    if (n.value !== null && !chosen)
      return reject("Instruction is not possible", k, legal);
  }
  return {
    valid: true,
    legal,
    optimal: legal,
    verdict: cert.verdict,
    value: cert.value,
    policyStates,
    nodes: Object.keys(cert.nodes).length,
    instructionsChecked: checked,
  };
}
module.exports = { verify, makeRules };
if (require.main === module) {
  const [a, b, c] = process.argv
    .slice(2)
    .map((f) => JSON.parse(fs.readFileSync(f)));
  const result = verify(a, b, c);
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) process.exitCode = 1;
}
