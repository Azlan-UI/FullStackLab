import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Provider, useDispatch, useSelector } from "react-redux";
import {
  BrowserRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  http,
  clear,
  command,
  dismiss,
  leave,
  loadShow,
  restore,
  signIn,
  signOut,
  store,
} from "./store";
import { Busy, Problem } from "./parts";
import { Stage } from "./views/Stage";
import { Editor } from "./views/Editor";
import { PolicyView } from "./views/Policy";
import { Journal } from "./views/Journal";
import { Studio } from "./views/Studio";
import { Lab } from "./views/Lab";
import "./style.css";

const DESKS = {
  director: "Choreography",
  operator: "Playback",
  critic: "Publication",
};

/** Opens once for each page. Decoration only. */
const Curtains = () => (
  <div className="curtains" aria-hidden="true">
    <i className="l" />
    <i className="r" />
  </div>
);

function Login() {
  const dispatch = useDispatch(),
    session = useSelector((s) => s.session);
  const [name, setName] = useState("director"),
    [password, setPassword] = useState("");
  return (
    <main className="login">
      <Curtains />
      <h1>Parallax</h1>
      <p>Three stories, one sculpture. Sign in to your desk.</p>
      {session.status === "expired" && (
        <Problem>
          Your session has expired. Sign in again to return to this page.
        </Problem>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          dispatch(signIn({ name, password }));
        }}
      >
        <label>
          Desk
          <select value={name} onChange={(e) => setName(e.target.value)}>
            {Object.entries(DESKS).map(([k, v]) => (
              <option key={k} value={k}>
                {k} ({v.toLowerCase()})
              </option>
            ))}
          </select>
        </label>
        <label>
          Access phrase
          <input
            type="password"
            autoComplete="current-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button className="primary" disabled={session.status === "signing"}>
          {session.status === "signing" ? "Signing in…" : "Sign in"}
        </button>
      </form>
      {session.error && <Problem>{session.error}</Problem>}
      {import.meta.env.VITE_DEMO && (
        <section className="hints" aria-label="Demo accounts">
          <h2>Demo accounts</h2>
          <p>This is a test site. Choose a desk to fill in its phrase.</p>
          <ul>
            {Object.entries(DESKS).map(([k, v]) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => {
                    setName(k);
                    setPassword(`${k}-local`);
                  }}
                >
                  <b>{k}</b> <code>{k}-local</code> <small>{v}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function Feedback() {
  const f = useSelector((s) => s.feedback),
    dispatch = useDispatch();
  useEffect(() => {
    if (f.status !== "accepted") return;
    const t = setTimeout(() => dispatch(dismiss()), 5000);
    return () => clearTimeout(t);
  }, [f, dispatch]);
  return (
    <div className={"toast " + f.status} role="status" aria-live="polite">
      {f.status !== "idle" && (
        <>
          <span>{f.message}</span>
          {f.status === "offline" && f.last && (
            <button
              type="button"
              onClick={() =>
                dispatch(command({ ...f.last, retry: f.last.key }))
              }
            >
              Retry
            </button>
          )}
          {f.status !== "pending" && (
            <button type="button" onClick={() => dispatch(dismiss())}>
              Dismiss
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Header() {
  const { role } = useSelector((s) => s.session),
    dispatch = useDispatch(),
    navigate = useNavigate();
  const open = useSelector((s) => s.show.data?.id);
  // The caretaker and lighting pages have no show, so the links keep the last one.
  const last = useRef("night");
  useEffect(() => void (open && (last.current = open)), [open]);
  const current = open ?? last.current;
  const [id, setId] = useState(current);
  const [shows, setShows] = useState([]);
  useEffect(() => setId(current), [current]);
  // A failed list only removes suggestions. Typing a name still works.
  const suggest = () => http("/api/shows").then(setShows, () => setShows([]));
  return (
    <header className="top">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <strong>Parallax</strong>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          dispatch(clear());
          navigate(`/show/${id}/stage`);
        }}
      >
        <label>
          Show
          <input
            required
            pattern="[a-z0-9\-]{1,40}"
            title="1 to 40 lowercase letters, digits or hyphens"
            value={id}
            list="shows"
            onFocus={suggest}
            onChange={(e) => setId(e.target.value)}
          />
        </label>
        <datalist id="shows">
          {shows.map((x) => (
            <option key={x.id} value={x.id} />
          ))}
        </datalist>
        <button>Go</button>
      </form>
      <nav aria-label="Views">
        {["stage", "score", "policy", "journal"].map((v) => (
          <NavLink key={v} to={`/show/${current}/${v}`}>
            {v[0].toUpperCase() + v.slice(1)}
          </NavLink>
        ))}
        <NavLink to="/studio">Caretaker</NavLink>
        <NavLink to="/lab">Lighting</NavLink>
      </nav>
      <div className="who">
        <span>
          {role} <small>{DESKS[role]}</small>
        </span>
        <button onClick={() => dispatch(signOut())}>Sign out</button>
      </div>
    </header>
  );
}

/** Loads the show named in the address and keeps a live view fresh. */
function ShowFrame({ view: View }) {
  const { id } = useParams(),
    [search, setSearch] = useSearchParams(),
    dispatch = useDispatch();
  const raw = search.get("at"),
    at = raw === null || !/^\d+$/.test(raw) ? null : Number(raw);
  const { data, error, offline, updated } = useSelector((s) => s.show);
  useEffect(() => {
    const load = () => dispatch(loadShow({ id, at }));
    load();
    // Live views poll every 3 seconds. Pinned views only refresh the list of versions.
    const t = setInterval(
      () => document.visibilityState === "visible" && load(),
      at === null ? 3000 : 9000,
    );
    window.addEventListener("online", load);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", load);
    };
  }, [id, at, dispatch]);
  useEffect(() => () => void dispatch(leave()), [id, dispatch]);
  const pin = (v) => {
    dispatch(clear());
    setSearch((p) => {
      const n = new URLSearchParams(p);
      v === null ? n.delete("at") : n.set("at", v);
      return n;
    });
  };
  const ready =
    data?.id === id &&
    data.historical === (at !== null) &&
    (at === null || data.version === at);
  return (
    <>
      {offline && (
        <Problem>
          Offline. Showing the last state received
          {updated ? ` at ${new Date(updated).toLocaleTimeString()}` : ""}.
          Reconnecting automatically.
        </Problem>
      )}
      {error && !offline && (
        <Problem
          retry={() =>
            at === null ? dispatch(loadShow({ id, at })) : pin(null)
          }
        >
          {error}
        </Problem>
      )}
      {ready ? (
        <View id={id} at={at} pin={pin} />
      ) : (
        !error && <Busy>Opening the stage</Busy>
      )}
    </>
  );
}

function Shell() {
  const { status } = useSelector((s) => s.session),
    dispatch = useDispatch(),
    { pathname } = useLocation();
  useEffect(() => void dispatch(restore()), [dispatch]);
  if (status === "checking") return <Busy>Checking your session</Busy>;
  if (status !== "active") return <Login />;
  return (
    <>
      <Header />
      <Curtains key={pathname} />
      <main id="content">
        <Routes>
          <Route path="/show/:id/stage" element={<ShowFrame view={Stage} />} />
          <Route path="/show/:id/score" element={<ShowFrame view={Editor} />} />
          <Route
            path="/show/:id/policy"
            element={<ShowFrame view={PolicyView} />}
          />
          <Route
            path="/show/:id/journal"
            element={<ShowFrame view={Journal} />}
          />
          <Route path="/studio" element={<Studio />} />
          <Route path="/lab" element={<Lab />} />
          <Route
            path="*"
            element={<Navigate to="/show/night/stage" replace />}
          />
        </Routes>
      </main>
      <Feedback />
    </>
  );
}
createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  </Provider>,
);
