// Each agent has its own note.
import test from "node:test";
import assert from "node:assert/strict";
import { wait, TEA, MILK, STATE, cx, open, sessions } from "./support/panel.mjs";

const DOCS = "C:/p/x/docs/working-notes.md";
const listed = (p, text = "") => { p.picker.input.set_value(text); return p.picker.rows().filter((r) => r.path).map((r) => r.path); };
const start = (more = {}) => open({ [TEA]: "- a\n", [MILK]: "- m\n", ...more }, { A: { note: TEA, project: "x" }, B: { project: "x" }, C: { note: MILK, project: "y" } }, "A");

test("a new agent in the same project does not get the note of another agent", async () => {
  const p = await start(); H.focus = "B"; await wait(500);
  assert.equal(p.file, null);
  assert.ok(p.picker);
  assert.ok(!("B" in sessions()));
});
test("a note that the skill makes for the agent opens by itself, but not while the person types a name", async () => {
  const p = await start(); H.focus = "B"; await wait(500);
  const made = JSON.parse(H.disk.get(STATE)); made.sessions.B = { note: DOCS, project: "C:/p/x", at: 1 };
  H.disk.set(DOCS, ""); H.disk.set(STATE, JSON.stringify(made));
  p.picker.input.set_value("Oth"); await wait(1200);
  assert.equal(p.file, null);
  p.picker.input.set_value(""); await wait(1200);
  assert.equal(p.file.path, DOCS);
  assert.equal(p.picker, null);
});
test("two agents with the same name each make their own file", async () => {
  const p = await start(); H.agents.forEach((a) => { a.title = "Tea helper"; });
  for (const a of ["A", "B"]) {
    H.focus = a; await wait(500); if (a === "A") p.openPicker(true, cx);
    p.picker.take(p.picker.rows().at(a === "A" ? -1 : 0), cx); await wait(400);
  }
  assert.match(sessions().A.note, /\/Tea helper working note\.md$/);
  assert.match(sessions().B.note, /\/Tea helper working note 2\.md$/);
  assert.equal(H.disk.get(sessions().B.note), "# Tea helper working note 2\n");
});
test("the list has only the notes of this project; a search finds the others", async () => {
  const p = await start(); H.focus = "B"; await wait(500);
  assert.deepEqual(listed(p), [TEA]);
  assert.equal(p.userOf(TEA), "A");
  assert.deepEqual(listed(p, "milk"), [MILK]);
  assert.equal(p.picker.rows()[0].group, "Other projects");
});
test("a note that is ready in the docs folder of the repo is in the list, but is not opened by itself", async () => {
  const p = await start({ [DOCS]: "" }); H.focus = "B"; await wait(500);
  assert.equal(p.file, null);
  assert.deepEqual(listed(p), [TEA, DOCS]);
  p.choose(DOCS, cx); await wait(300);
  assert.equal(sessions().B.note, DOCS);
  p.openPicker(true, cx); await wait(50);
  assert.deepEqual(listed(p).sort(), [TEA, DOCS]);
});
