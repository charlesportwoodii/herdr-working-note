import test from "node:test";
import assert from "node:assert/strict";
import { merge3, diff, toLf, keepEol } from "../mod/lib/merge.js";

const B = "# T\n\n- [ ] a\n- [ ] b\n";
const cases = [
  ["only mine changed", B, "# T\n\n- [ ] a!\n- [ ] b\n", B, "# T\n\n- [ ] a!\n- [ ] b\n"],
  ["both add at different places", B, "# T\n\n- [ ] new\n- [ ] a\n- [ ] b\n", "# T\n\n- [ ] a\n- [ ] b\n- [ ] c\n", "# T\n\n- [ ] new\n- [ ] a\n- [ ] b\n- [ ] c\n"],
  ["they add below the line I type in", B, "# T\n\n- [ ] a\n- [ ] b typing\n", "# T\n\n- [ ] a\n- [ ] b\n- [ ] c\n", "# T\n\n- [ ] a\n- [ ] b typing\n- [ ] c\n"],
  ["they add above the line I type in", B, "# T\n\n- [ ] a\n- [ ] b typing\n", "# T\n\n- [ ] a\n- [ ] c\n- [ ] b\n", "# T\n\n- [ ] a\n- [ ] c\n- [ ] b typing\n"],
  ["both change one line", B, "# T\n\n- [ ] a\n- [ ] b1\n", "# T\n\n- [ ] a\n- [ ] b2\n", "# T\n\n- [ ] a\n- [ ] b1\n- [ ] b2\n"],
  ["they delete the line I edit", B, "# T\n\n- [ ] a\n- [ ] b more\n", "# T\n\n- [ ] a\n", "# T\n\n- [ ] a\n- [ ] b more\n"],
  ["both add the same line", B, B + "- [ ] c\n", B + "- [ ] c\n- [ ] d\n", B + "- [ ] c\n- [ ] d\n"],
  ["they delete a line I left alone", B, "# T!\n\n- [ ] a\n- [ ] b\n", "# T\n\n- [ ] b\n", "# T!\n\n- [ ] b\n"],
  ["I split a line, they add below", "- x y\n", "- x\n- y\n", "- x y\n- z\n", "- x\n- y\n- z\n"],
  ["both add items with an equal line under them", "# T\n", "# T\n- shop\n  - check price\n", "# T\n- phone\n  - check price\n", "# T\n- shop\n  - check price\n- phone\n  - check price\n"],
  ["both add a code block", "a\n\n", "a\n\n```\nmine\n```\n", "a\n\n```\ntheirs\n```\n", "a\n\n```\nmine\n```\n\n```\ntheirs\n```\n"],
  ["both add a table", "a\n\n", "a\n\n| x |\n| --- |\n| 1 |\n", "a\n\n| y |\n| --- |\n| 1 |\n", "a\n\n| x |\n| --- |\n| 1 |\n\n| y |\n| --- |\n| 1 |\n"],
  ["both add a table row", "| x | y |\n| --- | --- |\n| 1 | 2 |\n", "| x | y |\n| --- | --- |\n| 1 | 2 |\n| m | m |\n", "| x | y |\n| --- | --- |\n| 1 | 2 |\n| t | t |\n", "| x | y |\n| --- | --- |\n| 1 | 2 |\n| m | m |\n| t | t |\n"],
  ["both change one table row", "| x | y |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n", "| x | y |\n| --- | --- |\n| 1x | 2 |\n| 3 | 4 |\n", "| x | y |\n| --- | --- |\n| 1 | 2y |\n| 3 | 4 |\n", "| x | y |\n| --- | --- |\n| 1x | 2 |\n| 1 | 2y |\n| 3 | 4 |\n"],
  ["both add a line of code", "```\na\n```\n", "```\na\nm\n```\n", "```\na\nt\n```\n", "```\na\nm\nt\n```\n"],
  ["an equal line under another item stays", "- shop\n", "- shop\n  - check price\n", "- shop\n- phone\n  - check price\n", "- shop\n  - check price\n- phone\n  - check price\n"],
  ["both start in an empty note", "", "- mine\n", "- theirs\n", "- mine\n- theirs\n"],
];
for (const [name, base, mine, theirs, want] of cases) test(`merge: ${name}`, () => assert.equal(merge3(base, mine, theirs), want));

