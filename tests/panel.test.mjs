// What happens to text in the panel when things overlap.
import test from "node:test";
import assert from "node:assert/strict";
import { wait, TEA, MILK, STATE, cx, open, type, sessions } from "./support/panel.mjs";

test("two agents share a note: text typed round a switch is saved, also at close", async () => {
  const p = await open({ [TEA]: "- a\n" }, { A: { note: TEA, project: "x" }, B: { note: TEA, project: "x" } }, "A");
  type(p, " one"); H.focus = "B"; await wait(500);
  assert.equal(H.disk.get(TEA), "- a one\n");
  type(p, " two"); await p.close();
  assert.equal(H.disk.get(TEA), "- a one two\n");
});
test("a note that is locked while the operator goes away is saved later", async () => {
  const p = await open({ [TEA]: "- a\n", [MILK]: "- m\n" }, { B: { note: TEA, project: "x" }, C: { note: MILK, project: "y" } }, "B");
  type(p, " two"); H.writeFail = (path) => path === TEA; H.focus = "C"; await wait(500);
  assert.equal(p.file.path, MILK);
  H.writeFail = null; await wait(3300);
  assert.equal(H.disk.get(TEA), "- a two\n");
});
test("a new note goes to the agent it was made for", async () => {
  const p = await open({ [MILK]: "- m\n" }, { A: { project: "x" }, B: { note: MILK, project: "y" } }, "A");
  H.shell = 500; p.create("Fresh", cx); await wait(100); H.focus = "B"; await wait(900);
  assert.match(sessions().A.note, /Fresh\.md$/);
  assert.equal(sessions().B.note, MILK);
  assert.equal(p.file.path, MILK);
});
test("a note picked while a new one is being made stays", async () => {
  const p = await open({ [MILK]: "- m\n" }, { A: { project: "x" } }, "A");
  H.shell = 500; p.create("Fresh", cx); await wait(50); p.choose(MILK, cx); await wait(900);
  assert.equal(sessions().A.note, MILK);
  assert.equal(p.file.path, MILK);
});
test("a message about a failed write goes away when the write works", async () => {
  const p = await open({ [MILK]: "- m\n", [TEA]: "- a\n" }, { B: { note: MILK, project: "y" } }, "B");
  let once = true;
  H.writeFail = (path) => path === STATE && once && !(once = false);
  p.choose(TEA, cx); await wait(300);
  assert.equal(sessions().B.note, TEA);
  assert.equal(p.trouble, null);
});
