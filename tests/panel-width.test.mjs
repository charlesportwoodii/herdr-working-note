// Each Herdr pane has its own panel width.
import test from "node:test";
import assert from "node:assert/strict";
import { wait, TEA, STATE, open } from "./support/panel.mjs";

const block = () => H.layout.children[1].children[0];
async function start(px = 390, delay = 0) {
  H.asked = [];
  H.layout = { type: "row", children: [{ id: "side" }, { type: "row", children: [{ id: "working-note", size: { px } }] }] };
  H.run = async (c, a) => { if (c !== "layout.resize") return; H.asked.push(a); await wait(delay); block().size = { px: a.px }; };
  H.pane = "p1";
  return open({ [TEA]: "- a\n" }, { A: { note: TEA, project: "x" } }, "A");
}
const go = async (pane, ms = 250) => { H.pane = pane; await wait(ms); };
const stored = () => Object.fromEntries(Object.entries(JSON.parse(H.disk.get(STATE)).widths).map(([k, v]) => [k, v.px]));
test.afterEach(() => { H.layout = H.run = H.pane = null; });

test("a width that is dragged stays with its pane", async () => {
  await start(); block().size = { px: 520 }; await wait(800);
  await go("p2"); assert.equal(block().size.px, 390);
  block().size = { px: 330 }; await wait(800);
  await go("p1"); assert.equal(block().size.px, 520);
  await go("p2"); assert.equal(block().size.px, 330);
  assert.deepEqual(stored(), { p1: 520, p2: 330 });
});
test("a drag just before the switch belongs to the pane that was left", async () => {
  await start(); block().size = { px: 610 }; await wait(120);
  await go("p2"); await go("p1");
  assert.equal(block().size.px, 610);
});
test("the first pane keeps the width that the panel had", async () => {
  await start(700);
  assert.deepEqual([H.asked, stored()], [[], { p1: 700 }]);
});
test("Herdr takes the new width late: the old width is not stored for the new pane", async () => {
  await start(500, 400); await go("p2", 1200);
  assert.deepEqual(stored(), { p1: 500, p2: 390 });
});
test("a hidden panel gets the width of the pane when it is shown", async () => {
  await start(); block().size = { px: 520 }; await wait(800); await go("p2");
  block().hidden = true; await wait(150); H.pane = "p1"; await wait(150); block().hidden = false; await wait(250);
  assert.equal(block().size.px, 520);
  assert.deepEqual(stored(), { p1: 520, p2: 390 });
});
test("widths stay after a restart, also one dragged just before the close", async () => {
  const p = await start(); block().size = { px: 480 }; await wait(120); await p.close();
  assert.deepEqual(stored(), { p1: 480 });
});