test("merge: 3000 random cases lose no added line and bring back no deleted line", () => {
  let seed = 11, n = 0;
  const rand = (k) => (seed = (seed * 48271) % 2147483647) % k;
  const edit = (lines, who) => {
    const out = [...lines];
    for (let k = rand(4); k > 0; k--) {
      const at = rand(out.length + 1), what = rand(3);
      if (what === 0) out.splice(at, 0, `${who}${++n}`);
      else if (what === 1) out.splice(at, 1);
      else if (at < out.length) out[at] = `${who}${++n}`;
    }
    return out;
  };
  for (let k = 0; k < 3000; k++) {
    const base = Array.from({ length: rand(8) }, () => `b${++n}`), m = edit(base, "m"), t = edit(base, "t");
    const got = merge3(base.join("\n"), m.join("\n"), t.join("\n")).split("\n");
    for (const l of [...m, ...t]) if (!base.includes(l)) assert.equal(got.filter((g) => g === l).length, 1, l);
    for (const l of base) if (l && base.length > 0) assert.equal(got.includes(l), m.includes(l) && t.includes(l), JSON.stringify([base, m, t, got]));
    assert.equal(merge3(base.join("\n"), m.join("\n"), base.join("\n")), m.join("\n"));
    assert.equal(merge3(base.join("\n"), base.join("\n"), t.join("\n")), t.join("\n"));
  }
});

test("merge: 3000 random cases with equal lines lose none of them", () => {
  let seed = 5;
  const rand = (k) => (seed = (seed * 48271) % 2147483647) % k, line = () => ["- a", "- b", "  - a", "", "```", "x"][rand(6)];
  const edit = (lines) => { const out = [...lines]; for (let k = rand(4); k > 0; k--) out.splice(rand(out.length + 1), 0, ...Array.from({ length: 1 + rand(3) }, line)); return out; };
  const count = (lines, l) => lines.filter((x) => x === l).length;
  for (let k = 0; k < 3000; k++) {
    const base = Array.from({ length: 1 + rand(5) }, line), m = edit(base), t = edit(base), got = merge3(base.join("\n"), m.join("\n"), t.join("\n")).split("\n");
    for (const l of new Set([...m, ...t])) assert.ok(count(got, l) >= Math.max(count(m, l), count(t, l)), JSON.stringify([base, m, t, got]));
  }
});

test("diff gives the changed parts", () => {
  assert.deepEqual(diff(["a", "b", "c"], ["a", "x", "c", "d"]), [{ a0: 1, a1: 2, b0: 1, b1: 2 }, { a0: 3, a1: 3, b0: 3, b1: 4 }]);
  assert.deepEqual(diff([], []), []);
});

test("line ends and the byte order mark stay", () => {
  for (const raw of ["\ufeffa\r\nb\r\n", "a\r\nb", "a\nb\n", "a\r\nb\nc\r\n", "a\nb\r\n", "", "\ufeff", "x\r"]) assert.equal(keepEol(raw, toLf(raw)), raw, JSON.stringify(raw));
  assert.equal(keepEol("a\r\nb\r\n", "a\nnew\nb\n"), "a\r\nnew\r\nb\r\n");
  assert.equal(keepEol("a\r\nb\nc\r\nd\r\n", "a\nb\nnew\nc\nd\n"), "a\r\nb\nnew\r\nc\r\nd\r\n");
  assert.equal(keepEol("a\r\nb", "a\nb\nc"), "a\r\nb\r\nc");
});
