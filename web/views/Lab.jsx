import { useSelector } from "react-redux";
import React, { useEffect, useState } from "react";
import { http } from "../store";
import { Busy, Problem } from "../parts";
const f = (v, d = 4) => (v === null ? "none" : v.toFixed(d));
export function Lab() {
  const [r, setR] = useState(null),
    [models, setModels] = useState([]),
    [error, setError] = useState(""),
    [method, setMethod] = useState("logit"),
    [input, setInput] = useState({
      contrast: 60,
      focus: 80,
      haze: 5,
      modelId: "",
    }),
    [answer, setAnswer] = useState(null),
    [agree, setAgree] = useState(null),
    [added, setAdded] = useState("");
  const role = useSelector((s) => s.session.role);
  const importModel = async (file) => {
    setError("");
    setAdded("");
    try {
      const saved = await http("/api/models", {
        model: JSON.parse(await file.text()),
      });
      setModels(await http("/api/models"));
      setInput((i) => ({ ...i, modelId: saved.id }));
      setAdded(
        `Model ${saved.version ?? ""} is ready as ${saved.id}. Choose it here, on the Policy page, or for a new show.`,
      );
    } catch (x) {
      setError(x.message);
    }
  };
  const load = () => {
    setError("");
    Promise.all([http("/api/evaluation"), http("/api/models")]).then(
      ([e, m]) => (setR(e), setModels(m), setMethod(e.selected)),
      (e) => setError(e.message),
    );
  };
  useEffect(load, []);
  const ask = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const { modelId, ...light } = input;
      setAnswer(
        await http("/api/visibility", {
          ...light,
          ...(modelId ? { modelId } : {}),
        }),
      );
    } catch (x) {
      setError(x.message);
    }
  };
  const check = async () => {
    setAgree("checking");
    try {
      const gaps = await Promise.all(
        r.recorded.map(async ({ p, ...x }) =>
          Math.abs((await http("/api/visibility", x)).p - p),
        ),
      );
      setAgree(Math.max(...gaps));
    } catch (x) {
      setAgree(null);
      setError(x.message);
    }
  };
  if (!r)
    return error ? (
      <Problem retry={load}>{error}</Problem>
    ) : (
      <Busy>Reading the lighting records</Busy>
    );
  const m = r.methods[method];
  return (
    <>
      <div className="title">
        <h1>Lighting laboratory</h1>
        <p className="badge">
          Operational: {r.operational.version} ({r.operational.id})
        </p>
      </div>
      <p>
        {r.dataset.rows.toLocaleString()} observations in {r.dataset.sessions}{" "}
        sessions. Fit on sessions 1 to 75, selected on 76 to 90, refitted on 1
        to 90, evaluated once on 91 to 140.
      </p>
      <section>
        <h2>Three methods</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Selection error</th>
                <th>Selection rows</th>
                <th>Final error</th>
                <th>Final rows</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(r.methods).map(([k, v]) => (
                <tr key={k} className={k === r.selected ? "current" : ""}>
                  <td>
                    {
                      {
                        constant: "Training positive fraction",
                        logit: "Logistic regression",
                        grid: "Smoothed 4×4×3 grid",
                      }[k]
                    }
                    {k === r.selected && " (selected)"}
                  </td>
                  <td>{f(v.selectionError)}</td>
                  <td>{v.selectionCount}</td>
                  <td>{f(v.finalError)}</td>
                  <td>{v.finalCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="quiet">
          Error is the mean squared difference between probability and label.
          Lower is better.
        </p>
      </section>
      <section>
        <h2>Calibration by probability band</h2>
        <label className="inline">
          Method
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.keys(r.methods).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Band</th>
                <th>Rows</th>
                <th>Predicted</th>
                <th>Observed</th>
                <th>Chart</th>
              </tr>
            </thead>
            <tbody>
              {m.bands.map((b) => (
                <tr key={b.from}>
                  <td>
                    {b.from.toFixed(1)} to {b.to.toFixed(1)}
                  </td>
                  <td>{b.empty ? "empty" : b.count}</td>
                  <td>{f(b.predicted, 3)}</td>
                  <td>{f(b.observed, 3)}</td>
                  <td>
                    {!b.empty && (
                      <span
                        className="bar"
                        role="img"
                        aria-label={`Predicted ${f(b.predicted, 2)}, observed ${f(b.observed, 2)}`}
                      >
                        <i style={{ width: b.predicted * 100 + "%" }} />
                        <b style={{ width: b.observed * 100 + "%" }} />
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="quiet">Upper bar predicted, lower bar observed.</p>
      </section>
      <section>
        <h2>Where it performs poorly: session {r.worstSession.session}</h2>
        <p>
          Error {f(r.worstSession.error)} over {r.worstSession.count} rows. It
          predicted {f(r.worstSession.predicted, 2)} on average and the audience
          recognised {f(r.worstSession.observed, 2)}. The miss is mostly in one
          direction, which suggests a condition of that evening that contrast,
          focus and haze do not record.
        </p>
      </section>
      <section>
        <h2>Ask the deployed model</h2>
        {role === "director" && (
          <div className="row">
            <label className="file">
              Import a fixed model
              <input
                type="file"
                accept="application/json"
                onChange={(e) =>
                  e.target.files[0] && importModel(e.target.files[0])
                }
              />
            </label>
            {added && <p role="status">{added}</p>}
          </div>
        )}
        <form className="row" onSubmit={ask}>
          {[
            ["contrast", 100],
            ["focus", 100],
            ["haze", 25],
          ].map(([k, max]) => (
            <label key={k} className="inline">
              {k[0].toUpperCase() + k.slice(1)}
              <input
                type="number"
                min={0}
                max={max}
                required
                value={input[k]}
                onChange={(e) =>
                  setInput({ ...input, [k]: Number(e.target.value) })
                }
              />
            </label>
          ))}
          <label className="inline">
            Model
            <select
              value={input.modelId}
              onChange={(e) => setInput({ ...input, modelId: e.target.value })}
            >
              <option value="">Operational</option>
              {models.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.version}
                </option>
              ))}
            </select>
          </label>
          <button className="primary">Predict</button>
        </form>
        {answer && (
          <p role="status">
            {answer.model.version}: probability {answer.p.toFixed(4)}, loss{" "}
            {answer.loss} for the beat.
          </p>
        )}
        <div className="row">
          <button type="button" disabled={agree === "checking"} onClick={check}>
            Compare with {r.recorded.length} offline predictions
          </button>
          {typeof agree === "number" && (
            <p role="status" className={agree < 1e-12 ? "good" : "bad"}>
              Largest difference {agree === 0 ? "0" : agree.toExponential(1)}
            </p>
          )}
        </div>
        {error && <Problem>{error}</Problem>}
      </section>
    </>
  );
}
