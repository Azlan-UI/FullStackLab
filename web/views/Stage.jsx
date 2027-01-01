import React, { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import {
  clear,
  command,
  loadPolicy,
  loadShow,
  pickCube,
  pickPixel,
  preview,
  setStall,
  setTarget,
} from "../store";
import { Theatre } from "../theatre";
import {
  Busy,
  Levels,
  Problem,
  SCREENS,
  Screens,
  WallTable,
  cellsText,
  letter,
  pair,
  pixelsOf,
  project,
} from "../parts";

function Timeline({ at, pin }) {
  const { data, score, events } = useSelector((s) => s.show);
  const [playing, setPlaying] = useState(false);
  const latest = data.latest,
    version = data.version;
  const go = (v) => pin(v);
  useEffect(() => {
    if (!playing) return;
    if (version >= latest) return setPlaying(false);
    const t = setTimeout(() => go(version + 1), 900);
    return () => clearTimeout(t);
  }, [playing, version, latest]);
  const beats = Array.from({ length: score.haze.length + 1 }, (_, t) => ({
    t,
    cue: score.cues.some((c) => c.tick === t),
    event:
      t === 0
        ? { version: 0 }
        : events.find(
            (e) => e.command.action === "record" && e.snapshot.tick === t,
          ),
  }));
  return (
    <section aria-label="Beat timeline">
      <ol className="beats">
        {beats.map(({ t, cue, event }) => (
          <li key={t}>
            <button
              type="button"
              disabled={!event}
              aria-current={data.tick === t ? "step" : undefined}
              onClick={() => go(event.version)}
            >
              <b>{t}</b>
              <small>
                {t === 0
                  ? "opening"
                  : cue
                    ? "cue"
                    : t === score.haze.length
                      ? "close"
                      : "free"}
              </small>
              {event?.command?.stall >= 0 && (
                <small className="bad">
                  {letter(event.command.stall)} stalled
                </small>
              )}
            </button>
          </li>
        ))}
      </ol>
      <div className="row">
        <button
          type="button"
          disabled={version === 0}
          onClick={() => go(version - 1)}
        >
          Step back
        </button>
        <button
          type="button"
          disabled={version >= latest}
          onClick={() => go(version + 1)}
        >
          Step forward
        </button>
        <button
          type="button"
          disabled={latest === 0}
          onClick={() =>
            playing
              ? setPlaying(false)
              : (version >= latest && go(0), setPlaying(true))
          }
        >
          {playing ? "Pause" : "Replay"}
        </button>
        <label className="inline">
          Version
          <select
            value={at ?? "live"}
            onChange={(e) =>
              go(e.target.value === "live" ? null : Number(e.target.value))
            }
          >
            <option value="live">Live (v{latest})</option>
            {Array.from({ length: latest + 1 }, (_, v) => (
              <option key={v} value={v}>
                v{v}{" "}
                {v
                  ? events.find((e) => e.version === v)?.command.action
                  : "opening"}
              </option>
            ))}
          </select>
        </label>
        {at !== null && (
          <button type="button" className="primary" onClick={() => go(null)}>
            Return to live
          </button>
        )}
      </div>
    </section>
  );
}

function Desk({ id }) {
  const dispatch = useDispatch();
  const { role } = useSelector((s) => s.session),
    { data: s, score } = useSelector((x) => x.show),
    draft = useSelector((x) => x.draft),
    { plan, status } = useSelector((x) => x.policy),
    busy = useSelector((x) => x.feedback.status === "pending");
  const send = async (action, extra) => {
    await dispatch(command({ id, action, extra, version: s.version }));
    dispatch(clear());
    dispatch(loadShow({ id, at: null }));
  };
  const closing = s.tick === score.haze.length;
  const target = draft.target ?? s.cells;
  const waiting =
    {
      Dark: "the director to open the show",
      Pending: "the operator to record the outcome",
      Review: "the critic to publish",
    }[s.phase] ??
    (closing
      ? "the director to submit the performance"
      : "the director to queue a target");
  if (s.phase === "Published")
    return (
      <p>
        This show is published and can no longer change.{" "}
        <Link to={`/show/${id}/journal`}>Read the critic’s report</Link>
      </p>
    );
  return (
    <div className="desk">
      {role === "director" && s.phase === "Dark" && (
        <button
          className="primary"
          disabled={busy}
          onClick={() => send("open")}
        >
          Open the show
        </button>
      )}
      {s.phase === "Live" && !closing && (
        <>
          <p>
            Select a cube, then a cell to plan its move. Target:{" "}
            <code>{cellsText(target)}</code>
          </p>
          <div className="row">
            <button
              type="button"
              disabled={!plan?.target}
              onClick={() => dispatch(setTarget(plan.target))}
            >
              {status === "loading" && !plan
                ? "Calculating…"
                : "Use preferred move"}
            </button>
            <button
              type="button"
              disabled={!draft.target}
              onClick={() => dispatch(setTarget(null))}
            >
              Clear plan
            </button>
            {role === "director" && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => send("queue", { target })}
              >
                Queue target
              </button>
            )}
          </div>
        </>
      )}
      {s.phase === "Pending" && (
        <>
          <p>
            Pending target: <code>{cellsText(s.pending)}</code>. Moving:{" "}
            {s.pending
              .flatMap((c, i) =>
                c !== s.cells[i]
                  ? [`${letter(i)} from ${s.cells[i]} to ${c}`]
                  : [],
              )
              .join(", ") || "nobody, a wait"}
            .
          </p>
          {role === "operator" && (
            <div className="row">
              <button
                className="primary"
                disabled={busy}
                onClick={() => send("record", { stall: -1 })}
              >
                Full execution
              </button>
              {!s.fault &&
                s.pending.map(
                  (c, i) =>
                    c !== s.cells[i] && (
                      <button
                        key={i}
                        disabled={busy}
                        onClick={() => send("record", { stall: i })}
                      >
                        {letter(i)} stalled
                      </button>
                    ),
                )}
            </div>
          )}
        </>
      )}
      {role === "director" && s.phase === "Live" && closing && (
        <button
          className="primary"
          disabled={busy}
          onClick={() => send("submit")}
        >
          Submit for review
        </button>
      )}
      {role === "critic" && s.phase === "Review" && (
        <button
          className="primary"
          disabled={busy}
          onClick={() => send("publish")}
        >
          Verify and publish
        </button>
      )}
      <p className="quiet">Waiting for {waiting}.</p>
    </div>
  );
}

