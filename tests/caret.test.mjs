import test from "node:test";
import assert from "node:assert/strict";
import { widths, wrap, fit, xAt, atX, follow } from "../mod/lib/caret.js";

test("lines wrap at words and at line ends", () => {
  const text = "aaaa bbbb cccc\ndd", w = Array(text.length).fill(1);
  assert.deepEqual(wrap(text, w, 10).map((l) => text.slice(l.start, l.end)), ["aaaa bbbb ", "cccc", "dd"]);
  assert.deepEqual(wrap("", [], 10), [{ start: 0, end: 0 }]);
});
test("the estimate follows the number of lines on screen", () => {
  const text = "aaaa bbbb cccc", w = Array(text.length).fill(1);
  assert.equal(fit(text, w, 13.5, 1).length, 1);
  assert.equal(fit(text, w, 15, 2).length, 2);
});
test("the cursor keeps its place across", () => {
  const w = Array(9).fill(1), lines = wrap("aaaa bbbb", w, 5);
  assert.deepEqual(xAt(lines, w, 7), { line: 1, x: 2 });
  assert.equal(atX(lines[0], w, 2), 2);
  assert.equal(atX(lines[0], w, 99), 5);
});
test("a formatted piece is as wide as its label", () => {
  const w = widths("**ab**", [{ start: 0, end: 6, kind: "bold", label: "ab" }]);
  assert.ok(Math.abs(w.reduce((a, b) => a + b) - 1.14) < 1e-9);
});
test("the cursor stays with its text when text above or below changes", () => {
  assert.equal(follow("one two", "zero one two", 4), 9);
  assert.equal(follow("one two", "one two three", 4), 4);
  assert.equal(follow("one", "", 3), 0);
});
