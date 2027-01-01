import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { http, say } from "../store";
import { Busy, Problem, cellsText, download, letter, pair } from "../parts";

export function Journal({ id, at, pin }) {
  const { data: s, events, score } = useSelector((x) => x.show),
    dispatch = useDispatch();
  const [report, setReport] = useState(null),
    [error, setError] = useState("");
  const load = () => {
    setError("");
    http(`/api/show/${id}/report`).then(setReport, (e) => setError(e.message));
  };
  useEffect(load, [id, s.latest]);
  const save = (path, name) =>
    http(path).then(
      (d) => download(name, d),
      (e) => dispatch(say({ status: "refused", message: e.message })),
    );
  // The same targets with no stall, to show where the recorded show parted from them.
  const clean = report?.beats.some((b) => b.outcome !== "Full execution");
  const firstApart = report?.beats.find(
    (b) => b.realised.join() !== b.target.join(),
  );
  const firstBack =
    firstApart &&
    report.beats.find(
      (b) => b.beat > firstApart.beat && b.realised.join() === b.target.join(),
    );
  return (
    <>
      <div className="title">
        <h1>Journal</h1>
        <p className="badge">
          {id}, {s.latest} decisions
        </p>
      </div>
      <div className="row noprint">
        <button
          type="button"
          onClick={() => save(`/api/show/${id}/journal`, `${id}.json`)}
        >
          Export journal
        </button>
        <button
          type="button"
          onClick={() => save(`/api/show/${id}/report`, `${id}-report.json`)}
        >
          Export report data
        </button>
        <button type="button" onClick={() => window.print()}>
          Print critic’s report
        </button>
      </div>
      {error && <Problem retry={load}>{error}</Problem>}
      {!report && !error && <Busy>Verifying the journal</Busy>}
      {report && (
        <section className="report">
          <h2>Critic’s report</h2>
          <p className={report.divergence ? "bad" : "good"}>
            <strong>
              {report.divergence
                ? `The journal diverges at version ${report.divergence.version}: ${report.divergence.reason}`
                : `Journal verified: all ${report.version} decisions were recalculated and agree.`}
            </strong>
          </p>
          <dl className="facts">
            <div>
              <dt>Production</dt>
              <dd>{score.title}</dd>
            </div>
            <div>
              <dt>Score</dt>
              <dd>{report.scoreId}</dd>
            </div>
            <div>
              <dt>Model</dt>
              <dd>
                {report.model.version} ({report.model.id})
              </dd>
            </div>
            <div>
              <dt>Phase</dt>
              <dd>{s.phase}</dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{pair(report.total)}</dd>
            </div>
            <div>
              <dt>Guaranteed limit</dt>
              <dd>{pair(report.guaranteed)}</dd>
            </div>
            <div>
              <dt>Stall</dt>
              <dd>{report.stalledCube ?? "none"}</dd>
            </div>
            <div>
              <dt>Policy</dt>
              <dd>{report.classification}</dd>
            </div>
          </dl>
          {report.withinGuarantee === false && (
            <p>
              The total exceeds the guaranteed limit because the director left
              the preferred policy. The performance is still valid.
            </p>
          )}
          {report.firstAlternative && (
            <p>
              First alternative at beat {report.firstAlternative.beat}: queued{" "}
              {report.firstAlternative.queued.join(", ")} instead of{" "}
              {report.firstAlternative.preferred?.join(", ")}.
            </p>
          )}
          {clean && (
            <p>
              Compared with uninterrupted execution of the same targets, the
              poses first differ at beat {firstApart.beat} and are identical
              again at {firstBack ? `beat ${firstBack.beat}` : "no later beat"}.
              The continuations are still not the same there: this show has used
              its stall, so fewer outcomes remain possible.
            </p>
          )}
          <p>
            Opening score: home {cellsText(score.home)}; blocked{" "}
            {score.blocked.join(", ") || "none"}; seal {score.seal.join(", ")};
            haze {score.haze.join(", ")}.
          </p>
          {report.beats.length === 0 ? (
            <p>No beat has been recorded yet.</p>
          ) : (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Beat</th>
                    <th>Target</th>
                    <th>Outcome</th>
                    <th>Realised</th>
                    <th>Visible wall</th>
                    <th>Cue</th>
                    <th>Beat cost</th>
                    <th>Running total</th>
                    <th>Preferred</th>
                  </tr>
                </thead>
                <tbody>
                  {report.beats.map((b) => (
                    <tr key={b.beat}>
                      <td>{b.beat}</td>
                      <td>{b.target.join(", ")}</td>
                      <td>{b.outcome}</td>
                      <td>{b.realised.join(", ")}</td>
                      <td>{b.wall.join(" ")}</td>
                      <td>{b.cue}</td>
                      <td>
                        {b.cost.energy}, {b.cost.loss}
                      </td>
                      <td>
                        {b.energy}, {b.loss}
                      </td>
                      <td>
                        {b.followsPolicy ? "yes" : b.preferred?.join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <section>
        <h2>Decisions</h2>
        {events.length === 0 ? (
          <p>
            No decision has been accepted. The director can open this show from
            the stage.
          </p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Desk</th>
                  <th>Decision</th>
                  <th>Pose after</th>
                  <th>Time</th>
                  <th>Request</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr
                    key={e.version}
                    className={at === e.version ? "current" : ""}
                  >
                    <td>
                      <button type="button" onClick={() => pin(e.version)}>
                        v{e.version}
                      </button>
                    </td>
                    <td>{e.actor}</td>
                    <td>
                      {e.command.action}
                      {e.command.target && ` ${e.command.target.join(", ")}`}
                      {e.command.stall !== undefined &&
                        (e.command.stall < 0
                          ? " full execution"
                          : ` ${letter(e.command.stall)} stalled`)}
                    </td>
                    <td>{cellsText(e.snapshot.cells)}</td>
                    <td>{new Date(e.at).toLocaleTimeString()}</td>
                    <td>
                      <code title={e.requestId}>
                        {e.requestId?.slice(0, 8)}
                      </code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
