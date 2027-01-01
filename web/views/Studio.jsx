import React, { useEffect, useState } from "react";
import { http } from "../store";
import {
  Busy,
  Levels,
  Problem,
  Screen,
  WallTable,
  cellsText,
  coord,
  letter,
} from "../parts";

const SCORE = {
  title: "Caretaker's experiment",
  home: [0, 2, 16],
  blocked: [],
  seal: [0, 1, 2],
  haze: [0, 0, 0, 0],
  cues: [],
};
export function Studio() {
  const [stall, setStall] = useState(-1),
    [r, setR] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    let on = true;
    setError("");
    http("/api/preview", { score: SCORE, target: [3, 2, 16], stall }).then(
      (d) => on && setR(d),
      (e) => on && setError(e.message),
    );
    return () => void (on = false);
  }, [stall]);
  return (
    <>
      <div className="title">
        <h1>The caretaker’s experiment</h1>
      </div>
      <p>
        A is sent from cell 0 to cell 3. B and C wait. The seal is pixels 0, 1
        and 2. This studio is separate from both public scores and stores
        nothing.
      </p>
      <div className="row" role="group" aria-label="What the operator saw">
        <button
          type="button"
          aria-pressed={stall === -1}
          className={stall === -1 ? "primary" : ""}
          onClick={() => setStall(-1)}
        >
          A moves
        </button>
        <button
          type="button"
          aria-pressed={stall === 0}
          className={stall === 0 ? "primary" : ""}
          onClick={() => setStall(0)}
        >
          A stalls
        </button>
      </div>
      {error && <Problem retry={() => setStall(stall)}>{error}</Problem>}
      {!r && !error && <Busy>Developing the photograph</Busy>}
      {r?.frame.next && (
        <>
          <div className="exposures">
            <section>
              <h2>Exposure 1: beat 0</h2>
              <p>
                <code>{cellsText(SCORE.home)}</code>
              </p>
              <Screen
                index={3}
                cells={SCORE.home}
                previous={null}
                seal={SCORE.seal}
              />
            </section>
            <section>
              <h2>Exposure 2: beat 1 alone</h2>
              <p>
                <code>{cellsText(r.frame.next.cells)}</code>
              </p>
              <Screen
                index={3}
                cells={r.frame.next.cells}
                previous={null}
                seal={SCORE.seal}
              />
            </section>
            <section>
              <h2>The photograph</h2>
              <p>Both marks together</p>
              <Screen
                index={3}
                cells={r.frame.next.cells}
                previous={SCORE.home}
                seal={SCORE.seal}
              />
            </section>
          </div>
          <p className={r.frame.wall.breach ? "bad" : "good"}>
            <strong>
              {r.frame.wall.breach
                ? "The seal appears in the photograph, although neither frame contains it."
                : "The seal does not appear."}
            </strong>
          </p>
          <WallTable wall={r.frame.wall} />
          <section>
            <h2>The equations</h2>
            <p>A cube marks x + y + 5z.</p>
            <ul>
              {SCORE.home.map((c, i) => {
                const a = coord(c),
                  n = r.frame.next.cells[i],
                  b = coord(n),
                  w = ([x, y, z]) => x + y + 5 * z;
                return (
                  <li key={i}>
                    {letter(i)}: cell {c} gives {a[0]} + {a[1]} + 5×{a[2]} ={" "}
                    {w(a)}, then cell {n} gives {b[0]} + {b[1]} + 5×{b[2]} ={" "}
                    {w(b)}
                  </li>
                );
              })}
            </ul>
            <p>
              Visible wall = {"{"}
              {r.frame.wall.previous.join(", ")}
              {"}"} together with {"{"}
              {r.frame.wall.current.join(", ")}
              {"}"} = {"{"}
              {r.frame.wall.visible.join(", ")}
              {"}"}.
            </p>
          </section>
          <Levels
            cells={r.frame.next.cells}
            blocked={[]}
            ghost={[3, 2, 16]}
            from={SCORE.home}
          />
          <section>
            <h2>Why the operator’s receipt matters</h2>
            <p>
              The wall remembers one beat, like a camera shutter left open. A
              photograph shows two moments at once, so it cannot tell you which
              cube was where, or when. The director gave the same instruction in
              both versions of this experiment. Only the operator’s receipt says
              whether A really moved. If it did, the two moments add up to the
              seal. If it stalled, they do not. Without the receipt, the
              instruction alone would lead you to the wrong story.
            </p>
          </section>
        </>
      )}
    </>
  );
}
