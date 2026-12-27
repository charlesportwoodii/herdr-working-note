// The working note panel: the note of the agent in view, beside its terminal.
import { View, div, svg } from "gpui-kit";
import { Editor as SourceView, EditorState, h_flex, v_flex } from "gpui-base";
import * as fs from "fs/promises";
import { agents, appHome, checking, exec, focused, home, nextCommand, props, readTextFile, settings, spaces, terminals, theme, window, writeTextFile } from "herdr";
import { Editor } from "./editor.js";
import { NoteFile } from "./note-file.js";
import { Menu, openMenu } from "./menu.js";
import { Picker } from "./picker.js";
import { recycle } from "./recycle.js";
import { Pictures, openPicture, pastePicture } from "./pictures.js";
import { Width } from "./width.js";
import * as changes from "./lib/changes.js";
import * as edit from "./lib/edit.js";
import * as st from "./lib/state.js";
import { follow } from "./lib/caret.js";
import { parse } from "./lib/markdown.js";
import { toLf } from "./lib/merge.js";
import { isPicture, markdownFor } from "./lib/pictures.js";

const SAVE_MS = 600;
const LOOK_MS = 200;
const WIDTH_MS = 80;
const READ_MS = 1000;
const RETRY_MS = 3000;
const NOTES_KEPT = 50;
const PICTURES_MS = 400;
const FULL = 10;
const GONE_SHOWN = 3;

// Herdr's own mkdir works only in its home folder.
async function makeFolder(path) {
  try { return await fs.mkdir(path, { recursive: true }); } catch { /* outside the home folder */ }
  const r = /^([A-Z]:|\/\/)/.test(path)
    ? await exec("powershell", ["-NoProfile", "-Command", `[void][IO.Directory]::CreateDirectory('${path.replace(/'/g, "''")}')`], { timeout: 15000 })
    : await exec("mkdir", ["-p", path], { timeout: 15000 });
  if (r.code !== 0) throw new Error(r.stderr.trim());
}

