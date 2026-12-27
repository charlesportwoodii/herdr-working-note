// A panel with a fake disk, fake agents and fake fields.
import "./hook.mjs";
import test from "node:test";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
globalThis.H = { io: 5, wait, disk: new Map(), agents: [], focus: null };
const { default: Panel } = await import("../../mod/main.js");
const { NoteFile } = await import("../../mod/note-file.js");

const TEA = "C:/n/Tea.md", MILK = "C:/n/Milk.md", STATE = "C:/h/working-note/state.json", CHANGES = "C:/h/working-note/changes.json";
let timers = [];
const cx = {
  spawn: (f) => { f(cx).catch((e) => { throw e; }); }, notify() {}, bind_keys() {}, focus_handle: () => ({ focus() {} }),
  timer: { after: (ms, f) => setTimeout(() => f(cx), ms), every: (ms, f) => { timers.push(setInterval(() => f(cx), ms)); } },
};
async function open(disk, sessions, focus) {
  timers.forEach(clearInterval); timers = [];
  Object.assign(H, { disk: new Map(Object.entries(disk)), writeFail: null, readFail: null, shell: 5, focus });
  H.agents = Object.entries(sessions).map(([a, s]) => ({ address: a, cwd: `C:/p/${s.project}`, tab: a, title: a, space: 0 }));
  if (!H.disk.has(STATE)) H.disk.set(STATE, JSON.stringify({ version: 1, projects: {}, sessions: Object.fromEntries(Object.entries(sessions).filter(([, s]) => s.note).map(([a, s]) => [a, { note: s.note, project: `C:/p/${s.project}`, at: Date.now() }])) }));
  const panel = new Panel();
  panel.init({}, cx);
  await wait(600);
  return panel;
}
const field = (panel, c) => panel.editor.fields.get(c.row == null ? c.id : `${c.id}:${c.row}:${c.col}`);
function type(panel, text) {
  const st = field(panel, panel.editor.doc.blocks.at(-1));
  st.v += text; st.r = { start: st.v.length, end: st.v.length };
  st.emit("change", cx);
}
const sessions = () => JSON.parse(H.disk.get(STATE)).sessions;
test.after(() => { timers.forEach(clearInterval); setTimeout(() => process.exit(), 50); });

export { wait, Panel, NoteFile, TEA, MILK, STATE, CHANGES, cx, open, field, type, sessions };
