import React from "react";
import { coord, letter, project } from "./parts";

const STEP = 64,
  RISE = 118;
const spot = (c) => {
  const [x, y, z] = coord(c);
  return {
    "--x": `${(x - 1) * STEP}px`,
    "--y": `${-z * RISE}px`,
    "--z": `${(y - 1) * STEP}px`,
  };
};
const Box = ({ name, style, children }) => (
  <div className={"box " + name} style={style}>
    {["front", "back", "left", "right", "lid"].map((f) => (
      <i key={f} className={f}>
        {f === "front" || f === "right" || f === "lid" ? children : null}
      </i>
    ))}
  </div>
);

/** What happened on stage at this version, in words. */
function line(s, score, stall) {
  if (s.tick === 0)
    return s.phase === "Dark"
      ? "The house is dark. The cast waits for the curtain."
      : "The curtain is up. The cast stands in its opening pose.";
  const moves = s.cells.flatMap((c, i) =>
    s.previous && s.previous[i] !== c ? [`${letter(i)} crosses to ${c}`] : [],
  );
  const action = [
    moves.join(", ") || "The cast holds still",
    stall >= 0 ? `${letter(stall)} misses the step` : "",
  ]
    .filter(Boolean)
    .join("; ");
  const cue = score.cues.some((c) => c.tick === s.tick)
    ? " The shadows form the cue."
    : "";
  return `${action}.${cue}`;
}

/** The show as a theatre. It only draws the state. The plans below it hold every control. */
export function Theatre({ s, score, ghost, events }) {
  const last = events.find(
    (e) => e.command.action === "record" && e.snapshot.tick === s.tick,
  );
  const stall = s.tick > 0 ? (last?.command.stall ?? -1) : -1;
  const now = project(s.cells)[3],
    before = s.previous ? project(s.previous)[3] : [];
  const closed = s.phase === "Dark";
  return (
    <figure className={"theatre" + (closed ? " dim" : "")}>
      <div className="house" aria-hidden="true">
        <div className="backdrop">
          {Array.from({ length: 10 }, (_, p) => (
            <span
              key={p}
              className={
                now.includes(p) ? "cast" : before.includes(p) ? "trace" : ""
              }
            />
          ))}
        </div>
        <div className="beam one" />
        <div className="beam two" />
        <div className="beam three" />
        <div className="boards" />
        <div className="world">
          {[0, 1].map((z) => (
            <div key={z} className="deck" style={{ "--y": `${-z * RISE}px` }}>
              {Array.from({ length: 9 }, (_, k) => (
                <span key={k} />
              ))}
            </div>
          ))}
          {[0, 1, 2, 3].map((p) => (
            <div
              key={p}
              className="post"
              style={{
                "--x": `${(p % 2 ? 1 : -1) * STEP * 1.5}px`,
                "--z": `${(p > 1 ? 1 : -1) * STEP * 1.5}px`,
              }}
            />
          ))}
          {score.blocked.map((c) => (
            <Box key={"b" + c} name="crate" style={spot(c)} />
          ))}
          {ghost?.map(
            (c, i) =>
              c !== s.cells[i] && (
                <Box key={"g" + i} name={"plan c" + i} style={spot(c)} />
              ),
          )}
          {s.cells.map((c, i) => (
            <Box
              key={i}
              name={`actor c${i}${stall === i ? " stalled" : ""}`}
              style={spot(c)}
            >
              {letter(i)}
            </Box>
          ))}
        </div>
        <div className="curtain left" />
        <div className="curtain right" />
        <div className="valance" />
        <div className="footlights" />
      </div>
      <figcaption>
        <b>
          {s.tick === 0
            ? "Prologue"
            : s.tick === score.haze.length
              ? "Finale"
              : `Scene ${s.tick}`}
        </b>{" "}
        {line(s, score, stall)}
      </figcaption>
    </figure>
  );
}
