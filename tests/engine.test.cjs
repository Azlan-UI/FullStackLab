const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const T = require("../dist/tower"),
  { probability, lossFor } = require("../dist/light");
const {
  solve,
  valueAt,
  choiceAt,
  concession,
  applyEdits,
} = require("../dist/planner");
const P = require("../dist/policy"),
  { verify, makeRules } = require("../scripts/verify.cjs"),
  { replay } = require("../scripts/replay.cjs");
const { shippedScores, shippedModels } = require("../dist/library");
const read = (f) => JSON.parse(fs.readFileSync(f));
const model = read("data/model.json"),
  orbit = read("data/orbit.json"),
  tide = read("data/tide.json");
const matinee = structuredClone(orbit);
matinee.cues[0].tick = 1;
const caretaker = {
  title: "Caretaker",
  home: [0, 2, 16],
  blocked: [],
  seal: [0, 1, 2],
  haze: [0, 0, 0, 0],
  cues: [],
};
const at = (score, cells, tick = 0, fault = false) => ({ tick, cells, fault });
// A separate calculation: plain recursion over the verifier's rules, not the planner's tables.
function exhaustive(score, m) {
  const R = makeRules(score, m),
    memo = new Map();
  const go = (s) => {
    if (s.tick === R.H)
      return s.cells.join() === score.home.join() ? [0, 0] : null;
    const k = `${s.tick}|${s.cells}|${s.fault}`;
    if (memo.has(k)) return memo.get(k);
    let best = null;
    for (const t of R.targets(s.cells)) {
      let worst = [-1, -1];
      for (const o of R.outcomes(s, t)) {
        const r = R.play(s, t, o),
          v = r.violation ? null : go(r.next);
        if (!v) {
          worst = null;
          break;
        }
        const c = [v[0] + r.cost[0], v[1] + r.cost[1]];
        if (c[0] > worst[0] || (c[0] === worst[0] && c[1] > worst[1]))
          worst = c;
      }
      if (
        worst &&
        (!best ||
          worst[0] < best[0] ||
          (worst[0] === best[0] && worst[1] < best[1]))
      )
        best = worst;
    }
    memo.set(k, best);
    return best;
  };
  return go({ tick: 0, cells: score.home, previous: null, fault: false });
}
let seed = 7;
const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
function synthetic() {
  const cells = [...Array(18).keys()],
    take = () => cells.splice(rnd(cells.length), 1)[0];
  const home = [take(), take()],
    blocked = [take(), take(), take(), take()];
  const H = 4,
    score = {
      title: "Synthetic " + seed,
      home,
      blocked,
      seal: T.unique([rnd(10), rnd(10), rnd(10)]),
      haze: Array.from({ length: H }, () => rnd(26)),
      cues: [],
    };
  let pose = home;
  for (let i = 0; i < 2; i++) {
    const o = T.instructions(score, pose);
    pose = o[rnd(o.length)];
  }
  if (rnd(3)) score.cues.push({ tick: 2, masks: T.project(pose).slice(0, 3) });
  return score;
}

test("the two ends of the tower have the stated coordinates", () => {
  assert.deepEqual(T.coord(0), [0, 0, 0]);
  assert.deepEqual(T.coord(17), [2, 2, 1]);
});
test("each projection follows its formula for all 18 cells", () => {
  for (let c = 0; c < 18; c++) {
    const x = c % 3,
      y = Math.floor(c / 3) % 3,
      z = Math.floor(c / 9);
    assert.deepEqual(T.pixelsOf(c), [
      x + 3 * z,
      y + 3 * z,
      x + 3 * y,
      x + y + 5 * z,
    ]);
  }
});
test("cells 2 and 3 are not neighbours, nor are 8 and 11", () => {
  assert.equal(T.adjacent(2, 3), false);
  assert.equal(T.adjacent(8, 11), false);
  assert.equal(T.adjacent(0, 9), true);
});
test("an extra dark pixel misses a cue as much as a missing one", () => {
  const s = { ...orbit, cues: [{ tick: 1, masks: [[0], [0], [0]] }] };
  assert.ok(T.cueDifference(s, 1, [0, 2, 16]));
  assert.equal(
    T.step(
      { ...orbit, cues: [{ tick: 1, masks: [[], [], []] }] },
      model,
      T.opening(orbit),
      orbit.home,
      -1,
    ).legal,
    false,
  );
});
test("caretaker: two frames without the seal make a photograph with it", () => {
  const f = T.step(caretaker, model, T.opening(caretaker), [3, 2, 16], -1);
  assert.deepEqual(f.wall.previous, [0, 2, 8]);
  assert.deepEqual(f.wall.current, [1, 2, 8]);
  assert.equal(f.wall.breach, true);
  assert.equal(f.legal, false);
});
test("caretaker: the stall keeps the seal hidden", () =>
  assert.equal(
    T.step(caretaker, model, T.opening(caretaker), [3, 2, 16], 0).wall.breach,
    false,
  ));
