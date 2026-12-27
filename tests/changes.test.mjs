import test from "node:test";
import assert from "node:assert/strict";
import { newRecord, outside, mine, restore, count } from "../mod/lib/changes.js";

const A = "# T\n\n- [ ] one\n- [ ] **two** `x`\n- [ ] three\n\ntext\n";
const see = (from, to, r = newRecord(from)) => outside(r, from, to);

test("an added item is new", () => {
  const r = see(A, A.replace("- [ ] three", "- [ ] three\n- [ ] four"));
  assert.deepEqual([r.fresh, r.gone.length, count(r)], [["li:four"], 0, 1]);
});
test("a removed item has a label with no marks, and goes back to its place", () => {
  const now = A.replace("- [ ] **two** `x`\n", ""), r = see(A, now);
  assert.equal(r.gone[0].label, "two x");
  const back = restore(r, 0, now);
  assert.equal(back.text, A);
  assert.equal(count(back.record), 0);
});
test("restore works when the old neighbor is gone too", () => {
  const now = "# T\n\n- [ ] three\n\ntext\n", r = see(A, now);
  assert.equal(r.gone.length, 2);
  assert.equal(restore(r, 1, now).text, "# T\n- [ ] **two** `x`\n\n- [ ] three\n\ntext\n".replace("# T\n- [ ] **two** `x`\n\n- [ ] three", "# T\n- [ ] **two** `x`\n\n- [ ] three"));
  const both = restore(r, 0, now);
  assert.ok(restore(both.record, 0, both.text).text.includes("- [ ] one\n- [ ] **two** `x`\n"));
});
test("restore into an empty note", () => {
  const r = see("- a\n", "");
  assert.equal(restore(r, 0, "").text, "- a\n");
});
test("a tick, a move and a new level are not changes", () => {
  for (const now of [A.replace("[ ] one", "[x] one"), "# T\n\n- [ ] three\n- [ ] one\n  - [ ] **two** `x`\n\ntext\n"]) assert.equal(count(see(A, now)), 0);
});
test("an item that the operator deletes or changes is not new any more", () => {
  const now = A.replace("three", "four"), r = see(A, now);
  assert.deepEqual(r.fresh, ["li:four"]);
  assert.deepEqual(mine(r, now.replace("four", "five")).fresh, []);
  assert.equal(mine(r, now.replace("four", "three")).gone.length, 0);
});
test("an item that comes and goes unseen leaves no trace", () => {
  const two = A + "\n- [ ] late\n", r = outside(see(A, two), two, A);
  assert.equal(count(r), 0);
});
test("a changed table is new, with nothing to restore", () => {
  const t = "| a |\n| - |\n| b |\n", r = see(t, t.replace("b", "c"));
  assert.deepEqual([r.fresh.length, r.gone.length], [1, 0]);
});
test("a record holds at most 100 of each, the newest", () => {
  const many = Array.from({ length: 150 }, (_, i) => `- n${i}\n`).join("");
  assert.equal(see("", many).fresh.length, 100);
  const r = see(many, "");
  assert.equal(r.gone.length, 100);
  assert.equal(r.gone.at(-1).label, "n149");
});

test("a removed code block or table is shown and can come back", () => {
  const a = "- x\n\n```sh\nnpm test\n```\n\n| Kettle | Price |\n| --- | --- |\n| Small | 20 |\n";
  let r = outside(newRecord(a), a, "- x\n");
  assert.deepEqual(r.gone.map((g) => g.label), ["code npm test", "table Kettle, Price"]);
  const one = restore(r, 0, "- x\n"), two = restore(one.record, 0, one.text);
  assert.equal(two.text, a);
});
test("a restored item goes below the items under its neighbor", () => {
  const a = "- a\n  - a1\n- c\n", b = "- a\n  - a1\n";
  assert.equal(restore(outside(newRecord("- a\n- c\n"), "- a\n- c\n", "- a\n"), 0, b).text, a);
});
test("a restored item under another item goes back to its place", () => {
  const a = "- p\n  - s1\n  - s2\n", b = "- p\n  - s2\n";
  assert.equal(restore(outside(newRecord(a), a, b), 0, b).text, a);
});