export default class WorkingNote extends View {
  init(_props, cx) {
    if (props()?.menu) { this.menu = new Menu(cx); return; }
    this.dir = `${st.slash(appHome())}/working-note`;
    this.state = st.readState(null, appHome());
    this.seen = {};
    this.files = new Map();
    this.projects = new Map();
    this.session = null;
    this.project = null;
    this.file = null;
    this.view = "note";
    this.source = null;
    this.picker = null;
    this.turn = 0;
    this.saveAt = this.picturesAt = this.readAt = this.retryAt = 0;
    this.ready = false;
    this.pictures = new Pictures(this.dir);
    this.widths = {};
    this.width = new Width({
      widths: () => ({ ...this.state.widths, ...this.widths }),
      keep: (pane, px) => { this.widths[pane] = { px, at: Date.now() }; cx.spawn(() => this.saveWidths()); },
    });
    this.editor = new Editor({
      changed: (text, cx) => this.edited(text, cx), picture: (href) => this.pictures.get(href), paste: (cx) => this.pastePicture(cx),
      open: (p) => { openPicture(p.path).catch(() => {}); },
    }, cx);
    Editor.bind(cx);
    Picker.bind(cx);
    if (checking()) return;
    cx.spawn(async (cx) => {
      await makeFolder(this.dir).catch(() => {});
      await this.pictures.start().catch(() => {});
      await this.readAll();
      this.ready = true;
      cx.notify();
    });
    cx.timer.every(LOOK_MS, (cx) => this.look(cx));
    cx.timer.every(WIDTH_MS, () => { if (this.ready) this.width.follow(); });
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle-view" && this.file) this.setView(this.view === "note" ? "source" : "note", cx);
        if (command === "focus") { if (this.picker) this.picker.input.focus(); else if (this.file) this.editor.toEnd(cx); }
        cx.notify();
      }
    });
  }

  async close() {
    if (this.menu) return;
    this.width.flush();
    await this.saveWidths();
    await Promise.all([...[...this.files.values()].map((f) => f.save()), this.pictures.close()]);
  }

  // ---- what the mod remembers ----

  async readAll() {
    this.state = st.readState(await readTextFile(`${this.dir}/state.json`).catch(() => null), appHome());
    try { this.seen = JSON.parse(await readTextFile(`${this.dir}/changes.json`) ?? "{}") ?? {}; } catch { this.seen = {}; }
  }

  // Changes state.json. The file is read again first, because a person can edit it too.
  async remember(change) {
    const path = `${this.dir}/state.json`;
    for (let tries = 0; tries < 5; tries++) {
      const old = await readTextFile(path).catch(() => null);
      // A typing mistake by hand: keep that text beside the new file.
      if (st.broken(old)) {
        try { await writeTextFile(`${path}.broken`, old, await readTextFile(`${path}.broken`)); } catch (e) { this.trouble = `${path} has a mistake in it, and a copy cannot be made. ${e?.message ?? e}`; return; }
      }
      const state = st.readState(old, appHome());
      change(state);
      const live = terminals().map((t) => t.address);
      if (live.length) st.prune(state, live, Date.now());
      this.state = state;
      const text = st.writeState(state);
      try {
        if (text !== old) await writeTextFile(path, text, old);
        this.trouble = null;
        return;
      } catch (e) { this.trouble = `Cannot save ${path}. ${e?.message ?? e}`; }
    }
  }

  // `widths` holds what is not in state.json yet.
  async saveWidths() {
    const now = { ...this.widths };
    if (!Object.keys(now).length) return;
    await this.remember((s) => Object.assign(s.widths, now));
    for (const [pane, w] of Object.entries(now)) if (this.widths[pane] === w && !this.trouble) delete this.widths[pane];
  }

  record(path, text) {
    if (!this.seen[path]) this.setRecord(path, changes.newRecord(text));
    return this.seen[path];
  }

  setRecord(path, record) {
    this.seen[path] = { ...record, at: Date.now() };
    const old = Object.entries(this.seen).sort((a, b) => b[1].at - a[1].at).slice(NOTES_KEPT);
    for (const [key] of old) delete this.seen[key];
    this.seenDirty = true;
  }

  async saveSeen() {
    if (!this.seenDirty || this.savingSeen) return;
    this.seenDirty = false;
    this.savingSeen = true;
    const path = `${this.dir}/changes.json`;
    try { await writeTextFile(path, JSON.stringify(this.seen), await readTextFile(path)); } catch { this.seenDirty = true; }
    this.savingSeen = false;
  }

  // ---- which agent, which note ----

  look(cx) {
    if (!this.ready) return;
    const now = Date.now(), at = this.target();
    if (at && at !== this.session) this.turnTo(at, cx);
    if (this.saveAt && now >= this.saveAt) this.save(cx);
    if (now >= this.retryAt) {
      // A note that another program held for a moment, while the panel went to another note.
      this.retryAt = now + RETRY_MS;
      for (const f of this.files.values()) if (f !== this.file && f.dirty && !f.missing) cx.spawn(async (cx) => { await f.save(); this.drop(); cx.notify(); });
    }
    if (!window()?.visible) return;
    if (this.file && !this.source && now >= this.picturesAt) {
      this.picturesAt = now + PICTURES_MS;
      cx.spawn(async (cx) => { if (await this.pictures.look(this.editor.doc, st.folder(this.file.path))) cx.notify(); });
    }
    if (now >= this.readAt) {
      this.readAt = now + READ_MS;
      const file = this.file;
      if (!file && this.session) cx.spawn((cx) => this.lookForNote(cx));
      if (file) cx.spawn(async (cx) => {
        const was = `${file.missing}|${file.error?.text}|${file.raw}`;
        await file.poll();
        if (file.dirty && !this.saveAt) this.saveAt = Date.now() + SAVE_MS;
        if (was !== `${file.missing}|${file.error?.text}|${file.raw}`) cx.notify();
        await this.saveSeen();
      });
    }
  }

  // An agent without a note can make one with the skill, which writes it in state.json. The panel then opens it.
  async lookForNote(cx) {
    const { session, turn } = this, text = await readTextFile(`${this.dir}/state.json`).catch(() => null);
    const note = st.noteFor(st.readState(text, appHome()), session);
    // Not while the person types a name or answers a question.
    if (!note || turn !== this.turn || this.file || this.picker?.input.value() || this.picker?.asking) return;
    this.state = st.readState(text, appHome());
    this.closePicker(cx);
    await this.open(note, turn, cx);
  }

  // The agent in the focused pane, else the agent in the same tab, else the terminal itself.
  target() {
    const f = focused(), terminal = f?.shown ?? f?.terminal;
    if (!terminal) return null;
    const list = agents();
    return (list.find((a) => a.address === terminal) ?? list.find((a) => a.tab === f.tab))?.address ?? terminal;
  }

  name(address = this.session) {
    const a = agents().find((x) => x.address === address);
    if (!a) return this.project ? st.title(this.project) : "Terminal";
    const tab = spaces().flatMap((s) => s.tabs).find((x) => x.id === a.tab);
    const title = a.title.replace(/^[^\p{L}\p{N}]+/u, "").trim();
    return a.pane_name || (tab?.named && tab.name) || title || a.space_name;
  }

  // The main folder of the Git repository, so that all its worktrees share a note; else the folder itself.
  async projectOf(address) {
    const t = terminals().find((x) => x.address === address), cwd = t?.cwd;
    if (!cwd) return null;
    const machine = spaces().find((s) => s.id === agents().find((a) => a.address === address)?.space)?.machine ?? null;
    const key = `${machine ?? ""}|${cwd}`;
    if (!this.projects.has(key)) {
      if (this.projects.size > 100) this.projects.clear();
      let path = cwd;
      try {
        const r = await exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { cwd, on: machine, timeout: 5000 });
        const [top, common] = r.code === 0 ? r.stdout.trim().split(/\r?\n/) : [];
        if (top) path = /[\\/]\.git$/.test(common ?? "") ? common.replace(/[\\/]\.git$/, "") : top;
      } catch { /* no Git here: the folder is the project */ }
      this.projects.set(key, machine ? `${machine}:${path}` : st.slash(path));
    }
    return this.projects.get(key);
  }

  turnTo(address, cx) {
    const turn = ++this.turn;
    this.session = address;
    this.leave(cx);
    cx.spawn(async (cx) => {
      let project = await this.projectOf(address);
      // The folder of a terminal that just started is not known at once.
      for (let i = 0; !project && i < 20 && turn === this.turn; i++) {
        await new Promise((done) => cx.timer.after(LOOK_MS, done));
        project = await this.projectOf(address);
      }
      if (turn !== this.turn) return;
      this.project = project;
      const hit = st.noteFor(this.state, address);
      if (hit) {
        await this.open(hit, turn, cx);
      } else this.openPicker(false, cx);
      cx.notify();
    });
    cx.notify();
  }

  // The panel goes to another note. Text that is not saved yet is saved to the note it was typed in.
  leave(cx) {
    this.closePicker(cx);
    this.saveAt = 0;
    const file = this.file;
    if (file?.dirty) cx.spawn(async (cx) => { await file.save(); this.drop(); cx.notify(); });
    this.file = null;
    this.source?.release();
    this.source = null;
    this.view = "note";
  }

  drop() { for (const [path, f] of this.files) if (f !== this.file && !f.dirty) this.files.delete(path); }

  async open(path, turn, cx) {
    let file = this.files.get(path);
    if (!file) {
      file = new NoteFile(path, { theirs: (...a) => this.theirs(...a), saved: (f) => this.setRecord(f.path, changes.mine(this.record(f.path, f.base), f.base)) });
      this.files.set(path, file);
      await file.open();
    } else await file.poll();
    if (turn !== this.turn) return;
    if (file.raw !== null && !file.missing) {
      const seen = this.record(path, file.base);
      if (seen.text !== file.base) this.setRecord(path, changes.outside(seen, seen.text, file.base));
    }
    // It can have left the list while it was read.
    this.files.set(path, file);
    this.file = file;
    this.editor.load(file.mine);
    this.drop();
    this.readAt = Date.now() + READ_MS;
    cx.notify();
  }

  // Gives this agent a note.
  choose(path, cx, write = false) {
    const turn = ++this.turn, { session, project } = this;
    this.leave(cx);
    cx.spawn(async (cx) => {
      await this.open(st.slash(path), turn, cx);
      if (write && turn === this.turn) this.editor.go(edit.tailText(this.editor.doc), cx);
      await this.remember((s) => st.pick(s, session, project, path, Date.now()));
      cx.notify();
    });
  }

  // Moves a note to the Recycle Bin, and takes it out of the list for every agent.
  async remove(path, cx) {
    // A folder can be a link to another one, so the list can hold the same file under two paths.
    const named = (p) => st.slash(p).split("/").pop().toLowerCase(), there = async (p) => await readTextFile(p).catch(() => "") !== null;
    const same = [];
    for (const p of st.recent(this.state)) if (!st.samePath(p, path) && named(p) === named(path) && await there(p)) same.push(p);
    for (const f of [...this.files.values()].filter((f) => [path, ...same].some((p) => st.samePath(p, f.path)))) {
      await f.save();
      if (f.dirty && !f.missing) throw new Error(f.error?.text ?? "The last text is not saved yet. Try again.");
    }
    await recycle(path);
    if (await there(path)) throw new Error("The file is still there.");
    const gone = [path];
    for (const p of same) if (!await there(p)) gone.push(p);
    const isGone = (p) => gone.some((g) => st.samePath(g, p));
    if (this.file && isGone(this.file.path)) {
      this.turn++;
      this.leave(cx);
      this.openPicker(true, cx);
    }
    for (const p of [...this.files.keys()]) if (isGone(p)) this.files.delete(p);
    await this.remember((s) => st.forget(s, gone));
    for (const p of Object.keys(this.seen)) if (isGone(p)) { delete this.seen[p]; this.seenDirty = true; }
    await this.saveSeen();
  }

  // ---- pictures ----

  // A screenshot on the clipboard becomes a file in "attachments" beside the note.
  pastePicture(cx) {
    const file = this.file;
    if (!file || this.pasting) return;
    this.pasting = true;
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    const when = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
    const base = st.folder(file.path), path = `${base}/attachments/${st.title(file.path).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "note"}-${when}.png`;
    cx.spawn(async (cx) => {
      this.pictureTrouble = null;
      try {
        const found = await pastePicture(path);
        if (found && file !== this.file) this.pictureTrouble = `You went to another note. The picture is in ${found[0]}`;
        else if (found) this.addPictures(found, cx);
      } catch (e) { this.pictureTrouble = `Cannot paste the picture. ${e?.message ?? e}`; }
      this.pasting = false;
      cx.notify();
    });
  }

  addPictures(paths, cx) {
    const base = `${st.folder(this.file.path)}/`;
    const add = paths.map(st.slash).filter(isPicture).map((p) => {
      const near = p.startsWith(base);
      return markdownFor(near ? p.slice(base.length) : p, near ? "Screenshot" : p.split("/").pop());
    }).join(" ");
    if (!add) return;
    if (this.source) this.source.replace(add); else this.editor.insert(add, cx);
  }

  // ---- text ----

  edited(text, _cx) {
    if (!this.file) return;
    this.file.mine = text;
    this.saveAt = Date.now() + SAVE_MS;
  }

  save(cx) {
    this.saveAt = 0;
    const file = this.file;
    if (file?.dirty) cx.spawn(async (cx) => { await file.save(); if (file.dirty && !file.missing) this.saveAt = Date.now() + RETRY_MS; await this.saveSeen(); cx.notify(); });
  }

  theirs(file, before, after, merged) {
    const seen = this.record(file.path, before);
    this.setRecord(file.path, changes.outside(seen, seen.text, after));
    if (file !== this.file) return;
    if (this.source) {
      const old = this.source.value(), r = this.source.selected_range();
      this.source.set_value(merged);
      this.source.set_selected_range({ start: follow(old, merged, r.start), end: follow(old, merged, r.end) });
    }
    this.editor.theirs(before, after, merged);
  }

  setView(view, cx) {
    if (view === this.view || !this.file) return;
    this.view = view;
    if (this.file.dirty) this.save(cx);
    if (view === "source") {
      const t = theme();
      this.source = EditorState.new({
        language: "markdown", value: this.file.mine, line_numbers: false, folding: false, soft_wrap: true, font_size: 13, font_family: settings().font,
        syntax: { heading: t.ansi4, strong: t.foreground, emphasis: t.foreground, code: t.ansi2, quote: t.muted, list: t.ansi4, link: t.accent },
      });
      this.source.on("paste_other", (_e, cx) => this.pastePicture(cx));
      this.source.on("change", (_e, cx) => {
        const text = this.source?.value();
        if (text == null || !this.file || text === this.file.mine) return;
        this.edited(text, cx);
        cx.notify();
      });
    } else {
      this.source?.release();
      this.source = null;
      this.editor.show(this.file.mine);
      this.editor.last = { text: this.file.mine, focus: null };
    }
    cx.notify();
  }

  // ---- drawing ----

  link(id, label, act) {
    const t = theme();
    return div().id(id).flex_none().text_color(t.accent).cursor_pointer().hover((s) => s.underline()).child(label).on_click((_e, cx) => { act(cx); cx.notify(); });
  }

  top(t) {
    const tab = (view, label) => div().id(`wn-${view}`).px(9).py(3).rounded(5).cursor_pointer().text_size(12)
      .when(this.view === view, (x) => x.bg(t.raised).text_color(t.foreground)).when(this.view !== view, (x) => x.text_color(t.muted))
      .on_click((_e, cx) => this.setView(view, cx)).child(label);
    return h_flex().w_full().flex_none().items_center().gap(10).pl(14).pr(12).py(9).border_b(1).border_color(t.border)
      .child(h_flex().id("wn-pick").flex_1().min_w(0).items_center().gap(6).px(5).py(2).rounded(5).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.togglePicker(cx)).on_mouse_down("right", () => openMenu(this.file.path))
        .child(v_flex().min_w(0).child(div().truncate().text_size(13.5).font_semibold().child(st.title(this.file.path)))
          .child(div().truncate().text_size(11.5).text_color(t.muted).child(this.short(st.folder(this.file.path)))))
        .child(svg("mods/working-note/down.svg").size(14).flex_none().text_color(t.muted)))
      .child(h_flex().flex_none().p(2).gap(1).rounded(7).bg(t.surface).child(tab("note", "Note")).child(tab("source", "Markdown")));
  }

  short(path) {
    const h = st.slash(home());
    return path.toLowerCase().startsWith(`${h.toLowerCase()}/`) ? `~${path.slice(h.length)}` : path;
  }

  togglePicker(cx) {
    if (this.picker) this.closePicker(cx); else this.openPicker(true, cx);
    cx.notify();
  }

  closePicker(cx) {
    this.picker?.release(cx);
    this.picker = null;
  }

  openPicker(keyboard, cx) {
    this.closePicker(cx);
    const { session, project } = this;
    let docs = null;
    const own = () => {
      const now = this.state.sessions[session]?.note, list = st.ofProject(this.state, project);
      return now && !list.some((p) => st.samePath(p, now)) ? [now, ...list] : list;
    };
    this.picker = new Picker({
      notes: () => [...own(), ...(docs && !own().some((p) => st.samePath(p, docs)) ? [docs] : [])],
      others: () => st.recent(this.state).filter((p) => !own().some((o) => st.samePath(o, p)) && !(docs && st.samePath(p, docs))),
      user: (p) => this.userOf(p),
      name: () => this.name(),
      current: () => this.file?.path,
      short: (p) => this.short(p),
      choose: (path, cx) => this.choose(path, cx),
      create: (name, own, cx) => this.create(name, cx, own),
      remove: (path, cx) => this.remove(path, cx),
      close: (cx) => { if (this.file) this.closePicker(cx); cx.notify(); },
    }, keyboard, cx);
    // A repo can have a note ready in its docs folder.
    const ready = project && /^([A-Z]:)?\//.test(project) ? `${project}/docs/working-notes.md` : null;
    if (ready) cx.spawn(async (cx) => { if (await readTextFile(ready).catch(() => null) !== null) { docs = ready; cx.notify(); } });
  }

  // The name of another open agent that has this note.
  userOf(path) {
    const a = agents().find((x) => x.address !== this.session && st.samePath(this.state.sessions[x.address]?.note ?? "", path));
    return a ? this.name(a.address) : null;
  }

  // Makes the file. A name that the person typed opens the file when it is there already.
  // `own`: the name comes from the agent, and two agents can have the same name, so the file gets a number.
  create(name, cx, own = false) {
    let path = st.newNotePath(this.state, name);
    const { session, project, turn } = this, was = this.state.sessions[session]?.note;
    cx.spawn(async (cx) => {
      try {
        for (let n = 2; own && await readTextFile(path) !== null; n++) path = st.newNotePath(this.state, `${name} ${n}`);
        await makeFolder(st.folder(path));
        if (await readTextFile(path) === null) await writeTextFile(path, `# ${st.title(path)}\n`, null);
      } catch (e) {
        if (this.picker) this.picker.trouble = `Cannot make ${path}. ${e?.message ?? e}`;
        return cx.notify();
      }
      if (turn === this.turn) return this.choose(path, cx, true);
      // The operator went to another agent in the meantime. The note is for the agent that it was made for,
      // but not when that agent got another note since.
      await this.remember((s) => { if (s.sessions[session]?.note === was) st.pick(s, session, project, path, Date.now()); });
    });
  }

  strip(t) {
    if (this.file.raw === null) return null;
    const r = this.record(this.file.path, this.file.base);
    if (!changes.count(r)) return null;
    const path = this.file.path, items = (n) => `${n} item${n === 1 ? "" : "s"}`, { fresh, gone } = r, hidden = gone.length - GONE_SHOWN;
    const say = !gone.length ? `${items(fresh.length)} added` : fresh.length ? `${items(fresh.length)} added, ${gone.length} removed` : `${items(gone.length)} removed`;
    return v_flex().w_full().flex_none().gap(3).px(19).py(8).border_b(1).border_color(t.border).bg(t.surface).text_size(12.5)
      .child(h_flex().gap(10).child(div().flex_1().text_color(t.ansi3).child(say))
        .child(this.link("wn-seen", "Mark as seen", (cx) => { this.setRecord(path, changes.newRecord(this.file.base)); cx.spawn(() => this.saveSeen()); })))
      .children(gone.map((g, i) => [g, i]).slice(-GONE_SHOWN).reverse().map(([g, i]) =>
        h_flex().gap(10).child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(`Removed: ${g.label}`))
          .child(this.link(`wn-back-${i}`, "Restore", (cx) => this.restore(i, cx)))))
      .when(hidden > 0, (x) => x.child(div().text_color(t.muted).child(`and ${hidden} more removed`)));
  }

  restore(i, cx) {
    const path = this.file.path, done = changes.restore(this.record(path, this.file.base), i, this.file.mine);
    this.setRecord(path, { ...done.record, text: this.file.base });
    if (this.source) this.source.set_value(done.text);
    this.editor.show(done.text);
    this.editor.changed(cx);
    this.edited(done.text, cx);
  }

  message(t, text, ...links) {
    return v_flex().w_full().flex_none().gap(4).px(19).py(9).border_b(1).border_color(t.border).bg(t.surface).text_size(12.5)
      .child(div().text_color(t.ansi1).child(text)).child(h_flex().gap(14).children(links));
  }

  notices(t) {
    if (this.file.missing) {
      const never = this.file.raw === null;
      return this.message(t, never ? "There is no file at this path yet." : "This file is gone from the disk. Your text is still here.",
        this.link("wn-again", never ? "Make it" : "Make it again", (cx) => { const f = this.file; cx.spawn(async (cx) => { await makeFolder(st.folder(f.path)).catch(() => {}); await f.create(); cx.notify(); }); }),
        this.link("wn-other", "Pick another note", (cx) => this.togglePicker(cx)));
    }
    const other = [...this.files.values()].find((f) => f !== this.file && f.dirty && f.error);
    const text = this.file.error?.text ?? (other ? `${st.title(other.path)}: ${other.error.text}` : this.trouble ?? this.pictureTrouble);
    return text ? this.message(t, text) : null;
  }

  foot(t) {
    const todos = (this.source ? parse(this.file.mine) : this.editor.doc).blocks.filter((b) => b.type === "todo"), done = todos.filter((b) => b.checked).length, open = todos.length - done;
    return v_flex().w_full().flex_none().border_t(1).border_color(t.border).px(19).py(8).gap(4).text_size(11.5).text_color(t.muted)
      .when(open > FULL, (x) => x.child(div().text_color(t.ansi3).child(`${open} open items. Keep only what matters now.`)))
      .child(h_flex().gap(12).child(div().flex_1().min_w(0).truncate().child(todos.length && open <= FULL ? `${open} open` : ""))
        .when(done > 0 && this.view === "note", (x) => x.child(this.link("wn-clear", `Clear ${done} done`, (cx) => { edit.clearDone(this.editor.doc); this.editor.sync(); this.editor.changed(cx); }))));
  }

  render(_cx) {
    if (this.menu) return this.menu.render();
    const t = theme(), root = v_flex().id("working-note").key_context("WorkingNote").relative().size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground);
    if (!this.file) return this.picker ? root.child(this.picker.render(true)) : root;
    const strip = this.strip(t), notice = this.notices(t);
    if (this.picker) return root.child(this.picker.render(false));
    return root.on_drop((e, cx) => { this.addPictures(e.paths, cx); cx.notify(); }).child(this.top(t))
      .when(Boolean(notice), (x) => x.child(notice)).when(Boolean(strip), (x) => x.child(strip))
      .child(this.source ? div().flex_1().min_h(0).w_full().px(14).py(10).child(SourceView.new(this.source).size_full()) : this.editor.render(this.seen[this.file.path]?.fresh ?? []))
      .child(this.foot(t));
  }
}
