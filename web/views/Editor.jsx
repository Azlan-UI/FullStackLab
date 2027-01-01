import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { http, say } from "../store";
import { Busy, Problem, SCREENS, download, pair } from "../parts";

const strip = (s) =>
  Object.fromEntries(
    ["title", "home", "blocked", "seal", "haze", "cues"].map((k) => [k, s[k]]),
  );
const numbers = (t) =>
  t.trim()
    ? t
        .trim()
        .split(/[\s,]+/)
        .map(Number)
    : [];
const EDGE = ["East", "West", "Roof"];

/** Three small masks. Clicking toggles one pixel. */
function Masks({ cue, edits = [], onToggle }) {
  return (
    <div className="screens three">
      {cue.masks.map((m, k) => (
        <figure className="screen" key={k}>
          <figcaption>{EDGE[k]}</figcaption>
          <div className="pixels" style={{ "--columns": 3 }}>
            {Array.from({ length: SCREENS[k].count }, (_, p) => {
              const on = m.includes(p),
                changed = edits.some(
                  (e) => e.beat === cue.tick && e.screen === k && e.pixel === p,
                );
              return (
                <button
                  key={p}
                  type="button"
                  disabled={!onToggle}
                  aria-pressed={on}
                  className={`pixel ${on ? "dark" : ""} ${changed ? "edited" : ""}`}
                  aria-label={`Beat ${cue.tick} ${EDGE[k]} pixel ${p}, ${on ? "dark" : "light"}${changed ? ", changed" : ""}`}
                  onClick={() => onToggle?.(k, p)}
                >
                  <span>{changed ? (on ? "+" : "−") : ""}</span>
                  <i>{p}</i>
                </button>
              );
            })}
          </div>
        </figure>
      ))}
    </div>
  );
}
const Field = ({ label, value, onChange }) => {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => {
    if (numbers(text).join() !== value.join()) setText(value.join(", "));
  }, [value.join()]);
  return (
    <label>
      {label}
      <input
        value={text}
        onChange={(e) => (
          setText(e.target.value),
          onChange(numbers(e.target.value))
        )}
      />
    </label>
  );
};

