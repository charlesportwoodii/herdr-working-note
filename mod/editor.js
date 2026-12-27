// The formatted note: one text field for each block, and one for each table cell.
import { div, image, svg } from "gpui-kit";
import { ScrollHandle, Textarea, TextareaState, h_flex, v_flex } from "gpui-base";
import { settings, theme } from "herdr";
import * as edit from "./lib/edit.js";
import { atX, fit, widths, xAt } from "./lib/caret.js";
import { keyOf } from "./lib/changes.js";
import { diff, merge3, toLf } from "./lib/merge.js";
import { isHeading, isList, newBlock, parse, serialize, spans } from "./lib/markdown.js";
import { fitIn, linksIn } from "./lib/pictures.js";

const KEYS = {
  enter: "enter", "shift-enter": "newline", backspace: "backspace", tab: "tab", "shift-tab": "untab", escape: "escape",
  up: "up", down: "down", left: "left", right: "right", "shift-up": "lineup", "shift-down": "linedown",
};
const COMMANDS = { b: "bold", i: "italic", e: "code", enter: "tick", z: "undo", "shift-z": "redo", y: "redo", v: "paste", a: "all" };
const ACTIONS = [...new Set([...Object.values(KEYS), ...Object.values(COMMANDS)])];
const UNDO_STEPS = 100;
const PAUSE_MS = 700;
const BODY = 14;
const LINE = 1.5;
const STEP = 22;
const TALLEST = 300;
const CALLS = { warning: "ansi3", caution: "ansi1", danger: "ansi1", error: "ansi1", bug: "ansi1", tip: "ansi2", success: "ansi2", question: "ansi5" };

const keyFor = (c) => (c.row == null ? c.id : `${c.id}:${c.row}:${c.col}`);
const look = (type) => ({ h1: [20, 1.3], h2: [16.5, 1.35] }[type] ?? (isHeading(type) ? [BODY + 0.5, 1.4] : type === "code" || type === "raw" ? [12.5, 1.55] : [BODY, LINE]));

export class Editor {
  // `on.changed(text, cx)` runs after each change that the operator makes. `on.picture(href)` gives a picture to draw,
  // `on.open(picture)` shows it full size, and `on.paste(cx)` runs when a paste found no text.
  constructor(on, cx) {
    this.on = on;
    this.doc = edit.ensureText(parse(""));
    this.fields = new Map();
    this.sizes = new Map();
    this.focus = null;
    this.lines = null;
    this.drag = null;
    this.press = 0;
    this.width = 390;
    this.scroll = ScrollHandle.new();
    this.linesFocus = cx.focus_handle();
    this.forget();
    this.sync();
  }

  static bind(cx) {
    const both = (key, action) => ["ctrl", "cmd"].map((m) => ({ keystroke: `${m}-${key}`, action, context: "WorkingNoteText > Input" }));
    cx.bind_keys([
      ...Object.entries(KEYS).map(([keystroke, a]) => ({ keystroke, action: `wn_${a}`, context: "WorkingNoteText > Input" })),
      ...Object.entries(COMMANDS).flatMap(([key, a]) => both(key, `wn_${a}`)),
    ]);
  }

  text() { return serialize(this.doc); }
  block(id) { return this.doc.blocks.find((b) => b.id === id); }
  index(id) { return this.doc.blocks.findIndex((b) => b.id === id); }
  textOf(c) { const b = this.block(c.id); return c.row == null ? b?.text : b?.rows[c.row]?.cells[c.col]; }

  forget() {
    this.past = [];
    this.future = [];
    this.last = { text: this.text(), focus: null };
    this.changedAt = 0;
  }

  // ---- fields ----

  cursors(b) {
    if (b.type === "hr") return [];
    if (b.type !== "table") return [{ id: b.id }];
    return b.rows.flatMap((r, row) => r.cells.map((_, col) => ({ id: b.id, row, col })));
  }

