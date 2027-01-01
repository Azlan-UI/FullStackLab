// All server data and session state passes through this Redux store.
import {
  configureStore,
  createAsyncThunk,
  createSlice,
} from "@reduxjs/toolkit";

export class ApiError extends Error {
  constructor(status, body) {
    const m = body?.message;
    super(Array.isArray(m) ? m.join(". ") : m || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error;
    this.request = body?.request;
  }
}
export async function http(url, body, headers) {
  let res;
  try {
    res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(65000),
    });
  } catch {
    throw new ApiError(0, {
      message: "No connection to the tower",
      error: "OFFLINE",
    });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw new ApiError(res.status, data);
  return data;
}
const thunk = (type, fn) =>
  createAsyncThunk(
    type,
    async (arg, { rejectWithValue, getState, dispatch }) => {
      try {
        return await fn(arg, getState, dispatch);
      } catch (e) {
        return rejectWithValue({
          status: e.status ?? 0,
          code: e.code ?? "OFFLINE",
          message: e.message,
        });
      }
    },
  );

export const restore = thunk("session/restore", () => http("/api/session"));
export const signIn = thunk("session/signIn", ({ name, password }) =>
  http("/login", { name, password }),
);
export const signOut = thunk("session/signOut", () => http("/api/logout", {}));
export const loadShow = thunk("show/load", async ({ id, at }, getState) => {
  const q = at === null ? "" : `?at=${at}`;
  const show = await http(`/api/show/${id}${q}`);
  const known = getState().show;
  const score =
    known.score?.id === show.scoreId
      ? known.score
      : await http(`/api/score?show=${id}`);
  const same =
    known.data?.id === id && known.data.latest === show.latest && known.events;
  const events =
    same ||
    (!show.exists && show.latest === 0
      ? []
      : await http(`/api/show/${id}/events`));
  return { show, score, events };
});
export const loadPolicy = thunk("policy/load", async ({ id, at }) => {
  const q = at === null ? "" : `?at=${at}`;
  const [plan, analysis] = await Promise.all([
    http(`/api/show/${id}/plan${q}`),
    http(`/api/show/${id}/analysis${q}`),
  ]);
  return { plan, analysis };
});
export const preview = thunk("preview/run", ({ id, ...body }) =>
  http(`/api/show/${id}/check`, body),
);
export const command = thunk(
  "command/send",
  async ({ id, action, extra, version, retry }, getState, dispatch) => {
    // A retry after a lost reply reuses the same key, so it cannot be recorded twice.
    const key = retry ?? crypto.randomUUID();
    dispatch(feedback.actions.sending({ id, action, extra, version, key }));
    const r = await http(`/api/show/${id}`, { action, key, version, ...extra });
    return { action, version: r.version };
  },
);

