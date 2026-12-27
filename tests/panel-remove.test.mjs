// Removing a note: the file goes to the Recycle Bin, and every agent forgets it.
import test from "node:test";
import assert from "node:assert/strict";
import { wait, TEA, MILK, STATE, CHANGES, cx, open, type, sessions } from "./support/panel.mjs";

const LINK = "C:/p/x/docs/Tea.md";
const projects = () => JSON.parse(H.disk.get(STATE)).projects;
// Stands in for Windows. `also` are other paths to the same file.
function bin(also = [], code = 0) {
  H.binned = [];
  H.exec = (c, a) => {
    const path = /SendToRecycleBin/.test(a.at(-1)) && /\$p='([^']*)'/.exec(a.at(-1))[1].replace(/\\/g, "/");
    if (!path) return null;
    if (code === 0) { H.binned.push([path, H.disk.get(path)]); for (const p of [path, ...also]) H.disk.delete(p); }
    return { code, stdout: "", stderr: code === 1 ? "in use" : "" };
  };
}
test.afterEach(() => { H.exec = null; });
const start = () => open({ [TEA]: "- a\n", [MILK]: "- m\n" }, { A: { note: TEA, project: "x" }, B: { note: TEA, project: "x" }, C: { note: MILK, project: "y" } }, "A");

test("the open note goes to the bin with the text typed last, and all agents forget it", async () => {
  bin(); const p = await start();
  await p.remember((s) => { s.projects["C:/p/x"] = { note: TEA, at: 1 }; });
  type(p, " more"); p.openPicker(true, cx);
  await p.remove(TEA, cx); await wait(1200);
  assert.deepEqual(H.binned, [[TEA, "- a more\n"]]);
  assert.deepEqual([Object.keys(sessions()), projects()], [["C"], {}]);
  assert.equal(p.file, null);
  assert.ok(p.picker);
  assert.ok(!H.disk.has(TEA));
  assert.ok(!(TEA in JSON.parse(H.disk.get(CHANGES))));
});
test("another note is removed, and the open note stays", async () => {
  bin(); const p = await start(); p.openPicker(true, cx); const picker = p.picker;
  await p.remove(MILK, cx);
  assert.equal(p.file.path, TEA);
  assert.equal(p.picker, picker);
  assert.deepEqual(Object.keys(sessions()), ["A", "B"]);
});
test("the same file under a linked folder is forgotten too, and another file with that name stays", async () => {
  bin([LINK]); const other = "C:/other/Tea.md";
  const p = await open({ [TEA]: "- a\n", [LINK]: "- a\n", [other]: "- o\n" }, { A: { note: LINK, project: "x" }, B: { note: TEA, project: "x" }, C: { note: other, project: "y" } }, "A");
  await p.remove(TEA, cx);
  assert.deepEqual(Object.keys(sessions()), ["C"]);
  assert.equal(p.file, null);
});
test("a note that Windows cannot move stays in the list", async () => {
  bin([], 1); const p = await start();
  await assert.rejects(p.remove(TEA, cx), /in use/);
  assert.equal(p.file.path, TEA);
  assert.equal(sessions().A.note, TEA);
});
test("a note with text that cannot be saved is not removed", async () => {
  bin(); const p = await start(); type(p, " more"); H.writeFail = (path) => path === TEA;
  await assert.rejects(p.remove(TEA, cx), /Cannot save/);
  assert.deepEqual(H.binned, []);
  H.writeFail = null;
});
test("a note whose file is gone already leaves the list", async () => {
  bin(); const p = await start(); H.disk.delete(MILK);
  await p.remove(MILK, cx);
  assert.ok(!("C" in sessions()));
});
test("Escape and Keep remove nothing; a failure is shown in the list", async () => {
  bin([], 4); const p = await start(); p.openPicker(true, cx); const k = p.picker;
  k.asking = MILK; k.escape(cx);
  assert.deepEqual([k.asking, p.picker === k, H.disk.has(MILK)], [null, true, true]);
  k.asking = MILK; k.input.emit("submit", cx); await wait(50);
  assert.equal(p.picker, k, "Enter does not answer the question");
  k.remove(MILK, cx); k.remove(MILK, cx); await wait(200);
  assert.match(k.trouble, /no Recycle Bin/);
  assert.deepEqual([k.busy, k.asking], [false, null]);
});