export function Editor({ id }) {
  const dispatch = useDispatch(),
    navigate = useNavigate();
  const { score, data: show } = useSelector((x) => x.show),
    role = useSelector((x) => x.session.role);
  const [draft, setDraft] = useState(() => strip(score)),
    [result, setResult] = useState(null),
    [proposal, setProposal] = useState(null),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [name, setName] = useState(""),
    [library, setLibrary] = useState([]),
    [models, setModels] = useState([]),
    [modelId, setModelId] = useState("");
  useEffect(() => {
    setDraft(strip(score));
    setResult(null);
    setProposal(null);
    http("/api/scores").then(setLibrary, (e) => setError(e.message));
    http("/api/models").then(setModels, (e) => setError(e.message));
  }, [score.id]);
  const edit = (next) => {
    setDraft((d) => ({ ...d, ...next }));
    setResult(null);
    setProposal(null);
  };
  const changeCue = (i, next) =>
    edit({ cues: draft.cues.map((c, k) => (k === i ? { ...c, ...next } : c)) });
  const run = async (label, fn) => {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };
  const analyse = () =>
    run("analyse", async () => {
      const began = draft;
      const r = await http("/api/scores/analyse", {
        score: began,
        ...(modelId ? { modelId } : {}),
      });
      setResult(r);
    });
  const propose = () =>
    run("propose", async () =>
      setProposal(await http("/api/scores/concession", { score: draft })),
    );
  const create = (body, label) =>
    run("create", async () => {
      const scoreId = body
        ? (await http("/api/scores", { score: body, parentId: score.id })).id
        : score.id;
      await http("/api/shows", {
        id: name,
        scoreId,
        ...(modelId ? { modelId } : {}),
      });
      dispatch(
        say({
          status: "accepted",
          message: `${label} ${name} created with score ${scoreId}`,
        }),
      );
      navigate(`/show/${name}/stage`);
    });
  const accept = () =>
    run("create", async () => {
      const r = await http("/api/concessions/accept", {
        parentShow: id,
        newShow: name,
      });
      dispatch(
        say({
          status: "accepted",
          message: `Revision created with ${r.edits.length} edits, linked to ${id}`,
        }),
      );
      navigate(`/show/${name}/stage`);
    });
  const untouched = JSON.stringify(draft) === JSON.stringify(strip(score));
  const matinee = () => {
    const c = structuredClone(draft.cues);
    c[0].tick = 1;
    edit({ cues: c });
  };
  const nameField = (
    <label>
      New show name
      <input
        pattern="[a-z0-9\-]{1,40}"
        placeholder={id.slice(0, 32) + "-revised"}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
    </label>
  );
  const modelField = (
    <label>
      Lighting model
      <select value={modelId} onChange={(e) => setModelId(e.target.value)}>
        <option value="">Operational</option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.version}
          </option>
        ))}
      </select>
    </label>
  );
  const named = /^[a-z0-9-]{1,40}$/.test(name) && name !== id;
  return (
    <>
      <div className="title">
        <h1>Score editor</h1>
        <p className="badge">
          {untouched ? `Original ${score.id}` : "Private copy, not saved"}
        </p>
      </div>
      <p>
        The score of {id} never changes. Edits here stay in a private copy until
        you save them as a revision for a new show.
        {show.parentShow && ` This show was revised from ${show.parentShow}.`}
      </p>
      <div className="row">
        <label className="inline">
          Start from
          <select
            value=""
            onChange={(e) =>
              edit(strip(library.find((s) => s.id === e.target.value).body))
            }
          >
            <option value="">Choose a saved score</option>
            {library.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.id.slice(0, 6)}){s.parentId ? " revision" : ""}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={untouched}
          onClick={() => edit(strip(score))}
        >
          Reset
        </button>
        <button
          type="button"
          disabled={draft.cues[0]?.tick !== 2}
          onClick={matinee}
        >
          Matinee: move first cue to beat 1
        </button>
        <button type="button" onClick={() => download("score.json", draft)}>
          Export score
        </button>
        <label className="file">
          Import score
          <input
            type="file"
            accept="application/json"
            onChange={(e) =>
              run("import", async () => {
                const body = JSON.parse(await e.target.files[0].text());
                const r = await http("/api/scores/validate", { score: body });
                if (!r.valid) throw new Error(r.errors.join(". "));
                edit(body);
              })
            }
          />
        </label>
      </div>
      <section className="form">
        <label>
          Title
          <input
            value={draft.title}
            maxLength={120}
            onChange={(e) => edit({ title: e.target.value })}
          />
        </label>
        <Field
          label="Home cells, A first"
          value={draft.home}
          onChange={(home) => edit({ home })}
        />
        <Field
          label="Blocked cells"
          value={draft.blocked}
          onChange={(blocked) => edit({ blocked })}
        />
        <Field
          label="Seal pixels"
          value={draft.seal}
          onChange={(seal) => edit({ seal })}
        />
        <Field
          label="Haze for each beat"
          value={draft.haze}
          onChange={(haze) => edit({ haze })}
        />
      </section>
      {draft.cues.map((c, i) => (
        <section key={i}>
          <div className="row">
            <label className="inline">
              Cue at beat
              <input
                type="number"
                min={1}
                max={draft.haze.length}
                value={c.tick}
                onChange={(e) => changeCue(i, { tick: Number(e.target.value) })}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                edit({ cues: draft.cues.filter((_, k) => k !== i) })
              }
            >
              Remove cue
            </button>
            {result?.placements[i] && (
              <p>
                {result.placements[i].occupiedSets} occupied sets,{" "}
                {result.placements[i].labelledAssignments} labelled assignments
                {result.placements[i].sets.length > 0 &&
                  `: cells ${result.placements[i].sets
                    .slice(0, 4)
                    .map((s) => s.join(" "))
                    .join("; ")}`}
              </p>
            )}
          </div>
          <Masks
            cue={c}
            onToggle={(k, p) =>
              changeCue(i, {
                masks: c.masks.map((m, n) =>
                  n !== k
                    ? m
                    : m.includes(p)
                      ? m.filter((x) => x !== p)
                      : [...m, p].sort((a, b) => a - b),
                ),
              })
            }
          />
        </section>
      ))}
      <div className="row">
        <button
          type="button"
          disabled={
            draft.cues.length >= draft.haze.length ||
            draft.cues.at(-1)?.tick === draft.haze.length
          }
          onClick={() =>
            edit({
              cues: [
                ...draft.cues,
                {
                  tick: (draft.cues.at(-1)?.tick ?? 0) + 1,
                  masks: [[], [], []],
                },
              ],
            })
          }
        >
          Add a cue
        </button>
        <button className="primary" disabled={!!busy} onClick={analyse}>
          {busy === "analyse" ? "Analysing…" : "Check feasibility"}
        </button>
        <button type="button" disabled={!!busy} onClick={propose}>
          {busy === "propose" ? "Searching…" : "Find smallest concession"}
        </button>
      </div>
      {error && <Problem>{error}</Problem>}
      {busy && <Busy>Working</Busy>}
      {result && (
        <section>
          <h2>
            {result.guaranteed
              ? "This score can be guaranteed"
              : result.uninterrupted
                ? "Possible, but a single stall can ruin it"
                : "No performance honours this score"}
          </h2>
          <dl className="facts">
            <div>
              <dt>Uninterrupted</dt>
              <dd>
                {result.uninterrupted
                  ? pair(result.uninterrupted)
                  : "impossible"}
              </dd>
            </div>
            <div>
              <dt>Guaranteed</dt>
              <dd>
                {result.guaranteed ? pair(result.guaranteed) : "impossible"}
              </dd>
            </div>
            <div>
              <dt>First target</dt>
              <dd>{result.decisions.preferred?.join(", ") ?? "none"}</dd>
            </div>
            <div>
              <dt>States explored</dt>
              <dd>
                {result.measure.states.toLocaleString()} in{" "}
                {result.measure.solveMs} ms
              </dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() =>
              run("certificate", async () => {
                const c = await http("/api/scores/certificate", {
                  score: draft,
                });
                download("certificate.json", c.certificate);
              })
            }
          >
            Export{" "}
            {result.guaranteed ? "certificate" : "proof of impossibility"}
          </button>
          {!result.guaranteed && (
            <>
              <h3>Why: every opening instruction fails</h3>
              <div
                className="scroll tall"
                tabIndex={0}
                role="region"
                aria-label="Refuted instructions"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Target</th>
                      <th>Outcome</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.decisions.options.map((o) => {
                      const bad = o.outcomes.find((x) => !x.value);
                      return (
                        <tr key={o.target.join()}>
                          <td>{o.target.join(", ")}</td>
                          <td>{bad.outcome}</td>
                          <td>{bad.reason}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {role === "director" && (
            <div className="row">
              {nameField}
              {modelField}
              <button
                className={result.guaranteed ? "primary" : ""}
                disabled={!named || !!busy}
                onClick={() =>
                  create(
                    untouched ? null : draft,
                    result.guaranteed ? "Show" : "Challenge",
                  )
                }
              >
                {result.guaranteed
                  ? untouched
                    ? "Create show with this score"
                    : "Save revision and create show"
                  : "Save challenge as a Dark show"}
              </button>
            </div>
          )}
        </section>
      )}
      {proposal && (
        <section>
          <h2>Smallest concession</h2>
          {!proposal.found ? (
            <p>
              {proposal.exhausted
                ? "No set of pixel edits can guarantee this score."
                : `The search stopped at its time limit. Any solution needs at least ${proposal.atLeast} edits.`}
            </p>
          ) : proposal.count === 0 ? (
            <p className="good">
              No edit is needed. This score is already guaranteed.
            </p>
          ) : (
            <>
              <p>
                {proposal.count} pixel edits, found after testing{" "}
                {proposal.tested} candidate scripts in {Math.round(proposal.ms)}{" "}
                ms. Every smaller number was ruled out.
              </p>
              <ol>
                {proposal.edits.map((e) => {
                  const on = proposal.score.cues
                    .find((c) => c.tick === e.beat)
                    .masks[e.screen].includes(e.pixel);
                  return (
                    <li key={[e.beat, e.screen, e.pixel].join()}>
                      Beat {e.beat}, {EDGE[e.screen]} audience: pixel {e.pixel}{" "}
                      becomes {on ? "dark" : "light"} ({e.beat}, {e.screen},{" "}
                      {e.pixel})
                    </li>
                  );
                })}
              </ol>
              {proposal.original.cues
                .filter((c) => proposal.edits.some((e) => e.beat === c.tick))
                .map((c) => (
                  <div className="two" key={c.tick}>
                    <div>
                      <h3>Submitted, beat {c.tick}</h3>
                      <Masks cue={c} />
                    </div>
                    <div>
                      <h3>Proposed, beat {c.tick}</h3>
                      <Masks
                        cue={proposal.score.cues.find((x) => x.tick === c.tick)}
                        edits={proposal.edits}
                      />
                    </div>
                  </div>
                ))}
              {role === "director" ? (
                <div className="row">
                  {nameField}
                  <button
                    className="primary"
                    disabled={!named || !!busy}
                    onClick={() =>
                      untouched
                        ? accept()
                        : create(proposal.score, "Accepted proposal")
                    }
                  >
                    Accept and create linked show
                  </button>
                </div>
              ) : (
                <p className="quiet">
                  Only the director can accept a proposal.
                </p>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
