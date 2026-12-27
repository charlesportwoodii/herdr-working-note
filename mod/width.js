// The panel is one block in the window, with one width. This gives each Herdr pane its own: it sets the width when the
// person goes to another pane, and keeps the width that they drag it to.
import { focused, layout, run } from "herdr";

const ID = "working-note";
const FIRST = 390;
const KEEP_MS = 500;
const WAIT_MS = 1000;

const find = (node) => (node?.id === ID ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c), null));

export class Width {
  // `on`: widths() that are stored, keep(pane, px) stores one
  constructor(on) {
    this.on = on;
    this.pane = this.px = this.asked = this.keepAt = null;
  }

  follow(now = Date.now()) {
    const block = find(layout()), px = block?.size?.px, pane = focused()?.pane ?? this.pane;
    if (!px || block.hidden || !pane) { this.flush(); this.pane = null; return; }
    // Herdr can need a moment to take a new width. That is not a person who drags.
    if (this.asked) {
      if (px === this.asked.px || now >= this.asked.until) { this.asked = null; this.px = px; }
    } else if (this.pane && px !== this.px) {
      this.px = px;
      this.keepAt = now + KEEP_MS;
    }
    if (pane !== this.pane) {
      this.flush();
      this.pane = pane;
      const all = this.on.widths(), want = all[pane]?.px ?? (Object.keys(all).length ? FIRST : px);
      // The first pane of all keeps the width that the panel has now.
      if (!all[pane]) this.on.keep(pane, want);
      this.px = want;
      this.asked = null;
      if (want !== px) {
        this.asked = { px: want, until: now + WAIT_MS };
        try { Promise.resolve(run("layout.resize", { id: ID, px: want })).catch(() => {}); } catch { /* a layout can lock the width */ }
      }
    } else if (this.keepAt && now >= this.keepAt) this.flush();
  }

  flush() {
    if (this.keepAt && this.pane) this.on.keep(this.pane, this.px);
    this.keepAt = null;
  }
}
