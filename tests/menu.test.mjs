import test from "node:test";
import assert from "node:assert/strict";
import { wait, Panel, TEA, STATE, cx, open } from "./support/panel.mjs";

test("the menu copies the full path and closes; it does not act as a second panel", async () => {
  await open({ [TEA]: "- a\n" }, { A: { note: TEA, project: "x" } }, "A");
  const before = H.disk.get(STATE);
  H.props = { menu: { path: TEA }, overlay: "o7" };
  const p = new Panel(); p.init({}, cx); await wait(300);
  p.menu.copy({ write_to_clipboard: (text) => { H.clip = text; } });
  await p.close(); H.props = null;
  assert.deepEqual([H.clip, H.closed, p.ready, H.disk.get(STATE)], ["C:/n/Tea.md", "o7", undefined, before]);
});