  // Makes a field for each new block and frees the fields of blocks that are gone.
  sync() {
    const live = new Set();
    for (const b of this.doc.blocks) for (const c of this.cursors(b)) {
      const key = keyFor(c), text = this.textOf(c);
      live.add(key);
      let st = this.fields.get(key);
      if (!st) {
        st = TextareaState.new({ value: "" });
        st.set_auto_grow(1, 200);
        this.fields.set(key, st);
        this.fill(st, b, text, this.focus && keyFor(this.focus) === key ? this.focus.at : -1);
        st.on("change", (_e, cx) => this.typed(c, cx));
        st.on("focus", (_e, cx) => { this.focus = { ...c }; this.lines = null; cx.notify(); });
        st.on("blur", (_e, cx) => { this.pieces(c); if (this.focus && keyFor(this.focus) === key) this.focus = null; cx.notify(); });
      } else if (c.row != null && st.value().trim() === text.trim()) {
        // The file does not hold the spaces round a cell, and the operator can be typing one.
        continue;
      } else if (st.value() !== text) this.fill(st, b, text, st.selected_range().start);
    }
    for (const [key, st] of this.fields) if (!live.has(key)) { this.fields.delete(key); this.sizes.delete(key); st.release(); }
  }

  release() {
    for (const st of this.fields.values()) st.release();
    this.fields.clear();
    this.scroll.release();
  }

  found(b, text, caret) { return b.type === "code" || b.type === "raw" ? [] : spans(text, caret); }

  // Puts text in a field, with its formatted pieces. The piece that holds the cursor shows its marks.
  fill(st, b, text, caret = -1) {
    const tokens = this.found(b, text, caret).map((s) => ({
      range: { start: s.start, end: s.end },
      token: { id: `${s.kind}|${s.start}|${s.end}`, text: text.slice(s.start, s.end), label: s.label },
    }));
    st.set_value(tokens.length ? { text, tokens } : text);
    // The cursor can come from a longer text.
    const at = Math.min(caret, text.length);
    if (at >= 0) st.set_selected_range({ start: at, end: at });
  }

  // Closes pieces that the cursor left, and opens the one it is in.
  pieces(c, caret = -1) {
    const st = this.fields.get(keyFor(c)), b = this.block(c.id);
    if (!st || !b) return;
    const text = st.value(), want = this.found(b, text, caret), have = st.tokens();
    if (want.length === have.length && want.every((s, i) => s.start === have[i].range.start && s.end === have[i].range.end)) return;
    this.fill(st, b, text, caret);
  }

  // Moves the cursor. A field made in this turn takes the keyboard only after it is drawn, so ask again then.
  go(c, cx) {
    if (!c) return;
    const b = this.block(c.id);
    if (!b || b.type === "hr") return;
    if (b.type === "table" && c.row == null) c = { ...c, row: 0, col: 0 };
    this.sync();
    this.lines = null;
    const text = this.textOf(c), key = keyFor(c), at = Math.max(0, Math.min(c.at ?? text.length, text.length)), st = this.fields.get(key);
    if (!st) return;
    const place = () => { this.focus = { ...c, at }; st.focus(); this.pieces(c, at); st.set_selected_range({ start: at, end: at }); };
    place();
    this.scroll.scroll_to_item(this.index(c.id));
    this.asked = key;
    cx.timer.after(20, (cx) => {
      if (this.asked !== key || this.fields.get(key) !== st || st.value() !== text) return;
      place();
      cx.notify();
    });
    cx.notify();
  }

  toEnd(cx) {
    const last = this.doc.blocks.flatMap((b) => this.cursors(b)).at(-1);
    this.go(last ?? edit.tailText(this.doc), cx);
  }

  // ---- changes ----

  // Writes the change down. `step` starts a new undo step; typing without a pause is one step.
  changed(cx, step = true) {
    const text = this.text(), now = Date.now();
    if (text === this.last.text) return cx.notify();
    if (step || now - this.changedAt > PAUSE_MS) {
      this.past.push(this.last);
      if (this.past.length > UNDO_STEPS) this.past.shift();
    }
    this.changedAt = step ? 0 : now;
    this.future = [];
    this.last = { text, focus: this.place() };
    this.on.changed(text, cx);
    cx.notify();
  }

