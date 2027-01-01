import React from "react";
export const letter = (i) => String.fromCharCode(65 + i);
export const coord = (c) => [c % 3, Math.floor(c / 3) % 3, Math.floor(c / 9)];
export const pixelsOf = (c) => {
  const [x, y, z] = coord(c);
  return [x + 3 * z, y + 3 * z, x + 3 * y, x + y + 5 * z];
};
export const SCREENS = [
  { name: "East", width: 3, count: 6 },
  { name: "West", width: 3, count: 6 },
  { name: "Roof", width: 3, count: 9 },
  { name: "Salt wall", width: 5, count: 10 },
];
export const unique = (a) => [...new Set(a)].sort((x, y) => x - y);
export const project = (cells) =>
  [0, 1, 2, 3].map((k) => unique(cells.map((c) => pixelsOf(c)[k])));
export const names = (cells, k, p) =>
  cells.flatMap((c, i) => (pixelsOf(c)[k] === p ? [letter(i)] : []));
export const pair = (v) =>
  v ? `${v.energy} energy, ${v.loss} loss` : "No guarantee";
export const cellsText = (cells) =>
  cells.map((c, i) => letter(i) + c).join("  ");

/** One projection. Every state has a word or shape as well as a colour. */
export function Screen({
  index,
  cells,
  previous,
  cue,
  seal,
  cube,
  pixel,
  onPixel,
  removed,
  edits,
}) {
  const { name, width, count } = SCREENS[index];
  const salt = index === 3;
  const now = project(cells)[index],
    before = salt && previous ? project(previous)[3] : [];
  const without =
    cube !== null && cube !== undefined
      ? project(cells.filter((_, i) => i !== cube))[index]
      : null;
  return (
    <figure className="screen">
      <figcaption>
        {name}
        {cue && <small> cue: {cue.length ? cue.join(" ") : "all light"}</small>}
        {salt && <small> seal: {seal.join(" ")}</small>}
      </figcaption>
      <div className="pixels" style={{ "--columns": width }}>
        {Array.from({ length: count }, (_, p) => {
          const dark = now.includes(p),
            held = before.includes(p);
          const mine =
            cube !== null &&
            cube !== undefined &&
            pixelsOf(cells[cube])[index] === p;
          const wrong = cue && dark !== cue.includes(p);
          const who = names(cells, index, p);
          const state = salt
            ? dark && held
              ? "both"
              : dark
                ? "fresh"
                : held
                  ? "persist"
                  : ""
            : dark
              ? "dark"
              : "";
          const text = [
            `${name} pixel ${p}`,
            dark
              ? `dark, cast by ${who.join(" and ")}`
              : held
                ? `retained from ${names(previous, 3, p).join(" and ")}`
                : "light",
            salt && seal.includes(p) ? "part of the seal" : "",
            wrong ? (dark ? "should be light" : "should be dark") : "",
            mine && without
              ? without.includes(p)
                ? "stays dark without this cube"
                : "turns light without this cube"
              : "",
            edits?.includes(p) ? "changed by the proposal" : "",
          ];
          return (
            <button
              key={p}
              type="button"
              className={[
                "pixel",
                state,
                cue?.includes(p) || (salt && seal.includes(p)) ? "wanted" : "",
                wrong ? "wrong" : "",
                mine ? "mine" : "",
                mine && without && !without.includes(p) ? "gone" : "",
                pixel?.screen === index && pixel?.pixel === p ? "picked" : "",
                edits?.includes(p) ? "edited" : "",
              ].join(" ")}
              aria-label={text.filter(Boolean).join(", ")}
              title={text.filter(Boolean).join(", ")}
              aria-pressed={
                onPixel
                  ? pixel?.screen === index && pixel?.pixel === p
                  : undefined
              }
              disabled={!onPixel}
              onClick={() => onPixel?.({ screen: index, pixel: p })}
            >
              <span>
                {who.length
                  ? who.join("")
                  : held
                    ? names(previous, 3, p).join("").toLowerCase()
                    : ""}
              </span>
              <i>{p}</i>
            </button>
          );
        })}
      </div>
    </figure>
  );
}
export const Screens = (props) => (
  <div className="screens">
    {SCREENS.map((_, i) => (
      <Screen
        key={i}
        index={i}
        {...props}
        cue={i < 3 ? props.cue?.masks[i] : undefined}
        edits={props.edits?.filter((e) => e.screen === i).map((e) => e.pixel)}
      />
    ))}
  </div>
);

