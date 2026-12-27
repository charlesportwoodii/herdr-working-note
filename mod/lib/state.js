// Which note belongs to which session. The mod keeps this in state.json, and the working-note skill reads it.

const MOST = 200;
const KEEP_MS = 30 * 24 * 3600 * 1000;

// One spelling for a path: forward slashes, a capital drive letter, no slash at the end.
export function slash(path) {
  const p = String(path).trim().replace(/^"(.*)"$/, "$1").replace(/\\/g, "/").replace(/^([a-z]):/, (_, d) => `${d.toUpperCase()}:`);
  return p.length > 1 && !/^[A-Z]:\/$/.test(p) ? p.replace(/\/+$/, "") : p;
}

const windows = (path) => /^([A-Z]:|\/\/)/.test(path);
const fold = (path) => { const p = slash(path); return windows(p) ? p.toLowerCase() : p; };
export const samePath = (a, b) => fold(a) === fold(b);

export const title = (path) => slash(path).split("/").pop().replace(/\.(md|markdown)$/i, "");
export const folder = (path) => slash(path).replace(/\/[^/]*$/, "") || "/";

const plainObject = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const entries = (v) => Object.fromEntries(Object.entries(plainObject(v)).filter(([, e]) => typeof e?.note === "string" && e.note));

export function broken(text) {
  if (text === null) return false;
  try { const v = JSON.parse(text); return !v || typeof v !== "object" || Array.isArray(v); } catch { return true; }
}

// Bad or missing text gives an empty state. Keys that this version does not know stay in the file.
export function readState(text, home) {
  let raw = {};
  try { raw = plainObject(JSON.parse(text ?? "{}")); } catch { /* starts new */ }
  return {
    ...raw,
    version: 1,
    new_notes: typeof raw.new_notes === "string" && raw.new_notes ? slash(raw.new_notes) : `${slash(home)}/working-note/notes`,
    projects: entries(raw.projects),
    sessions: entries(raw.sessions),
    widths: Object.fromEntries(Object.entries(plainObject(raw.widths)).filter(([, e]) => e?.px > 0 && Number.isFinite(e.px))),
  };
}

export const writeState = (state) => `${JSON.stringify(state, null, 2)}\n`;

const projectKey = (state, project) => Object.keys(state.projects).find((k) => samePath(k, project)) ?? slash(project);

// The session's own note. A new session has none: agents do not share a note unless the person picks the same one.
export const noteFor = (state, session) => state.sessions[session]?.note ?? null;

export function pick(state, session, project, note, now) {
  const path = slash(note);
  if (session) state.sessions[session] = { ...state.sessions[session], note: path, project: project ? slash(project) : null, at: now };
  if (project) state.projects[projectKey(state, project)] = { note: path, at: now };
}

// Takes notes out of every session and project.
export function forget(state, notes) {
  for (const map of [state.sessions, state.projects]) for (const [key, e] of Object.entries(map)) if (notes.some((p) => samePath(p, e.note))) delete map[key];
}

const newest = (map) => Object.entries(map).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0));

// Drops old sessions whose terminal is gone, then the oldest entries above the limits.
export function prune(state, live, now) {
  const alive = new Set(live), last = (e) => Math.max(e.at ?? 0, e.seen ?? 0);
  for (const id of alive) if (state.sessions[id]) state.sessions[id].seen = now;
  const kept = newest(state.sessions).filter(([id, e]) => alive.has(id) || now - last(e) < KEEP_MS);
  kept.sort((a, b) => alive.has(b[0]) - alive.has(a[0]));
  state.sessions = Object.fromEntries(kept.slice(0, Math.max(MOST, alive.size)));
  state.projects = Object.fromEntries(newest(state.projects).slice(0, MOST));
  state.widths = Object.fromEntries(newest(state.widths).slice(0, MOST));
}

// Every note in use, the last used first.
export function recent(state) {
  const out = [];
  for (const [, e] of newest({ ...prefix("p", state.projects), ...prefix("s", state.sessions) })) if (!out.some((p) => samePath(p, e.note))) out.push(slash(e.note));
  return out;
}
const prefix = (p, map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [p + k, v]));

// The notes used in one project, the last used first.
export function ofProject(state, project) {
  if (!project) return [];
  const mine = Object.fromEntries(Object.entries(state.sessions).filter(([, e]) => e.project && samePath(e.project, project)));
  const last = state.projects[projectKey(state, project)];
  return recent({ sessions: mine, projects: last ? { [project]: last } : {} });
}

// A file for a new note. Characters that a file name cannot hold go out.
export function newNotePath(state, name) {
  let clean = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 100).trim();
  if (!clean || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean)) clean = `${clean} note`.trim();
  return `${state.new_notes}/${clean}.md`;
}

// What the person typed or pasted, as the path of a Markdown file; null when it is not one.
export function asPath(text, home) {
  const p = slash(text).replace(/^~(?=\/)/, slash(home));
  return /^([A-Z]:\/|\/).*\.(md|markdown)$/i.test(p) ? p : null;
}