  place() {
    if (!this.focus) return null;
    const st = this.fields.get(keyFor(this.focus)), index = this.index(this.focus.id);
    return index < 0 ? null : { index, row: this.focus.row, col: this.focus.col, at: st?.selected_range().start ?? 0 };
  }

  undo(from, to, cx) {
    const step = this[from].pop();
    if (!step) return;
    this[to].push(this.last);
    this.last = step;
    this.changedAt = 0;
    this.show(step.text);
    const p = step.focus, b = p && this.doc.blocks[Math.min(p.index, this.doc.blocks.length - 1)];
    this.on.changed(step.text, cx);
    if (b) this.go({ id: b.id, at: p.at, ...(b.type === "table" ? { row: Math.min(p.row ?? 0, b.rows.length - 1), col: p.col ?? 0 } : {}) }, cx);
    cx.notify();
  }

  // Shows other text. Blocks that are the same keep their fields, so the cursor stays where it is.
  show(text) {
    const old = this.doc.blocks, doc = edit.ensureText(parse(text));
    const sign = (b) => `${b.type}|${b.type === "table" ? b.rows.map((r) => r.cells.map((c) => c.trim()).join("|")).join("\n") : keyOf(b)}`;
    const a = old.map(sign), n = doc.blocks.map(sign), ids = new Map();
    let i = 0, j = 0;
    const same = (to) => { while (i < to) ids.set(doc.blocks[j++].id, old[i++].id); };
    for (const h of diff(a, n)) {
      same(h.a0);
      // A block that changed keeps its field too when it is the same kind, for example the line being typed.
      const left = old.slice(h.a0, h.a1);
      for (let k = h.b0; k < h.b1; k++) {
        const hit = left.findIndex((b) => b.id === this.focus?.id && b.type === doc.blocks[k].type && (b.type === "table" ? b.rows[0].cells.length === doc.blocks[k].rows[0].cells.length : doc.blocks[k].text.startsWith(b.text.slice(0, 3))));
        if (hit >= 0) ids.set(doc.blocks[k].id, left.splice(hit, 1)[0].id);
      }
      i = h.a1; j = h.b1;
    }
    same(old.length);
    for (const b of doc.blocks) {
      b.adj = ids.get(b.adj) ?? b.adj;
      b.id = ids.get(b.id) ?? b.id;
    }
    // An empty line is not in the file. Keep it while the cursor is in it.
    const f = this.focus && old.findIndex((b) => b.id === this.focus.id), empty = old[f];
    if (empty?.type === "p" && !empty.text && !doc.blocks.some((b) => b.id === empty.id)) {
      let at = -1;
      for (let k = f - 1; k >= 0 && at < 0; k--) at = doc.blocks.findIndex((b) => b.id === old[k].id);
      if (doc.blocks.length === 1 && !doc.blocks[0].text && doc.blocks[0].type === "p") doc.blocks.length = 0;
      doc.blocks.splice(at + 1, 0, newBlock("p", "", { id: empty.id, gap: [""] }));
    }
    this.doc = doc;
    this.lines = null;
    this.sync();
  }

  // The other side changed the note. Undo steps take the change in too, so undo never removes their work.
  theirs(before, after, merged) {
    for (const step of [...this.past, ...this.future]) step.text = merge3(before, step.text, after);
    this.show(merged);
    this.last = { text: merged, focus: this.place() };
  }

  load(text) {
    this.focus = null;
    this.doc = edit.ensureText(parse(text));
    this.sync();
    this.forget();
  }

  typed(c, cx) {
    const st = this.fields.get(keyFor(c)), b = this.block(c.id);
    if (!st || !b) return;
    const text = st.value(), caret = st.selected_range().start;
    if (text === this.textOf(c)) return;
    if (c.row != null) {
      edit.setCell(this.doc, c.id, c.row, c.col, text);
      if (this.textOf(c) !== text) this.fill(st, b, this.textOf(c), Math.min(this.textOf(c).length, caret + this.textOf(c).length - text.length));
      else this.pieces(c, caret);
      return this.changed(cx, false);
    }
    const moved = edit.typed(this.doc, c.id, text, caret);
    if (moved) { this.go(moved, cx); return this.changed(cx); }
    this.pieces(c, caret);
    this.changed(cx, false);
  }

