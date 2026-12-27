// Picks the note for an agent: one that was used before, a file by its path, or a new one.
import { div } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { home, pickFiles, theme } from "herdr";
import { openMenu } from "./menu.js";
import * as st from "./lib/state.js";

const SHOWN = 30;

export class Picker {
  // `on`: notes() of this project, others() of other projects, user(path) the other agent that has a note, name() for a new note, current() path, choose(path, cx), create(name, own, cx), remove(path, cx), close(cx), short(path)
  // It takes the keyboard only when the person opened it: they can be typing in a terminal.
  constructor(on, keyboard, cx) {
    this.on = on;
    this.at = 0;
    this.trouble = null;
    this.asking = null;
    this.busy = false;
    this.input = InputState.new({ placeholder: "Search, paste a path, or name a new note" });
    this.input.on("change", (_e, cx) => { this.at = 0; this.trouble = this.asking = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.asking || this.take(this.rows()[this.at], cx));
    if (!keyboard) return;
    this.input.focus();
    // The field takes the keyboard only after it is drawn.
    cx.timer.after(20, () => { if (!this.gone) this.input.focus(); });
  }

  static bind(cx) {
    cx.bind_keys(["up", "down", "escape"].map((keystroke) => ({ keystroke, action: `wn_pick_${keystroke}`, context: "WorkingNotePick > Input" })));
  }

  // The field can still be in the frame that Herdr is drawing.
  release(cx) {
    this.gone = true;
    cx.timer.after(200, () => this.input.release());
  }

  rows() {
    const text = this.input.value().trim(), words = text.toLowerCase().split(/\s+/).filter(Boolean), path = st.asPath(text, home());
    const hits = (list, group) => list.filter((p) => words.every((w) => st.slash(p).toLowerCase().includes(w))).slice(0, SHOWN)
      .map((p) => ({ group, path: p, title: st.title(p), more: this.on.short(st.folder(p)), known: true }));
    const rows = [...hits(this.on.notes(), "This project"), ...(words.length ? hits(this.on.others(), "Other projects") : [])], used = rows.map((r) => r.path);
    if (path && !used.some((p) => st.samePath(p, path))) rows.push({ group: "File on disk", path, title: st.title(path), more: this.on.short(st.folder(path)) });
    if (!path) {
      const name = text || `${this.on.name()} working note`;
      const make = { group: "New", create: name, own: !text, title: `Create "${name}"`, more: "" };
      // Enter in the panel of an agent without a note makes one. It must not give it the note of another agent.
      if (text || this.on.current()) rows.push(make); else rows.unshift(make);
    }
    return rows;
  }

  take(row, cx) {
    if (!row || this.busy) return;
    if (row.create) this.on.create(row.create, row.own, cx); else this.on.choose(row.path, cx);
  }

  // `asking` holds the note that the person must confirm.
  remove(path, cx) {
    if (this.busy) return;
    this.busy = true;
    this.trouble = null;
    cx.spawn(async (cx) => {
      try { await this.on.remove(path, cx); } catch (e) { this.trouble = `Cannot remove ${st.title(path)}. ${e?.message ?? e}`; }
      this.busy = false;
      this.asking = null;
      cx.notify();
    });
    cx.notify();
  }

  escape(cx) {
    if (this.busy) return;
    if (this.asking) { this.asking = null; cx.notify(); } else this.on.close(cx);
  }

  browse(cx) {
    cx.spawn(async (cx) => {
      const file = (await pickFiles({ prompt: "Pick a Markdown note" }))?.[0];
      if (!file || this.gone) return;
      const path = st.asPath(file, home());
      if (path) this.on.choose(path, cx); else { this.trouble = "Pick a Markdown file. Its name ends in .md."; cx.notify(); }
    });
  }

  render(empty) {
    const t = theme(), rows = this.rows(), at = Math.min(this.at, rows.length - 1);
    const move = (by) => (_e, cx) => { this.asking = null; this.at = (at + by + rows.length) % rows.length; cx.notify(); };
    return v_flex().id("wn-picker").key_context("WorkingNotePick").flex_1().min_h(0).w_full()
      .on_action("wn_pick_up", move(-1)).on_action("wn_pick_down", move(1)).on_action("wn_pick_escape", (_e, cx) => this.escape(cx))
      .child(v_flex().flex_none().gap(8).px(18).pt(16).pb(10)
        .child(h_flex().items_center().child(div().flex_1().text_size(14).font_semibold().child(empty ? "Make or pick a note for this agent" : "Change the note"))
          .when(!empty, (x) => x.child(div().id("wn-close").text_size(12.5).text_color(t.accent).cursor_pointer().hover((s) => s.underline()).child("Close").on_click((_e, cx) => this.on.close(cx)))))
        .child(div().px(10).py(6).rounded(6).border(1).border_color(t.border).bg(t.surface).child(Input.new(this.input).w_full().text_size(13.5)))
        .when(Boolean(this.trouble), (x) => x.child(div().text_size(12.5).text_color(t.ansi1).child(this.trouble))))
      .child(v_flex().id("wn-rows").flex_1().min_h(0).overflow_y_scrollbar().px(10).pb(10).children(rows.flatMap((r, i) => [
        ...(r.group !== rows[i - 1]?.group ? [div().px(9).pt(i ? 12 : 4).pb(3).text_size(12).text_color(t.muted).child(r.group)] : []),
        this.row(r, i, i === at, t),
      ])))
      .child(h_flex().flex_none().gap(8).px(19).py(9).border_t(1).border_color(t.border).text_size(12.5).text_color(t.muted)
        .child(div().flex_1().child("Or use a file from anywhere."))
        .child(div().id("wn-browse").text_color(t.accent).cursor_pointer().hover((s) => s.underline()).child("Browse").on_click((_e, cx) => this.browse(cx))));
  }

  row(r, i, chosen, t) {
    const asking = Boolean(r.path) && this.asking === r.path, title = div().flex_1().min_w(0).truncate().text_size(13.5);
    const act = (id, label, color, run) => div().id(`${id}-${i}`).flex_none().text_size(12).text_color(color).cursor_pointer().hover((s) => s.underline()).child(label).on_click((_e, cx) => { run(cx); cx.notify(); });
    const box = h_flex().w_full().flex_none().items_center().gap(10).px(9).rounded(6).when(chosen || asking, (x) => x.bg(t.raised)).when(!chosen && !asking, (x) => x.hover((s) => s.bg(t.hover)));
    const more = Boolean(r.more) && div().truncate().text_size(11.5).text_color(t.muted).child(r.more);
    // "Move to Recycle Bin" is away from where "Remove" was, so that a double click removes nothing.
    if (asking) {
      return box.id("wn-ask").on_click(() => { if (!this.gone) this.input.focus(); }).child(v_flex().flex_1().min_w(0).py(5).gap(2).child(title.child(this.busy ? `Removing "${r.title}"` : `Remove "${r.title}" for all agents?`)).when(Boolean(more), (x) => x.child(more))
        .when(!this.busy, (x) => x.child(h_flex().child(act("wn-bin", "Move to Recycle Bin", t.ansi1, (cx) => this.remove(r.path, cx))))))
        .when(!this.busy, (x) => x.child(act("wn-keep", "Keep", t.accent, () => { this.asking = null; this.input.focus(); })));
    }
    const user = r.known && this.on.user(r.path);
    const tag = r.path && st.samePath(r.path, this.on.current() ?? "") ? "Open now" : user ? `Used by ${user}` : null;
    return box.child(v_flex().id(`wn-row-${i}`).flex_1().min_w(0).py(5).cursor_pointer().on_click((_e, cx) => this.take(r, cx))
      .when(Boolean(r.path), (x) => x.on_mouse_down("right", () => openMenu(r.path)))
      .child(h_flex().gap(8).child(title.child(r.title))
        .when(Boolean(tag), (x) => x.child(div().flex_none().max_w(150).truncate().text_size(12).text_color(t.muted).child(tag))))
      .when(Boolean(more), (x) => x.child(more)))
      .when(r.known && !this.busy, (x) => x.child(act("wn-remove", "Remove", t.muted, () => { this.asking = r.path; this.trouble = null; this.input.focus(); })));
  }
}
