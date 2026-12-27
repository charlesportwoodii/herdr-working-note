// More of what happens to text in the panel when things overlap.
import test from "node:test";
import assert from "node:assert/strict";
import { wait, NoteFile, TEA, MILK, STATE, CHANGES, cx, open, field, sessions } from "./support/panel.mjs";

test("a state file with a mistake in it is kept beside the new one", async () => {
  const p = await open({ [TEA]: "- a\n", [STATE]: "{ oops" }, { B: { project: "y" } }, "B");
  p.choose(TEA, cx); await wait(300);
  assert.equal(H.disk.get(`${STATE}.broken`), "{ oops");
  assert.equal(sessions().B.note, TEA);
});
test("a note that cannot be read for a moment is not shown as removed items", async () => {
  const p = await open({ [MILK]: "- m\n- k\n", [TEA]: "- a\n" }, { B: { note: MILK, project: "y" }, C: { note: TEA, project: "z" } }, "B");
  H.focus = "C"; await wait(400); H.readFail = (path) => path === MILK; H.focus = "B"; await wait(400);
  assert.match(p.file.error.text, /Cannot read/);
  H.readFail = null; await wait(1200);
  assert.equal(p.editor.text(), "- m\n- k\n");
  assert.deepEqual([p.seen[MILK].gone, p.seen[MILK].fresh], [[], []]);
});
test("what was in the note when it was opened is remembered", async () => {
  await open({ [MILK]: "- m\n" }, { B: { note: MILK, project: "y" } }, "B"); await wait(1100);
  assert.equal(JSON.parse(H.disk.get(CHANGES))[MILK].text, "- m\n");
});
test("a table cell keeps its field and its space at the end while the other side adds a line", async () => {
  const p = await open({ [MILK]: "| a | b |\n| --- | --- |\n| 1 | 2 |\n\nx\n" }, { B: { note: MILK, project: "y" } }, "B");
  const c = { id: p.editor.doc.blocks[0].id, row: 1, col: 1 }, st = field(p, c);
  p.editor.go(c, cx); await wait(50);
  st.v = "2 and "; st.r = { start: 6, end: 6 }; st.emit("change", cx); await wait(900);
  H.disk.set(MILK, `${H.disk.get(MILK)}\ny\n`); await wait(1200);
  assert.ok(!st.gone);
  assert.equal(field(p, c), st);
  assert.equal(st.value(), "2 and ");
  assert.match(p.editor.text(), /\ny\n$/);
});
test("a key during \"Make it again\" is saved", async () => {
  H.disk = new Map([[TEA, "- a\n"]]); H.io = 20;
  const f = new NoteFile(TEA, { theirs() {}, saved() {} });
  await f.open(); H.disk.delete(TEA); await f.poll();
  const made = f.create(); await wait(8); f.mine = "- a typed\n"; await made;
  assert.ok(f.dirty);
  await f.save();
  assert.equal(H.disk.get(TEA), "- a typed\n");
  H.io = 5;
});