test("the wall remembers one beat only", () => {
  const s = {
    ...T.opening(caretaker),
    cells: [3, 2, 16],
    previous: [0, 2, 16],
    tick: 1,
  };
  assert.deepEqual(
    T.step(caretaker, model, s, [3, 2, 16], -1).wall.visible,
    [1, 2, 8],
  );
});
test("three movers, swaps and blocked cells are refused", () => {
  const s = { ...caretaker, home: [0, 1, 16] };
  assert.match(T.instructionFault(s, [0, 1, 16], [1, 0, 16]), /./);
  assert.match(T.instructionFault(s, [0, 1, 16], [3, 2, 17]), /./);
  assert.match(
    T.instructionFault({ ...s, blocked: [3] }, [0, 1, 16], [3, 1, 16]),
    /./,
  );
});
test("the instruction generator agrees with the validator on every pose pair", () => {
  const s = { ...caretaker, home: [0, 5], blocked: [1, 9] },
    ok = new Set(T.instructions(s, [0, 5]).map(String));
  for (let a = 0; a < 18; a++)
    for (let b = 0; b < 18; b++)
      assert.equal(
        ok.has(`${a},${b}`),
        !T.instructionFault(s, [0, 5], [a, b]),
        `${a},${b}`,
      );
});
test("a follower collides when the cube ahead stalls", () => {
  const s = { ...caretaker, home: [0, 1], seal: [9] },
    f = T.step(s, model, T.opening(s), [1, 2], 1);
  assert.equal(f.legal, false);
  assert.match(f.reasons.join(), /coll|same|share|cell/i);
});
test("a stall is spent once and never returns", () => {
  const f = T.step(caretaker, model, T.opening(caretaker), [1, 2, 16], 0);
  assert.equal(f.next.fault, true);
  const g = T.step(caretaker, model, f.next, f.next.cells, -1);
  assert.equal(g.next.fault, true);
  assert.deepEqual(T.outcomesOf(g.next, [1, 2, 16]), [-1]);
});
test("a stalled vertical move still costs 2 energy, but focus counts real movers", () => {
  const s = { ...caretaker, seal: [9] },
    go = T.step(s, model, T.opening(s), [9, 2, 16], -1),
    stay = T.step(s, model, T.opening(s), [9, 2, 16], 0);
  assert.equal(go.cost.energy, 2);
  assert.equal(stay.cost.energy, 2);
  assert.equal(
    stay.cost.loss,
    lossFor(model, {
      contrast: 20 * T.project([0, 2, 16])[3].length,
      focus: 100,
      haze: 0,
    }),
  );
});
test("loss is 1000 times the miss, rounded half up, and p stays within 0 and 1", () => {
  const p = probability(model, { contrast: 60, focus: 80, haze: 5 });
  assert.ok(p > 0 && p < 1);
  assert.equal(
    lossFor(model, { contrast: 60, focus: 80, haze: 5 }),
    Math.floor(1000 * (1 - p) + 0.5),
  );
});
test("labels matter at the closing beat", () => {
  const s = { ...caretaker, home: [0, 2, 16], seal: [9] },
    f = T.step(
      s,
      model,
      { ...T.opening(s), tick: 3, cells: [2, 0, 16], previous: [2, 0, 16] },
      [2, 0, 16],
      -1,
    );
  assert.equal(f.legal, false);
});
test("malformed scores name every bad field and duplicate pixel", () => {
  const r = T.validateScore({
    ...orbit,
    home: [0, 0, 99],
    haze: [1],
    extra: 1,
    cues: [{ tick: 2, masks: [[0, 0], [1], [2]] }],
  });
  assert.equal(r.score, undefined);
  for (const w of ["home", "haze", "extra", "duplicate"])
    assert.match(r.errors.join("\n").toLowerCase(), new RegExp(w));
});
test("a well-formed but unattainable cue reaches the feasibility analysis", () => {
  const s = { ...orbit, cues: [{ tick: 2, masks: [[0], [5], [8]] }] };
  assert.ok(T.validateScore(s).score);
  assert.equal(T.placements(s, s.cues[0].masks).occupiedSets, 0);
  assert.equal(valueAt(solve(s, model), at(s, s.home)), null);
});
test("placements count sets and labelled assignments separately", () => {
  const r = T.placements(orbit, orbit.cues[0].masks);
  assert.equal(r.occupiedSets, 1);
  assert.equal(r.labelledAssignments, 6);
});
test("public scores have the recorded guaranteed pairs", () => {
  assert.deepEqual(valueAt(solve(orbit, model), at(orbit, orbit.home)), {
    energy: 14,
    loss: 2016,
  });
  assert.deepEqual(valueAt(solve(tide, model), at(tide, tide.home)), {
    energy: 14,
    loss: 1538,
  });
});
test("24 seeded synthetic scores match an independent exhaustive calculation", () => {
  let possible = 0;
  for (let i = 0; i < 24; i++) {
    const s = synthetic(),
      v = valueAt(solve(s, model), at(s, s.home)),
      e = exhaustive(s, model);
    assert.deepEqual(v && [v.energy, v.loss], e, JSON.stringify(s));
    if (e) possible++;
  }
  assert.ok(
    possible >= 4 && possible < 24,
    `mix of outcomes, ${possible} possible`,
  );
});
test("full scores match the independent calculation too", () => {
  for (const s of [orbit, tide, matinee]) {
    const v = valueAt(solve(s, model), at(s, s.home));
    assert.deepEqual(v && [v.energy, v.loss], exhaustive(s, model));
  }
});
test("energy tied instructions are chosen in numerical target order", () => {
  const p = solve(orbit, model),
    d = P.decisions(orbit, model, p, at(orbit, orbit.home)),
    best = d.options.filter(
      (o) =>
        o.admissible &&
        P.compareValue(o.value, valueAt(p, at(orbit, orbit.home))) === 0,
    );
  assert.deepEqual(choiceAt(p, at(orbit, orbit.home)), best[0].target);
});
test("every outcome of the preferred policy ends at home within the guarantee", () => {
  for (const s of [orbit, tide]) {
    const p = solve(s, model),
      R = makeRules(s, model),
      limit = valueAt(p, at(s, s.home));
    let ends = 0;
    const walk = (n, e, l) => {
      if (n.tick === s.haze.length) {
        ends++;
        assert.deepEqual(n.cells, s.home);
        assert.ok(e < limit.energy || (e === limit.energy && l <= limit.loss));
        return;
      }
      const t = choiceAt(p, n);
      for (const o of R.outcomes(n, t)) {
        const r = R.play(n, t, o);
        assert.ok(!r.violation);
        walk(r.next, e + r.cost[0], l + r.cost[1]);
      }
    };
    walk({ ...at(s, s.home), previous: null }, 0, 0);
    assert.ok(ends > 4);
  }
});
test("Matinee is possible without a stall but cannot be guaranteed", () => {
  const p = solve(matinee, model);
  assert.equal(valueAt(p, at(matinee, matinee.home)), null);
  assert.ok(valueAt(p, at(matinee, matinee.home, 0, true)));
});
test("chasing the next cue fails on Matinee when A stalls", () => {
  const c = P.chaser(matinee, model, solve(matinee, model));
  assert.ok(c.completed < c.branches);
});
test("the smallest Matinee concession has 6 edits and restores the guarantee", () => {
  const c = concession(matinee);
  assert.equal(c.count, 6);
  assert.deepEqual(c.edits[0], { beat: 1, screen: 1, pixel: 0 });
  assert.ok(exhaustive(applyEdits(matinee, c.edits), model));
  assert.equal(matinee.cues[0].masks[0].join(), orbit.cues[0].masks[0].join());
});
test("no single or double edit could have helped on a small disputed score", () => {
  const s = {
    title: "Small",
    home: [0, 2],
    blocked: [],
    seal: [9],
    haze: [1, 1, 1, 1],
    cues: [{ tick: 1, masks: T.project([9, 11]).slice(0, 3) }],
  };
  const c = concession(s),
    pixels = [6, 6, 9].flatMap((n, screen) =>
      Array.from({ length: n }, (_, pixel) => ({ beat: 1, screen, pixel })),
    );
  let best = null;
  const good = (e) => exhaustive(applyEdits(s, e), model) !== null;
  for (let n = 1; n <= Math.min(c.count, 3) && !best; n++) {
    const pick = (from, e) => {
      if (best) return;
      if (e.length === n) {
        if (good(e)) best = e;
        return;
      }
      for (let i = from; i < pixels.length && !best; i++)
        pick(i + 1, [...e, pixels[i]]);
    };
    pick(0, []);
  }
  if (c.count <= 3) assert.deepEqual(c.edits, best);
  else assert.equal(best, null);
});
test("the separate verifier accepts both certificates as legal and best", () => {
  for (const s of [orbit, tide]) {
    const r = verify(s, model, P.certificate(s, model, solve(s, model)));
    assert.equal(r.valid, true);
    assert.equal(r.optimal, true);
  }
});
test("the verifier confirms the impossibility of Matinee", () =>
  assert.equal(
    verify(matinee, model, P.certificate(matinee, model, solve(matinee, model)))
      .valid,
    true,
  ));
