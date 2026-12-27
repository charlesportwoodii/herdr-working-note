import test from "node:test";
import assert from "node:assert/strict";
import { ID, addKeys, addToLayout, find, removeFromLayout, removeKeys } from "../tools/install.mjs";

const block = (id) => ({ id, type: "block", content: { mod: id } });
const LAYOUT = { id: "root", type: "row", children: [block("sidebar"), { id: "work", type: "column", children: [{ id: "sheet", type: "row", children: [block("main"), block("panel")] }, block("status")] }] };

test("the panel goes beside the terminals, last in their row", () => {
  const next = addToLayout(LAYOUT);
  assert.deepEqual(find(next, "sheet").children.map((c) => c.id), ["main", "panel", ID]);
  assert.equal(find(LAYOUT, ID), null);
});
test("a layout without that row gets the panel at the end of the outer row", () => {
  assert.equal(addToLayout({ id: "root", type: "row", children: [block("a")] }).children[1].id, ID);
  assert.throws(() => addToLayout({ id: "root", type: "column", children: [block("a")] }), /no row/);
});
test("a second run changes nothing, also when the person moved the panel", () => {
  const moved = { id: "root", type: "row", children: [{ ...block(ID), size: { px: 500 } }, ...LAYOUT.children] };
  assert.deepEqual(addToLayout(moved), moved);
});
test("remove gives the layout back", () => assert.deepEqual(removeFromLayout(addToLayout(LAYOUT)), LAYOUT));
test("the key", () => {
  const free = { global: { "alt-1": "space.select:1" }, terminal: {} };
  const { keys, note } = addKeys(free);
  assert.equal(note, null);
  assert.equal(keys.global["alt-n"], "layout.toggle:working-note");
  assert.deepEqual(addKeys(keys), { keys, note: null });
  assert.deepEqual(removeKeys(keys), free);
  const taken = { global: { "alt-n": "tab.new" } }, got = addKeys(taken);
  assert.deepEqual(got.keys, taken);
  assert.match(got.note, /in use/);
  assert.deepEqual(removeKeys(taken), taken);
});