  after(cursor, cx) {
    if (!cursor) return false;
    this.go(cursor, cx);
    this.changed(cx);
    return true;
  }

  // ---- keys ----

  act(name, c, cx) {
    const st = this.fields.get(keyFor(c)), b = this.block(c.id);
    if (!st || !b) return;
    const { start, end } = st.selected_range(), text = st.value(), cell = c.row != null;
    switch (name) {
      case "enter": return this.after(cell ? edit.belowCell(this.doc, c.id, c.row, c.col) : edit.enter(this.doc, c.id, start, end), cx);
      case "newline": return cell || isHeading(b.type) ? null : st.replace("\n");
      case "backspace": return this.erase(c, st, b, cx);
      case "tab":
      case "untab": {
        const by = name === "tab" ? 1 : -1;
        if (cell) return this.after(edit.nextCell(this.doc, c.id, c.row, c.col, by), cx);
        if (b.type === "code" && by > 0) return st.replace("  ");
        const at = st.selected_range().start;
        return edit.indent(this.doc, c.id, by) && this.after({ id: c.id, at }, cx);
      }
      case "escape": st.blur(); return cx.notify();
      case "left":
      case "right": return this.across(c, st, name === "left" ? -1 : 1, cx);
      case "up":
      case "down": return this.updown(c, st, name === "up" ? -1 : 1, cx);
      case "lineup":
      case "linedown": return this.select(this.index(c.id), this.index(c.id) + (name === "lineup" ? -1 : 1), cx);
      case "all":
        if (text && (start > 0 || end < text.length)) return st.set_selected_range({ start: 0, end: text.length });
        return this.select(0, this.doc.blocks.length - 1, cx);
      case "bold":
      case "italic":
      case "code": {
        if (b.type === "code" || b.type === "raw") return;
        const next = edit.format(text, start, end, name);
        if (!next) return;
        if (cell) edit.setCell(this.doc, c.id, c.row, c.col, next.text); else edit.typed(this.doc, c.id, next.text, 0);
        // With a selection the new piece closes at once. Without one the cursor goes between the marks.
        const caret = start === end ? next.start : Math.min(next.text.length, next.end + (next.text.length > text.length ? { bold: 2, italic: 1, code: 1 }[name] : 0));
        this.go({ ...c, at: caret }, cx);
        return this.changed(cx);
      }
      case "tick": return edit.tick(this.doc, c.id) && this.changed(cx);
      case "undo": return this.undo("past", "future", cx);
      case "redo": return this.undo("future", "past", cx);
      case "paste": {
        const clip = cx.read_from_clipboard();
        if (!clip) return this.on.paste(cx);
        const add = toLf(clip).replace(/\r/g, "\n");
        if (!cell && this.after(edit.pasteMarkdown(this.doc, c.id, start, end, add), cx)) return;
        return st.replace(cell || isHeading(b.type) ? add.trim().replace(/\s*\n\s*/g, " ") : add);
      }
    }
  }

  // Puts one line of text at the cursor, or below the note when no text has the cursor.
  insert(add, cx) {
    let c = this.focus, b = c && this.block(c.id);
    if (!b || b.type === "code" || b.type === "raw") { c = edit.tailText(this.doc, b?.id); b = this.block(c.id); this.sync(); }
    const st = this.fields.get(keyFor(c)), text = this.textOf(c), r = st?.selected_range() ?? { start: text.length, end: text.length };
    const before = text.slice(0, r.start), after = text.slice(r.end), gap = (s) => (s && !/\s/.test(s) ? " " : "");
    const head = before + gap(before.at(-1)) + add, next = head + gap(after[0]) + after;
    if (c.row == null) edit.typed(this.doc, c.id, next, 0); else edit.setCell(this.doc, c.id, c.row, c.col, next);
    this.go({ ...c, at: head.length }, cx);
    this.changed(cx);
  }