test("an altered certificate is refused at its first false claim", () => {
  const c = P.certificate(orbit, model, solve(orbit, model)),
    bad = structuredClone(c);
  const k = Object.keys(bad.nodes).find(
    (n) => n.startsWith("1:") && bad.nodes[n].value,
  );
  bad.nodes[k].value[1] -= 1;
  const r = verify(orbit, model, bad);
  assert.equal(r.valid, false);
  assert.ok(r.rejectedClaim && r.at);
  const absent = structuredClone(c);
  delete absent.nodes[k];
  assert.match(verify(orbit, model, absent).rejectedClaim, /Absent/);
});
test("a certificate does not transfer to a score with one changed pixel", () => {
  const s = structuredClone(tide),
    m = s.cues[0].masks[0];
  m.pop();
  const r = verify(s, model, P.certificate(tide, model, solve(tide, model)));
  assert.equal(r.valid, false);
  assert.ok(r.rejectedClaim);
});
test("the fixed sequence and the policy first differ at beat 3", () =>
  assert.equal(
    Math.min(
      ...P.fixedComparison(orbit, model, solve(orbit, model)).traces.flatMap(
        (t) => (t.firstDifference ? [t.firstDifference.beat] : []),
      ),
    ),
    3,
  ));
test("offline predictions match the deployed calculation", () => {
  const e = read("data/evaluation.json"),
    m = read("data/model.json");
  for (const { p, ...x } of e.recorded)
    assert.ok(Math.abs(probability(m, x) - p) < 1e-12);
});
test("the final sessions took no part in fitting or selection", () => {
  const e = read("data/evaluation.json");
  assert.match(JSON.stringify(e).replace(/\s/g, ""), /91/);
  assert.equal(
    Object.values(e.methods).every((m) => m.finalCount === 1000),
    true,
  );
  assert.equal(
    Object.entries(e.methods).sort(
      (a, b) => a[1].selectionError - b[1].selectionError,
    )[0][0],
    e.selected,
  );
});
