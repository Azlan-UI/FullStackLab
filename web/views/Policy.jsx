import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { http, loadPolicy, say } from "../store";
import { Busy, Problem, cellsText, download, pair } from "../parts";

/** One state of the policy. Each outcome opens the state that follows it. */
function Branch({ id, state, baseline, depth = 0 }) {
  const [node, setNode] = useState(null),
    [error, setError] = useState(""),
    [open, setOpen] = useState(null);
  const key = `${state.tick}:${state.cells.join(",")}:${Number(state.fault)}`;
  useEffect(() => {
    let on = true;
    http(`/api/show/${id}/branch?state=${key}`).then(
      (n) => on && setNode(n),
      (e) => on && setError(e.message),
    );
    return () => void (on = false);
  }, [id, key]);
  if (error) return <Problem>{error}</Problem>;
  if (!node) return <Busy>Reading the branch</Busy>;
  if (!node.target)
    return (
      <p className={node.value ? "good" : "bad"}>
        {node.value
          ? "Curtain call. Every cube is home."
          : "No guaranteed continuation."}
      </p>
    );
  const expected = baseline?.[0],
    changed = expected && expected.join() !== node.target.join();
  return (
    <div className="branch">
      <p>
        <b>Beat {state.tick + 1}</b> send <code>{cellsText(node.target)}</code>{" "}
        for at most {pair(node.value)}.
        {changed && (
          <strong className="bad">
            {" "}
            The preferred continuation changes here. Without the stall it was{" "}
            {expected.join(", ")}.
          </strong>
        )}
      </p>
      <ul>
        {node.outcomes.map((o) => (
          <li key={o.stall}>
            <button
              type="button"
              aria-expanded={open === o.stall}
              onClick={() => setOpen(open === o.stall ? null : o.stall)}
            >
              {o.outcome}
            </button>{" "}
            {cellsText(o.cells)}, total {pair(o.value)}
            {o.value.energy === node.value.energy &&
              o.value.loss === node.value.loss && (
                <small> (most expensive)</small>
              )}
            {open === o.stall && (
              <Branch
                id={id}
                depth={depth + 1}
                state={{
                  tick: state.tick + 1,
                  cells: o.cells,
                  fault: state.fault || o.stall >= 0,
                }}
                baseline={
                  o.stall >= 0 && !baseline
                    ? node.continuation.slice(1)
                    : baseline?.slice(1)
                }
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PolicyView({ id, at }) {
  const dispatch = useDispatch();
  const { data: s, score } = useSelector((x) => x.show),
    { plan, analysis, status, error } = useSelector((x) => x.policy);
  const [compare, setCompare] = useState(null),
    [problem, setProblem] = useState(""),
    [models, setModels] = useState([]),
    [second, setSecond] = useState("");
  useEffect(
    () => void dispatch(loadPolicy({ id, at })),
    [id, at, s.version, dispatch],
  );
  const body = (modelId) => ({
    score: Object.fromEntries(
      ["title", "home", "blocked", "seal", "haze", "cues"].map((k) => [
        k,
        score[k],
      ]),
    ),
    modelId,
  });
  useEffect(() => {
    let on = true;
    Promise.all([
      http("/api/scores/analyse", body(s.modelId)),
      http("/api/models"),
    ]).then(
      ([c, m]) => on && (setCompare({ first: c }), setModels(m)),
      (e) => on && setProblem(e.message),
    );
    return () => void (on = false);
  }, [s.scoreId, s.modelId]);
  const contrast = async (modelId) => {
    setSecond(modelId);
    if (!modelId) return setCompare((c) => ({ first: c.first }));
    try {
      const r = await http("/api/scores/analyse", body(modelId));
      setCompare((c) => ({ ...c, second: r }));
    } catch (e) {
      setProblem(e.message);
    }
  };
  const current = plan?.show === id && plan.version === s.version;
  if (status === "failed")
    return (
      <Problem retry={() => dispatch(loadPolicy({ id, at }))}>{error}</Problem>
    );
  if (!current) return <Busy>Calculating every outcome</Busy>;
  const a = compare?.first,
    b = compare?.second;
  const route = (r) =>
    r?.routes.uninterrupted?.beats.map((x) => x.target.join(",")).join(" | ");
  return (
    <>
      <div className="title">
        <h1>Policy</h1>
        <p className="badge">
          {score.title}, v{s.version}, {plan.model.version}
        </p>
      </div>
      <dl className="facts">
        <div>
          <dt>Guaranteed pair</dt>
          <dd>{pair(plan.guaranteed)}</dd>
        </div>
        <div>
          <dt>Uninterrupted</dt>
          <dd>{pair(plan.uninterrupted?.total)}</dd>
        </div>
        <div>
          <dt>States explored</dt>
          <dd>{plan.measure.states.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Calculation</dt>
          <dd>{plan.measure.solveMs} ms</dd>
        </div>
        <div>
          <dt>Peak memory</dt>
          <dd>{plan.measure.peakMemoryMb} MB</dd>
        </div>
      </dl>
      <div className="row">
        <button
          type="button"
          onClick={() =>
            http(`/api/show/${id}/certificate`).then(
              (c) => download(`${id}-certificate.json`, c),
              (e) => dispatch(say({ status: "refused", message: e.message })),
            )
          }
        >
          Export certificate
        </button>
      </div>
      <section>
        <h2>Preferred policy, outcome by outcome</h2>
        {s.tick < score.haze.length ? (
          <Branch
            key={s.version + s.cells.join()}
            id={id}
            state={{ tick: s.tick, cells: s.cells, fault: s.fault }}
          />
        ) : (
          <p>The performance is over.</p>
        )}
      </section>
      <section>
        <h2>Every possible instruction at beat {s.tick + 1}</h2>
        {analysis.options.length === 0 ? (
          <p>No instruction remains after the closing beat.</p>
        ) : (
          <>
            <p>
              {analysis.possible} instructions are possible.{" "}
              {analysis.admissible}{" "}
              {analysis.admissible === 1 ? "keeps" : "keep"} the guarantee.
            </p>
            <div
              className="scroll tall"
              tabIndex={0}
              role="region"
              aria-label="Instructions"
            >
              <table>
                <thead>
                  <tr>
                    <th>Target</th>
                    <th>Guaranteed pair</th>
                    <th>Why it is refused</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.options.map((o) => {
                    const bad = o.outcomes.find((x) => !x.value);
                    return (
                      <tr key={o.target.join()}>
                        <td>{o.target.join(", ")}</td>
                        <td>{o.admissible ? pair(o.value) : "none"}</td>
                        <td>
                          {bad
                            ? `${bad.outcome}: ${bad.reason}`
                            : o.target.join() === analysis.preferred?.join()
                              ? "Preferred"
                              : "Admissible"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <section>
        <h2>Compared with other directors</h2>
        {problem && <Problem>{problem}</Problem>}
        {!a && !problem && <Busy>Comparing</Busy>}
        {a && (
          <>
            <h3>A fixed sequence</h3>
            <p>
              {a.fixed
                ? a.fixed.explanation
                : "There is no guaranteed sequence to compare."}
            </p>
            {a.fixed && (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Stall</th>
                      <th>Fixed sequence</th>
                      <th>Adaptive policy</th>
                      <th>First different target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.fixed.traces.map((t) => (
                      <tr key={t.stallBeat + t.cube}>
                        <td>
                          {t.cube} at beat {t.stallBeat}
                        </td>
                        <td>
                          {t.fixed.completed
                            ? pair(t.fixed)
                            : `Fails at beat ${t.fixed.failedAt}: ${t.fixed.reason}`}
                        </td>
                        <td>{pair(t.adaptive)}</td>
                        <td>
                          {t.firstDifference
                            ? `beat ${t.firstDifference.beat}: ${t.firstDifference.fixed.join(", ")} becomes ${t.firstDifference.adaptive.join(", ")}`
                            : "none"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3>A director who chases the next cue</h3>
            <p>
              Always minimising distance to the next cue completes{" "}
              {a.chaser.completed} of {a.chaser.branches} branches.{" "}
              {a.chaser.firstFailure
                ? `First failure: ${a.chaser.firstFailure.stall ?? "no stall"}, beat ${a.chaser.firstFailure.failedAt}. ${a.chaser.firstFailure.reason}.`
                : `Without a stall it pays ${pair(a.chaser.uninterrupted)}, against ${pair(a.routes.uninterrupted?.total)} for the preferred policy.`}
            </p>
            <h3>Another lighting model on the same score</h3>
            <label className="inline">
              Second model
              <select value={second} onChange={(e) => contrast(e.target.value)}>
                <option value="">Choose a model</option>
                {models
                  .filter((m) => m.id !== s.modelId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.version}
                    </option>
                  ))}
              </select>
            </label>
            {b && (
              <ul>
                <li>
                  {a.model.version}: {pair(a.guaranteed)}. {b.model.version}:{" "}
                  {pair(b.guaranteed)}.
                </li>
                <li>
                  Do not depend on the model: placements, feasibility, which
                  instructions keep the guarantee, and the energy{" "}
                  {a.guaranteed?.energy === b.guaranteed?.energy
                    ? `(${a.guaranteed?.energy ?? "none"} in both)`
                    : ""}
                  .
                </li>
                <li>
                  Depend on the model: the loss, and choices between
                  instructions of equal energy. Here the uninterrupted route{" "}
                  {route(a) === route(b) ? "is the same" : "differs"}.
                </li>
              </ul>
            )}
          </>
        )}
      </section>
    </>
  );
}