/** Both levels of the tower. ghost is a planned pose, drawn hollow over the real one. */
export function Levels({
  cells,
  blocked,
  ghost,
  from,
  cube,
  ray = [],
  onCell,
  onCube,
}) {
  return (
    <div className="levels">
      {[0, 1].map((z) => (
        <figure className="screen" key={z}>
          <figcaption>
            Level {z} <small>{z ? "upper" : "lower"}</small>
          </figcaption>
          <div className="pixels floor" style={{ "--columns": 3 }}>
            {Array.from({ length: 9 }, (_, k) => {
              const c = k + 9 * z,
                who = cells.indexOf(c),
                plan = ghost ? ghost.indexOf(c) : -1,
                was = from ? from.indexOf(c) : -1;
              const stop = blocked.includes(c);
              const label = [
                `Cell ${c}`,
                stop ? "blocked" : who >= 0 ? `cube ${letter(who)}` : "empty",
                plan >= 0 && plan !== who ? `planned for ${letter(plan)}` : "",
                was >= 0 && was !== who ? `${letter(was)} came from here` : "",
                ray.includes(c) ? "on the selected ray" : "",
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={label}
                  title={label}
                  disabled={stop || (!onCell && who < 0)}
                  className={[
                    "pixel",
                    stop ? "blocked" : "",
                    who >= 0 ? "cube c" + who : "",
                    who >= 0 && who === cube ? "picked" : "",
                    ray.includes(c) ? "ray" : "",
                  ].join(" ")}
                  onClick={() => (who >= 0 ? onCube?.(who) : onCell?.(c))}
                >
                  <span>{stop ? "×" : who >= 0 ? letter(who) : ""}</span>
                  {plan >= 0 && plan !== who && (
                    <b className={"ghost c" + plan}>{letter(plan)}</b>
                  )}
                  {was >= 0 && was !== who && (
                    <em>{letter(was).toLowerCase()}</em>
                  )}
                  <i>{c}</i>
                </button>
              );
            })}
          </div>
        </figure>
      ))}
    </div>
  );
}
export function WallTable({ wall }) {
  return (
    <div className="scroll">
      <table>
        <caption className={wall.breach ? "bad" : ""}>
          {wall.breach ? "Breach: every seal pixel is visible" : "Seal hidden"}
        </caption>
        <thead>
          <tr>
            <th>Mark</th>
            <th>Kind</th>
            <th>Previous beat</th>
            <th>This beat</th>
            <th>Seal</th>
          </tr>
        </thead>
        <tbody>
          {wall.marks.map((m) => (
            <tr key={m.pixel}>
              <td>{m.pixel}</td>
              <td>
                {m.previous.length && m.current.length
                  ? "both frames"
                  : m.current.length
                    ? "fresh"
                    : "persists"}
              </td>
              <td>{m.previous.join(", ") || "none"}</td>
              <td>{m.current.join(", ") || "none"}</td>
              <td>{m.seal ? "yes" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const Busy = ({ children = "Loading" }) => (
  <p className="busy" role="status">
    {children}…
  </p>
);
export const Problem = ({ children, retry }) => (
  <div className="problem" role="alert">
    <p>{children}</p>
    {retry && (
      <button type="button" onClick={retry}>
        Try again
      </button>
    )}
  </div>
);
export function download(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