const sessionSlice = createSlice({
  name: "session",
  initialState: { role: null, status: "checking", error: "" },
  reducers: {},
  extraReducers: (b) =>
    b
      .addCase(restore.fulfilled, (s, a) => ({
        role: a.payload.role,
        status: "active",
        error: "",
      }))
      .addCase(restore.rejected, (s, a) => ({
        role: null,
        status: "out",
        error: a.payload.status === 401 ? "" : a.payload.message,
      }))
      .addCase(signIn.pending, (s) => ({ ...s, status: "signing", error: "" }))
      .addCase(signIn.fulfilled, (s, a) => ({
        role: a.payload.role,
        status: "active",
        error: "",
      }))
      .addCase(signIn.rejected, (s, a) => ({
        role: null,
        status: "out",
        error: a.payload.message,
      }))
      .addCase(signOut.fulfilled, () => ({
        role: null,
        status: "out",
        error: "",
      }))
      .addMatcher(
        (a) =>
          a.type.endsWith("/rejected") &&
          a.payload?.status === 401 &&
          !a.type.startsWith("session/"),
        () => ({ role: null, status: "expired", error: "" }),
      ),
});
const showSlice = createSlice({
  name: "show",
  initialState: {
    data: null,
    score: null,
    events: null,
    error: "",
    offline: false,
    updated: null,
  },
  reducers: { leave: () => showSlice.getInitialState() },
  extraReducers: (b) =>
    b
      .addCase(loadShow.fulfilled, (s, a) => {
        const { id, at } = a.meta.arg;
        // Ignore a slow reply for an address the viewer has already left.
        if (s.wanted && (s.wanted.id !== id || s.wanted.at !== at)) return;
        return {
          ...s,
          data: a.payload.show,
          score: a.payload.score,
          events: a.payload.events,
          error: "",
          offline: false,
          updated: Date.now(),
        };
      })
      .addCase(loadShow.pending, (s, a) => {
        s.wanted = { id: a.meta.arg.id, at: a.meta.arg.at };
      })
      .addCase(loadShow.rejected, (s, a) => {
        s.offline = [0, 502, 503, 504].includes(a.payload?.status);
        s.error = a.payload?.message ?? "Could not load the show";
      }),
});
const policySlice = createSlice({
  name: "policy",
  initialState: { plan: null, analysis: null, status: "idle", error: "" },
  reducers: {},
  extraReducers: (b) =>
    b
      .addCase(loadPolicy.pending, (s) => ({
        ...s,
        status: "loading",
        error: "",
      }))
      .addCase(loadPolicy.fulfilled, (s, a) => ({
        ...a.payload,
        status: "ready",
        error: "",
      }))
      .addCase(loadPolicy.rejected, (s, a) => ({
        ...s,
        status: "failed",
        error: a.payload?.message,
      })),
});
const draftSlice = createSlice({
  name: "draft",
  initialState: {
    target: null,
    stall: -1,
    preview: null,
    status: "idle",
    error: "",
    cube: null,
    pixel: null,
  },
  reducers: {
    setTarget: (s, a) => ({
      ...s,
      target: a.payload,
      preview: null,
      error: "",
    }),
    setStall: (s, a) => ({ ...s, stall: a.payload, preview: null }),
    pickCube: (s, a) => ({
      ...s,
      cube: s.cube === a.payload ? null : a.payload,
      pixel: null,
    }),
    pickPixel: (s, a) => ({ ...s, pixel: a.payload, cube: null }),
    clear: () => draftSlice.getInitialState(),
  },
  extraReducers: (b) =>
    b
      .addCase(preview.pending, (s) => ({ ...s, status: "loading", error: "" }))
      .addCase(preview.fulfilled, (s, a) => ({
        ...s,
        status: "ready",
        preview: a.payload,
      }))
      .addCase(preview.rejected, (s, a) => ({
        ...s,
        status: "failed",
        preview: null,
        error: a.payload?.message,
      })),
});
const feedback = createSlice({
  name: "feedback",
  initialState: { status: "idle", message: "", last: null },
  reducers: {
    sending: (s, a) => ({
      status: "pending",
      message: `Sending ${a.payload.action}`,
      last: a.payload,
    }),
    dismiss: (s) => ({ ...s, status: "idle", message: "" }),
    say: (s, a) => ({ ...s, ...a.payload }),
  },
  extraReducers: (b) =>
    b
      .addCase(command.fulfilled, (s, a) => ({
        status: "accepted",
        message: `Accepted: ${a.payload.action}, version ${a.payload.version}`,
        last: null,
      }))
      .addCase(command.rejected, (s, a) => {
        const lost = [0, 502, 503, 504].includes(a.payload?.status);
        return {
          ...s,
          status: lost ? "offline" : "refused",
          message: lost
            ? `No reply to ${s.last?.action}. Retry is safe: the same key is reused.`
            : `Refused: ${a.payload?.message}`,
          last: lost ? s.last : null,
        };
      }),
});
export const { leave } = showSlice.actions;
export const { setTarget, setStall, pickCube, pickPixel, clear } =
  draftSlice.actions;
export const { dismiss, say } = feedback.actions;
export const store = configureStore({
  reducer: {
    session: sessionSlice.reducer,
    show: showSlice.reducer,
    policy: policySlice.reducer,
    draft: draftSlice.reducer,
    feedback: feedback.reducer,
  },
});
