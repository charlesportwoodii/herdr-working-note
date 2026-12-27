// Fakes for herdr and the UI kit. globalThis.H holds the fake disk and agents.
const H = globalThis.H;
export const readTextFile = async (p) => { await H.wait(H.io); if (H.readFail?.(p)) throw new Error("locked"); return H.disk.has(p) ? H.disk.get(p) : null; };
export const writeTextFile = async (p, t, e) => { await H.wait(H.io); if (H.writeFail?.(p)) throw new Error("locked"); const now = H.disk.has(p) ? H.disk.get(p) : null; if (now !== e) throw new Error("stale"); H.disk.set(p, t); return null; };
export const agents = () => H.agents, terminals = () => H.agents.map((a) => ({ address: a.address, cwd: a.cwd }));
export const focused = () => ({ terminal: H.focus, shown: null, tab: H.focus, pane: H.pane ?? null });
export const appHome = () => "C:/h", home = () => "C:/u", checking = () => false, settings = () => ({}), spaces = () => [], theme = () => ({}), window = () => ({ visible: true });
export const props = () => H.props ?? null, openOverlay = (o) => { H.overlay = o; return "o1"; }, closeOverlay = (id) => { H.closed = id; };
export const nextCommand = () => new Promise(() => {}), run = async (c, a) => H.run?.(c, a), layout = () => H.layout ?? null, pickFiles = async () => null;
export const exec = async (c, a) => { const own = H.exec?.(c, a); if (own) return own; if (c === "powershell") { await H.wait(H.shell ?? 5); return { code: 0, stdout: "", stderr: "" }; } return { code: 1, stdout: "", stderr: "" }; };
export const mkdir = async (p) => { if (!p.startsWith("C:/h/")) throw new Error("outside"); };
class St { constructor(o) { this.v = o?.value ?? ""; this.h = {}; this.r = { start: 0, end: 0 }; this.t = []; }
  value() { return this.v; } set_value(x) { this.v = typeof x === "string" ? x : x.text; this.t = x.tokens ?? []; } tokens() { return this.t; } selected_range() { return this.r; } set_selected_range(r) { this.r = r; }
  on(e, f) { (this.h[e] ??= []).push(f); } emit(e, cx) { for (const f of this.h[e] ?? []) f({}, cx); } set_auto_grow() {} set_soft_wrap() {} focus() { H.kb = this; } blur() {} release() { this.gone = true; } replace(t) { this.v = this.v.slice(0, this.r.start) + t + this.v.slice(this.r.end); } }
export const TextareaState = { new: (o) => new St(o) }, InputState = TextareaState, EditorState = TextareaState;
export const ScrollHandle = { new: () => ({ scroll_to_item() {}, release() {} }) };
export class View {}
const f = () => ({}); export { f as image, f as div, f as svg, f as h_flex, f as v_flex, f as Textarea, f as Input, f as Editor };
// The parts of fs that the panel uses. H.bytes: picture files on the fake disk.
export const readFile = async (p) => { if (p.startsWith("C:/u/") || p.startsWith("C:/h/")) { const b = H.bytes?.get(p); if (b) return b; } throw new Error("no file, or outside the home folder"); };
export const writeFile = async (p, b) => { (H.bytes ??= new Map()).set(p, b); }, exists = async (p) => Boolean(H.bytes?.has(p)), unlink = async (p) => { if (!H.bytes?.delete(p)) throw new Error("no file"); };
export const readdir = async (d) => [...(H.bytes?.keys() ?? [])].filter((p) => p.startsWith(`${d}/`)).map((p) => p.slice(d.length + 1));
export default {};