  erase(c, st, b, cx) {
    const { start, end } = st.selected_range(), text = st.value();
    if (start !== end) return st.replace("");
    if (!start) {
      if (c.row == null) return this.after(edit.backspace(this.doc, c.id), cx);
      return this.after(edit.removeRow(this.doc, c.id, c.row) ?? null, cx);
    }
    // A closed piece opens and loses its last character, so its text is not deleted as a whole.
    const piece = this.found(b, text, -1).find((s) => s.end === start);
    if (piece) {
      const mark = text[piece.end - 1] === ")" ? text.lastIndexOf("](", piece.end) : piece.end - (/^(\*\*|__|~~|\[\[)/.test(text.slice(piece.start)) ? 2 : /^`+/.exec(text.slice(piece.start))?.[0].length ?? 1);
      if (mark - 1 > piece.start) return this.put(c, text.slice(0, mark - 1) + text.slice(mark), mark - 1, cx);
    }
    const size = start > 1 && /[\udc00-\udfff]/.test(text[start - 1]) ? 2 : 1;
    st.set_selected_range({ start: start - size, end: start });
    st.replace("");
  }

  put(c, text, at, cx) {
    if (c.row != null) edit.setCell(this.doc, c.id, c.row, c.col, text); else edit.typed(this.doc, c.id, text, 0);
    this.go({ ...c, at }, cx);
    this.changed(cx, false);
  }

  // The next field in reading order.
  near(c, by) {
    const all = this.doc.blocks.flatMap((b) => this.cursors(b)), n = all.findIndex((x) => keyFor(x) === keyFor(c));
    return all[n + by] ?? null;
  }

  across(c, st, by, cx) {
    const { start, end } = st.selected_range(), text = st.value();
    if (start === end && (by < 0 ? !start : end === text.length)) {
      const next = this.near(c, by);
      return next && this.go({ ...next, at: by < 0 ? this.textOf(next).length : 0 }, cx);
    }
    let at = start !== end ? (by < 0 ? start : end) : start + by;
    if (start === end && /[\udc00-\udfff]/.test(text[by < 0 ? at : at] ?? "")) at += by;
    this.pieces(c, at);
    st.set_selected_range({ start: at, end: at });
    cx.notify();
  }

  measure(c) {
    const b = this.block(c.id), text = this.textOf(c), [size, line] = look(b.type), box = this.sizes.get(keyFor(c));
    const w = widths(text, this.fields.get(keyFor(c)).tokens().map((t) => ({ ...t.range, label: t.token.label, kind: t.token.id.split("|")[0] })), b.type === "code" || b.type === "raw");
    const count = Math.max(1, Math.round((box?.height ?? 0) / (size * line)));
    return { w, lines: fit(text, w, (box?.width ?? 300) / size, count) };
  }

  updown(c, st, by, cx) {
    const { start, end } = st.selected_range(), { w, lines } = this.measure(c), { line, x } = xAt(lines, w, by < 0 ? start : end);
    if (lines[line + by]) {
      const at = atX(lines[line + by], w, x);
      this.pieces(c, at);
      st.set_selected_range({ start: at, end: at });
      return cx.notify();
    }
    let next = null;
    if (c.row != null) {
      const row = c.row + by, b = this.block(c.id);
      if (b.rows[row]) next = { id: c.id, row, col: c.col };
    }
    if (!next) {
      for (let k = this.index(c.id) + by; this.doc.blocks[k]; k += by) {
        const list = this.cursors(this.doc.blocks[k]);
        if (list.length) { next = by < 0 ? list[list[0].row == null ? 0 : (this.doc.blocks[k].rows.length - 1) * this.doc.blocks[k].rows[0].cells.length] : list[0]; break; }
      }
    }
    if (!next) { const at = by < 0 ? 0 : st.value().length; return st.set_selected_range({ start: at, end: at }); }
    const m = this.measure(next);
    this.go({ ...next, at: atX(m.lines[by < 0 ? m.lines.length - 1 : 0], m.w, x) }, cx);
  }

  // ---- whole lines ----

  select(a, h, cx) {
    this.lines = { a, h: Math.max(0, Math.min(this.doc.blocks.length - 1, h)) };
    this.focus = null;
    this.linesFocus.focus();
    cx.notify();
  }

  range() { return [Math.min(this.lines.a, this.lines.h), Math.max(this.lines.a, this.lines.h)]; }

  linesKey(e, cx) {
    if (!this.lines) return;
    const [from, to] = this.range(), command = e.modifiers.control || e.modifiers.platform, key = e.key.toLowerCase();
    const chosen = () => serialize({ blocks: this.doc.blocks.slice(from, to + 1).map((b, i) => (i ? b : { ...b, gap: [] })), tail: [], unit: this.doc.unit });
    cx.stop_propagation();
    if (command && (key === "c" || key === "x")) {
      cx.write_to_clipboard(chosen());
      if (key === "x") this.after(edit.removeBlocks(this.doc, from, to), cx);
    } else if (command && key === "a") this.select(0, this.doc.blocks.length - 1, cx);
    else if (command && key === "z") this.undo(e.modifiers.shift ? "future" : "past", e.modifiers.shift ? "past" : "future", cx);
    else if (command && key === "y") this.undo("future", "past", cx);
    else if (command && key === "v") {
      const clip = toLf(cx.read_from_clipboard() ?? "");
      if (!clip) return;
      const cursor = edit.removeBlocks(this.doc, from, to);
      const line = newBlock("p", "", { gap: [""] });
      this.doc.blocks.splice(this.doc.blocks.length === 1 && !this.doc.blocks[0].text ? 0 : from, this.doc.blocks.length === 1 && !this.doc.blocks[0].text ? 1 : 0, line);
      this.after(edit.pasteMarkdown(this.doc, line.id, 0, 0, clip.includes("\n") ? clip : `${clip}\n`) ?? cursor, cx);
    } else if (key === "backspace" || key === "delete") this.after(edit.removeBlocks(this.doc, from, to), cx);
    else if (key === "escape") { this.lines = null; cx.notify(); }
    else if (e.modifiers.shift && (key === "up" || key === "down")) this.select(this.lines.a, this.lines.h + (key === "up" ? -1 : 1), cx);
    else if (["up", "left", "down", "right", "enter"].includes(key)) {
      const b = this.doc.blocks[key === "up" || key === "left" ? from : to], list = this.cursors(b);
      this.lines = null;
      if (list.length) this.go({ ...list[0], at: key === "up" || key === "left" ? 0 : undefined }, cx); else cx.notify();
    } else if (e.key_char && !command) {
      edit.removeBlocks(this.doc, from, to);
      const line = newBlock("p", e.key_char, { gap: from ? [""] : [] });
      if (this.doc.blocks.length === 1 && !this.doc.blocks[0].text && this.doc.blocks[0].type === "p") this.doc.blocks.length = 0;
      this.doc.blocks.splice(from, 0, line);
      this.after({ id: line.id, at: line.text.length }, cx);
    }
  }

  // ---- drawing ----

  piece(ctx, size, line, color, t) {
    const [kind] = ctx.token.id.split("|"), base = div().text_size(size).line_height(`${ctx.line_height}px`).text_color(color);
    const label = ctx.token.label;
    if (kind === "bold") return base.font_bold().child(label);
    if (kind === "italic") return base.italic().child(label);
    if (kind === "strike") return base.text_color(t.muted).line_through().child(label);
    if (kind === "code") return h_flex().items_center().h(`${ctx.line_height}px`).child(div().px(4).rounded(4).bg(t.raised).font_family(settings().font ?? "JetBrains Mono").text_size(size - 1.5).line_height(1.35).text_color(color).child(label));
    return base.text_color(t.accent).underline().child(label);
  }

  field(c, b, color, bold = false) {
    const t = theme(), key = keyFor(c), st = this.fields.get(key), [size, line] = look(b.type), mono = b.type === "code" || b.type === "raw";
    if (!st) return div();
    let el = div().id(`f-${key}`).key_context("WorkingNoteText").w_full().min_w(0);
    for (const a of ACTIONS) el = el.on_action(`wn_${a}`, (_e, cx) => this.act(a, c, cx));
    return el
      .on_size_change((box, cx) => {
        const zoom = settings().zoom ?? 1, was = this.sizes.get(key), now = { width: box.width / zoom, height: box.height / zoom };
        this.sizes.set(key, now);
        // A field wraps its text again only when wrapping is switched off and on.
        if (!was || Math.abs(was.width - now.width) > 0.5) { st.set_soft_wrap(false); st.set_soft_wrap(true); cx.notify(); }
      })
      .on_mouse_down("left", (e) => { this.press = e.position.x; })
      .on_mouse_up("left", (_e, cx) => cx.timer.after(20, (cx) => {
        if (this.fields.get(key) !== st || this.lines) return;
        const r = st.selected_range();
        if (r.start === r.end) { this.pieces(c, r.start); cx.notify(); }
      }))
      .child(Textarea.new(st).w_full().text_size(size).line_height(line).text_color(color)
        .when(bold, (x) => x.font_semibold())
        .when(mono, (x) => x.font_family(settings().font ?? "JetBrains Mono"))
        .token((ctx) => this.piece(ctx, size, line, color, t))
        .on_token_click((e, cx) => this.open(c, e, cx)));
  }

  // A click on a formatted piece opens it, with the cursor where the click was. Ctrl+click follows a web link.
  open(c, e, cx) {
    const text = e.token.text, href = spans(text)[0]?.href;
    if ((e.modifiers.control || e.modifiers.platform) && /^https?:\/\//.test(href ?? "")) return cx.open_url(href);
    const label = e.token.label ?? "", from = Math.max(0, text.indexOf(label));
    const part = Math.max(0, Math.min(1, (this.press - e.bounds.x) / Math.max(1, e.bounds.width)));
    const at = e.range.start + Math.max(1, from + Math.round(part * label.length));
    cx.timer.after(1, (cx) => this.go({ ...c, at }, cx));
  }

  picture(b, href, n, t) {
    const p = this.on.picture(href);
    if (!p) return null;
    if (!p.file) return div().text_size(11.5).text_color(t.muted).child(p.path ? `${p.why}: ${p.path}` : `${p.why}.`);
    const { w, h } = fitIn(p.size, Math.max(60, this.width - 40 - b.level * STEP - (isList(b.type) ? 24 : 0)), TALLEST);
    return div().id(`i-${b.id}-${n}`).w(w).h(h).flex_none().rounded(5).overflow_hidden().border(1).border_color(t.border).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => this.on.open(p))
      .child(image(p.asset).w(w).h(h));
  }

  row(b, i, t, fresh) {
    const above = this.doc.blocks[i - 1], tight = above && isList(above.type) && isList(b.type) && !b.gap.length;
    const chosen = this.lines && i >= this.range()[0] && i <= this.range()[1];
    const top = !above ? 0 : tight ? 3 : isHeading(b.type) ? 16 : isHeading(above.type) ? 6 : 10;
    const body = () => {
      const c = { id: b.id };
      switch (b.type) {
        case "hr": return div().py(6).child(div().h(1).bg(t.border));
        case "todo": return h_flex().items_start().gap(9)
          .child(div().id(`t-${b.id}`).mt(3).size(15).flex_none().rounded(4).border(1).cursor_pointer()
            .border_color(b.checked ? t.accent : t.muted).when(b.checked, (x) => x.bg(t.accent))
            .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); edit.tick(this.doc, b.id); this.changed(cx); })
            .when(b.checked, (x) => x.child(svg("mods/working-note/check.svg").size(13).text_color(t.accent_foreground))))
          .child(div().flex_1().min_w(0).child(this.field(c, b, b.checked ? t.muted : t.foreground)));
        case "ul": return h_flex().items_start().gap(9)
          .child(h_flex().w(15).h(21).flex_none().items_center().justify_center().child(div().size(5).rounded(3).bg(t.muted)))
          .child(div().flex_1().min_w(0).child(this.field(c, b, t.foreground)));
        case "ol": return h_flex().items_start().gap(7)
          .child(div().min_w(17).flex_none().text_size(BODY).line_height(LINE).text_color(t.muted).text_right().child(b.marker))
          .child(div().flex_1().min_w(0).child(this.field(c, b, t.foreground)));
        case "quote": {
          const color = b.call ? t[CALLS[b.call.toLowerCase()] ?? "accent"] : t.border;
          return h_flex().w_full().items_stretch().rounded(5).overflow_hidden().when(Boolean(b.call), (x) => x.bg(t.surface))
            .child(div().w(3).flex_none().bg(color))
            .child(v_flex().flex_1().min_w(0).px(11).py(b.call ? 8 : 1)
              .when(Boolean(b.call), (x) => x.child(div().text_size(11.5).font_semibold().text_color(color).child(b.call[0].toUpperCase() + b.call.slice(1).toLowerCase())))
              .child(this.field(c, b, b.call ? t.foreground : t.muted)));
        }
        case "code":
        case "raw": return v_flex().w_full().px(11).py(8).rounded(5).bg(t.surface).border(1).border_color(t.border).child(this.field(c, b, b.type === "raw" ? t.muted : t.foreground));
        case "table": return v_flex().w_full().rounded(5).border(1).border_color(t.border).overflow_hidden().children(b.rows.map((r, row) =>
          h_flex().w_full().items_stretch().when(row > 0, (x) => x.border_t(1).border_color(t.border)).when(row === 0, (x) => x.bg(t.surface))
            .children(r.cells.map((_, col) => div().flex_1().min_w(0).px(9).py(5).when(col > 0, (x) => x.border_l(1).border_color(t.border))
              .child(this.field({ id: b.id, row, col }, b, t.foreground, row === 0))))));
        default: return this.field(c, b, t.foreground, isHeading(b.type));
      }
    };
    const shots = linksIn(b).map((href, n) => this.picture(b, href, n, t)).filter(Boolean);
    const only = this.doc.blocks.length === 1 && b.type === "p" && !b.text;
    return div().id(`r-${b.id}`).relative().w_full().flex_none().pt(top).pl(b.level * STEP)
      .when(Boolean(chosen), (x) => x.bg(t.selection))
      .on_mouse_down("left", (_e, cx) => { this.drag = i; if (this.lines) { this.lines = null; cx.notify(); } })
      .on_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") { this.drag = null; return; }
        if (this.drag != null && (this.drag !== i || this.lines) && this.lines?.h !== i) this.select(this.drag, i, cx);
      })
      .when(fresh, (x) => x.child(div().absolute().left(-11).top(top + 1).bottom(1).w(3).rounded(2).bg(t.ansi3)))
      .child(body())
      .when(shots.length > 0, (x) => x.child(v_flex().w_full().items_start().gap(6).pt(5).pb(3).pl(isList(b.type) ? 24 : 0).children(shots)))
      .when(only, (x) => x.child(div().absolute().left(1).top(0).text_size(BODY).line_height(LINE).text_color(t.dim).child("Write here. Type [] and a space for a checkbox.")));
  }

  render(fresh) {
    const t = theme(), marks = new Set(fresh);
    return v_flex().id("wn-note").on_size_change((box, cx) => { const w = box.width / (settings().zoom ?? 1); if (Math.abs(w - this.width) > 0.5) { this.width = w; cx.notify(); } }).flex_1().min_h(0).w_full().overflow_y_scrollbar().track_scroll(this.scroll).px(18).pt(14)
      .track_focus(this.linesFocus).on_key_down((e, cx) => this.linesKey(e, cx))
      .children(this.doc.blocks.map((b, i) => this.row(b, i, t, marks.has(keyOf(b)))))
      .child(div().id("wn-rest").flex_1().min_h(90).w_full().on_mouse_down("left", (_e, cx) => { this.go(edit.tailText(this.doc), cx); }));
  }
}
