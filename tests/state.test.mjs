import test from "node:test";
import assert from "node:assert/strict";
import * as st from "../mod/lib/state.js";

const HOME = "C:\\Users\\sam\\.config\\herdr-app", SHOP = "C:/work/shop", DAY = 86400000;
const fresh = () => st.readState(null, HOME);

test("a new session has no note, also when others in its project have one", () => {
  const s = fresh();
  st.pick(s, "t1", SHOP, "C:/n/tea.md", 1);
  st.pick(s, "t2", "c:\\work\\shop", "C:/n/milk.md", 2);
  assert.deepEqual(["t1", "t2", "t3"].map((t) => st.noteFor(s, t)), ["C:/n/tea.md", "C:/n/milk.md", null]);
});
test("the notes of a project: its sessions and its last note, not those of other projects", () => {
  const s = fresh();
  st.pick(s, "t1", SHOP, "C:/n/tea.md", 1);
  st.pick(s, "t2", "c:\\work\\shop\\", "C:/n/milk.md", 2);
  st.pick(s, "t3", "C:/work/other", "C:/n/jam.md", 3);
  assert.deepEqual(st.ofProject(s, SHOP), ["C:/n/milk.md", "C:/n/tea.md"]);
  s.sessions = {};
  assert.deepEqual(st.ofProject(s, SHOP), ["C:/n/milk.md"]);
  assert.deepEqual([st.ofProject(s, null), st.ofProject(s, "C:/none")], [[], []]);
});
test("the file is read back the same, and unknown keys stay", () => {
  const s = fresh();
  st.pick(s, "t1", SHOP, "C:/n/tea.md", 1);
  s.later = { x: 1 };
  assert.deepEqual(st.readState(st.writeState(s), HOME), s);
});
test("a bad file gives an empty state", () => {
  for (const t of ["", "{", "[]", "null", '{"sessions":[1],"projects":{"a":null,"b":{"note":4}}}']) {
    const s = st.readState(t, HOME);
    assert.deepEqual([s.sessions, s.projects, s.new_notes], [{}, {}, "C:/Users/sam/.config/herdr-app/working-note/notes"]);
  }
});
test("limits: 30 days for a session that ended, 200 sessions, 200 projects; a live one stays", () => {
  const s = fresh(), now = 100 * DAY;
  st.pick(s, "live", SHOP, "C:/n/a.md", 1);
  st.pick(s, "ended", SHOP, "C:/n/a.md", now - 31 * DAY);
  st.pick(s, "yesterday", SHOP, "C:/n/a.md", now - DAY);
  st.prune(s, ["live"], now);
  assert.deepEqual(Object.keys(s.sessions).sort(), ["live", "yesterday"]);
  for (let i = 0; i < 250; i++) st.pick(s, `x${i}`, `C:/p${i}`, "C:/n/a.md", now + i);
  st.prune(s, ["live"], now);
  assert.equal(Object.keys(s.sessions).length, 200);
  assert.equal(Object.keys(s.projects).length, 200);
  assert.ok(s.sessions.live && s.sessions.x249 && !s.sessions.x3);
});
test("recent notes: each once, the last used first", () => {
  const s = fresh();
  st.pick(s, "t1", SHOP, "C:/n/tea.md", 1);
  st.pick(s, "t2", SHOP, "C:/n/milk.md", 2);
  st.pick(s, "t3", SHOP, "c:\\N\\tea.md", 3);
  assert.deepEqual(st.recent(s), ["C:/N/tea.md", "C:/n/milk.md"]);
});
test("paths", () => {
  assert.equal(st.slash('"c:\\a\\b\\"'), "C:/a/b");
  assert.ok(st.samePath("C:/A", "c:\\a\\") && !st.samePath("/A", "/a"));
  assert.equal(st.title("C:/n/Tea shop.md"), "Tea shop");
  assert.equal(st.asPath('"c:\\n\\tea.md"', HOME), "C:/n/tea.md");
  assert.equal(st.asPath("~/n/tea.md", "/home/sam"), "/home/sam/n/tea.md");
  assert.equal(st.asPath("tea.md", HOME), null);
  assert.equal(st.asPath("C:/n/tea.txt", HOME), null);
});
test("a new note has a name that a file can have", () => {
  const s = fresh(), name = (n) => st.title(st.newNotePath(s, n));
  assert.equal(name('fix: "a/b" <now>?'), "fix a b now");
  assert.equal(name("../../up"), "up");
  assert.equal(name("CON"), "CON note");
  assert.equal(name("  "), "note");
  assert.ok(name("x".repeat(300)).length <= 100);
});

test("a session that is still open counts as used, also when its note was picked long ago", () => {
  const s = fresh();
  st.pick(s, "t1", SHOP, "C:/n/a.md", 1);
  st.prune(s, ["t1"], 40 * DAY);
  st.prune(s, [], 41 * DAY);
  assert.ok(s.sessions.t1);
  st.prune(s, [], 71 * DAY);
  assert.ok(!s.sessions.t1);
});