function PreviewPanel({ id, at }) {
  const dispatch = useDispatch(),
    draft = useSelector((x) => x.draft),
    { data: s, score } = useSelector((x) => x.show);
  const target = draft.target ?? (s.pending.length ? s.pending : s.cells);
  const moving = target.flatMap((c, i) => (c !== s.cells[i] ? [i] : []));
  if (s.tick >= score.haze.length) return null;
  const p = draft.preview,
    f = p?.frame;
  return (
    <section className="private" aria-label="Private preview">
      <h2>Private preview</h2>
      <p className="quiet">
        Nothing here changes the live show. It tries a target and outcome from
        version {s.version}.
      </p>
      <div className="row">
        <label className="inline">
          Outcome
          <select
            value={draft.stall}
            onChange={(e) => dispatch(setStall(Number(e.target.value)))}
          >
            <option value={-1}>Full execution</option>
            {s.cells.map((_, i) => (
              <option
                key={i}
                value={i}
                disabled={!moving.includes(i) || s.fault}
              >
                {letter(i)} stalls
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={draft.status === "loading"}
          onClick={() =>
            dispatch(
              preview({
                id,
                target,
                stall: moving.includes(draft.stall) ? draft.stall : -1,
                ...(at === null ? {} : { at }),
              }),
            )
          }
        >
          {draft.status === "loading" ? "Trying…" : "Preview this beat"}
        </button>
      </div>
      {draft.error && <Problem>{draft.error}</Problem>}
      {f && (
        <>
          <p className={f.legal ? "good" : "bad"}>
            <strong>{f.legal ? "Legal frame" : "Refused"}</strong>.{" "}
            {f.reasons.join(". ")}
            {f.legal &&
              (p.guaranteedAfter
                ? ` The guarantee continues with at most ${pair(p.guaranteedAfter)} to come.`
                : " The guarantee is lost from here.")}
          </p>
          <dl className="facts">
            <div>
              <dt>Proposed</dt>
              <dd>{cellsText(p.proposed)}</dd>
            </div>
            <div>
              <dt>Realised</dt>
              <dd>{p.realised ? cellsText(p.realised) : "No such pose"}</dd>
            </div>
            <div>
              <dt>Moving</dt>
              <dd>{f.moving.join(", ") || "none"}</dd>
            </div>
            <div>
              <dt>Beat cost</dt>
              <dd>{f.cost ? pair(f.cost) : "none"}</dd>
            </div>
          </dl>
          {f.next && (
            <>
              <Levels
                cells={f.next.cells}
                blocked={score.blocked}
                ghost={p.proposed}
                from={s.cells}
              />
              <Screens
                cells={f.next.cells}
                previous={s.cells}
                seal={score.seal}
                cue={score.cues.find((c) => c.tick === s.tick + 1)}
              />
              <WallTable wall={f.wall} />
            </>
          )}
        </>
      )}
    </section>
  );
}

export function Stage({ id, at, pin }) {
  const dispatch = useDispatch();
  const { data: s, score, events } = useSelector((x) => x.show),
    draft = useSelector((x) => x.draft),
    policy = useSelector((x) => x.policy);
  useEffect(
    () => void dispatch(loadPolicy({ id, at })),
    [id, at, s.version, dispatch],
  );
  const cue = score.cues.find((c) => c.tick === s.tick);
  const ray = useMemo(
    () =>
      draft.pixel
        ? Array.from({ length: 18 }, (_, c) => c).filter(
            (c) => pixelsOf(c)[draft.pixel.screen] === draft.pixel.pixel,
          )
        : [],
    [draft.pixel],
  );
  const planning =
    at === null && s.phase === "Live" && s.tick < score.haze.length;
  const ghost = s.phase === "Pending" ? s.pending : draft.target;
  const place = (c) => {
    if (!planning || draft.cube === null) return;
    const t = [...(draft.target ?? s.cells)];
    t[draft.cube] = c;
    dispatch(setTarget(t));
  };
  const current =
    policy.plan?.version === s.version && policy.plan?.show === id;
  return (
    <>
      <div className="title">
        <h1>{score.title}</h1>
        <p className={"badge " + (at === null ? "live" : "pinned")}>
          {at === null
            ? `Live: ${s.phase}`
            : `Pinned at v${s.version}: ${s.phase}`}
        </p>
      </div>
      <dl className="facts">
        <div>
          <dt>Version</dt>
          <dd>
            {s.version}
            {at !== null && ` of ${s.latest}`}
          </dd>
        </div>
        <div>
          <dt>Beat</dt>
          <dd>
            {s.tick} of {score.haze.length}
          </dd>
        </div>
        <div>
          <dt>Energy</dt>
          <dd>{s.energy}</dd>
        </div>
        <div>
          <dt>Loss</dt>
          <dd>{s.loss}</dd>
        </div>
        <div>
          <dt>Stall</dt>
          <dd>{s.fault ? "used" : "still possible"}</dd>
        </div>
        <div>
          <dt>Possible moves</dt>
          <dd>
            {current && policy.analysis
              ? `${policy.analysis.possible}, ${policy.analysis.admissible} ${policy.analysis.admissible === 1 ? "keeps" : "keep"} the guarantee`
              : policy.status === "failed"
                ? "unavailable"
                : "calculating"}
          </dd>
        </div>
      </dl>
      <Theatre s={s} score={score} ghost={ghost} events={events} />
      <Timeline at={at} pin={pin} />
      <div className="two">
        <section>
          <h2>Tower</h2>
          <Levels
            cells={s.cells}
            blocked={score.blocked}
            ghost={ghost}
            from={s.previous}
            cube={draft.cube}
            ray={ray}
            onCube={(i) => dispatch(pickCube(i))}
            onCell={planning && draft.cube !== null ? place : undefined}
          />
          <p className="quiet">
            Hollow letters show the planned pose. Small letters show where a
            cube was one beat ago.
          </p>
          {at === null ? (
            <Desk id={id} />
          ) : (
            <p>
              This is history.{" "}
              {s.phase === "Pending"
                ? "An instruction is pending here, so only the operator could resume."
                : ""}
            </p>
          )}
        </section>
        <section>
          <h2>Preferred move</h2>
          {policy.status === "failed" && (
            <Problem retry={() => dispatch(loadPolicy({ id, at }))}>
              {policy.error}
            </Problem>
          )}
          {!current && policy.status === "loading" && (
            <Busy>Calculating every outcome</Busy>
          )}
          {current &&
            (policy.plan.target ? (
              <>
                <p>
                  <code>{cellsText(policy.plan.target)}</code>
                </p>
                <dl className="facts">
                  <div>
                    <dt>Guaranteed</dt>
                    <dd>{pair(policy.plan.guaranteed)}</dd>
                  </div>
                  <div>
                    <dt>If nothing stalls</dt>
                    <dd>{pair(policy.plan.uninterrupted?.total)}</dd>
                  </div>
                  <div>
                    <dt>Worst branch</dt>
                    <dd>
                      {policy.plan.worst?.beats
                        .filter((b) => b.stall >= 0)
                        .map((b) => `${b.outcome} at beat ${b.beat}`)
                        .join(", ") || "no stall"}
                    </dd>
                  </div>
                </dl>
                <Link
                  to={`/show/${id}/policy${at === null ? "" : `?at=${at}`}`}
                >
                  Expand every outcome
                </Link>
              </>
            ) : (
              <p>
                {s.tick >= score.haze.length
                  ? "The performance has reached its closing beat."
                  : "No instruction keeps the guarantee from this pose."}
              </p>
            ))}
        </section>
      </div>
      <section>
        <h2>What each audience sees</h2>
        <Screens
          cells={s.cells}
          previous={s.previous}
          seal={score.seal}
          cue={cue}
          cube={draft.cube}
          pixel={draft.pixel}
          onPixel={(p) => dispatch(pickPixel(p))}
        />
        <p role="status">
          {draft.cube !== null
            ? `${letter(draft.cube)} is in cell ${s.cells[draft.cube]}. Without it: ${project(
                s.cells.filter((_, i) => i !== draft.cube),
              )
                .map(
                  (m, k) => `${SCREENS[k].name} ${m.join(" ") || "all light"}`,
                )
                .join("; ")}.`
            : draft.pixel
              ? `${SCREENS[draft.pixel.screen].name} pixel ${draft.pixel.pixel}: cells ${ray.join(", ")} lie on this ray. ${s.cells.flatMap((c, i) => (ray.includes(c) ? [`${letter(i)} in ${c}`] : [])).join(" and ") || "No cube"} ${s.cells.some((c) => ray.includes(c)) ? "casts the shadow" : "is on it"}.`
              : "Select a cube to see its shadow on every screen, or a pixel to find the cubes on its ray."}
        </p>
      </section>
      <section>
        <h2>Salt wall evidence</h2>
        <p>
          {s.previous
            ? `Beat ${s.tick - 1}: ${cellsText(s.previous)}. Beat ${s.tick}: ${cellsText(s.cells)}.`
            : `Opening: ${cellsText(s.cells)}.`}
        </p>
        <WallTable wall={s.wall} />
      </section>
      <PreviewPanel id={id} at={at} />
    </>
  );
}
