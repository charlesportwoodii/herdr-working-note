import test from "node:test";
import assert from "node:assert/strict";
import { parse, serialize } from "../mod/lib/markdown.js";
import * as edit from "../mod/lib/edit.js";

// "^" shows the cursor in the note before and after an action.
function run(before, act) {
  const doc = parse(before.replace("^", ""));
  let id, caret;
  for (const b of parse(before).blocks.entries()) if (b[1].text.includes("^")) { id = doc.blocks[b[0]].id; caret = b[1].text.indexOf("^"); }
  const got = act(doc, id, caret);
  return { doc, got, text: serialize(doc), block: doc.blocks.find((b) => b.id === got?.id) };
}
function check(name, before, act, after) {
  test(name, () => {
    const { text, got, block } = run(before, act);
    if (!after.includes("^")) return assert.equal(text, after);
    assert.equal(text, after.replace("^", ""));
    const want = parse(after).blocks.find((b) => b.text.includes("^"));
    assert.equal(block.type, want.type);
    assert.equal(got.at, want.text.indexOf("^"));
  });
}
const type = (add) => (doc, id, caret) => {
  const b = doc.blocks.find((x) => x.id === id);
  return edit.typed(doc, id, b.text.slice(0, caret) + add + b.text.slice(caret), caret + add.length);
};
const enter = (doc, id, caret) => edit.enter(doc, id, caret);
const back = (doc, id) => edit.backspace(doc, id);
const tab = (by) => (doc, id) => edit.indent(doc, id, by);

for (const [add, after] of [["[] ", "- [ ] ^buy tea\n"], ["[x] ", "- [x] ^buy tea\n"], ["- ", "- ^buy tea\n"], ["1. ", "1. ^buy tea\n"], ["# ", "# ^buy tea\n"], ["### ", "### ^buy tea\n"], ["> ", "> ^buy tea\n"], ["```", "```\n^buy tea\n```\n"]]) {
  check(`typing "${add}" at the start`, "^buy tea\n", type(add), after);
}
check("[] in a bullet makes a checkbox", "- a\n  - ^b\n", type("[] "), "- a\n  - [ ] ^b\n");
test("a rule works only at the start of plain text", () => {
  for (const [before, add] of [["tea^\n", "# "], ["# tea ^\n", "- "], ["```\n^\n```\n", "- "]]) assert.equal(run(before, type(add)).got, null);
});
test("--- makes a line and goes below it", () => {
  const { text, block } = run("a\n\n--^\n", type("-"));
  assert.equal(text, "a\n\n---\n");
  assert.equal(block.type, "p");
});

test("Enter makes the next item", () => {
  const { text, block } = run("- [x] tea^\n- [ ] milk\n", enter);
  assert.equal(text, "- [x] tea\n- [ ] \n- [ ] milk\n");
  assert.equal(block.checked, false);
});
check("Enter in the middle splits an item", "- [ ] tea^ and milk\n", enter, "- [ ] tea\n- [ ] ^ and milk\n");
test("Enter on an item with items under it adds one under it", () => {
  assert.equal(run("- a^\n  - b\n", enter).text, "- a\n  - \n  - b\n");
});
test("Enter on an empty item moves out, then leaves the list", () => {
  const one = run("- a\n  - ^\n", enter);
  assert.equal(one.text, "- a\n- \n");
  const two = edit.enter(one.doc, one.got.id, 0);
  assert.equal(one.doc.blocks.find((b) => b.id === two.id).type, "p");
  assert.equal(serialize(one.doc), "- a\n");
});
test("Enter in a numbered list counts on", () => {
  assert.equal(run("1. a^\n2. b\n3. c\n", enter).text, "1. a\n2. \n3. b\n4. c\n");
  assert.equal(run("1. a^\n1. b\n", enter).text, "1. a\n1. \n1. b\n");
});
test("Enter in a list with blank lines keeps them", () => assert.equal(run("- a\n\n- b^\n", enter).text, "- a\n\n- b\n\n- \n"));
check("Enter after a heading starts plain text", "# Tea^ shop\n", enter, "# Tea\n^ shop\n");
check("Enter before a heading pushes it down", "a\n\n# ^Tea\n", enter, "a\n\n# ^Tea\n");
check("Enter in code makes a new line", "```\none^two\n```\n", enter, "```\none\n^two\n```\n");
check("Enter at the end of code makes a new line", "```\none^\n```\n", enter, "```\none\n^\n```\n");
test("Enter on an empty last line leaves code and quotes", () => {
  const code = run("```\none\n^\n```\n", enter);
  assert.equal(code.text, "```\none\n```\n");
  assert.equal(code.block.type, "p");
  assert.equal(run("> one\n> ^\n", enter).text, "> one\n");
});
test("Enter with a selection replaces it", () => assert.equal(run("- ^abc\n", (d, id) => edit.enter(d, id, 1, 2)).text, "- a\n- c\n"));

check("Backspace moves an item out", "- a\n  - ^b\n    - c\n", back, "- a\n- ^b\n  - c\n");
check("Backspace makes an item plain", "- a\n- [ ] ^b\n", back, "- a\n\n^b\n");
check("Backspace makes a heading plain", "# ^b\n", back, "^b\n");
check("Backspace joins the text above", "- [ ] tea\n\n^milk\n", back, "- [ ] tea^milk\n");
check("Backspace removes a line above", "a\n\n---\n\n^b\n", back, "a\n\n^b\n");
test("Backspace does not join text to a table or to code", () => {
  for (const t of ["| a |\n| - |\n\n^b\n", "```\nx\n```\n\n^b\n"]) assert.equal(run(t, back).got, null);
});
test("items under an item that became text move up", () => assert.equal(run("- ^a\n  - b\n    - c\n", back).text, "a\n\n- b\n  - c\n"));

check("Tab nests one level", "- a\n- b^\n", tab(1), "- a\n  - b\n");
test("Tab nests at most one below the item above, and takes its items along", () => {
  assert.equal(run("- a\n  - b^\n", tab(1)).text, "- a\n  - b\n");
  assert.equal(run("- a^\n", tab(1)).text, "- a\n");
  assert.equal(run("- a\n- b^\n  - c\n", tab(1)).text, "- a\n  - b\n    - c\n");
  assert.equal(run("1. a\n2. b^\n", tab(1)).text, "1. a\n   2. b\n");
});
check("Shift+Tab moves out", "- a\n  - b^\n", tab(-1), "- a\n- b\n");
test("Tab in plain text does nothing", () => assert.equal(run("a^\n", tab(1)).got, null));

test("a tick changes one character", () => {
  assert.equal(run("* [ ] a^\n* [X] b\n", (d, id) => edit.tick(d, id)).text, "* [x] a\n* [X] b\n");
  assert.equal(run("- a^\n", (d, id) => edit.tick(d, id)).got, null);
});

const paste = (t) => (doc, id, caret) => edit.pasteMarkdown(doc, id, caret, caret, t);
test("pasted Markdown becomes blocks", () => {
  assert.equal(run("- [ ] a\n- [ ] ^\n- [ ] z\n", paste("- [ ] b\n  - [x] c\n")).text, "- [ ] a\n- [ ] b\n  - [x] c\n- [ ] z\n");
  assert.equal(run("a^z\n", paste("# T\n\n- b\n")).text, "a\n# T\n\n- b\n\nz\n");
  assert.equal(run("- a\n  - ^\n", paste("- b\n  - c\n")).text, "- a\n  - b\n    - c\n");
  assert.equal(run("a^\n", paste("one line")).got, null);
  assert.equal(run("```\n^\n```\n", paste("- a\n- b")).got, null);
});

test("removing lines keeps the rest, and an empty note can be typed in", () => {
  const some = parse("# T\n\n- a\n  - b\n- c\n");
  edit.removeBlocks(some, 1, 1);
  assert.equal(serialize(some), "# T\n\n- b\n- c\n");
  const all = parse("# T\n\n- a\n"), got = edit.removeBlocks(all, 0, 1);
  assert.equal(all.blocks.find((b) => b.id === got.id).type, "p");
  edit.typed(all, got.id, "new", 3);
  assert.equal(serialize(all), "new\n");
});
test("clear done keeps open items that were under a done item", () => {
  const doc = parse("- [x] a\n  - [ ] b\n- [ ] c\n- [x] d\n");
  assert.equal(edit.clearDone(doc), 2);
  assert.equal(serialize(doc), "- [ ] b\n- [ ] c\n");
});

test("format puts marks on and takes them off", () => {
  assert.deepEqual(edit.format("buy tea now", 4, 8, "bold"), { text: "buy **tea** now", start: 6, end: 9 });
  assert.deepEqual(edit.format("buy **tea** now", 6, 9, "bold"), { text: "buy tea now", start: 4, end: 7 });
  assert.deepEqual(edit.format("buy **tea** now", 4, 11, "bold"), { text: "buy tea now", start: 4, end: 7 });
  assert.deepEqual(edit.format("a", 1, 1, "code"), { text: "a``", start: 2, end: 2 });
  assert.equal(edit.format("a\nb", 0, 3, "bold"), null);
});

const T = "| Kettle | Price |\n| :-- | --: |\n| Small | 20 |\n";
test("an edited cell changes only its row", () => {
  const doc = parse(T.replace("| Kettle", "|Kettle")), id = doc.blocks[0].id;
  edit.setCell(doc, id, 1, 1, "a|b\nc");
  assert.equal(serialize(doc), "|Kettle | Price |\n| :-- | --: |\n| Small | a\\|b c |\n");
  assert.equal(serialize(parse(serialize(doc))), serialize(doc));
});
test("moving between cells", () => {
  const doc = parse(T), id = doc.blocks[0].id;
  const pos = (c) => [c.row, c.col];
  assert.deepEqual(pos(edit.nextCell(doc, id, 0, 1, 1)), [1, 0]);
  assert.deepEqual(pos(edit.nextCell(doc, id, 0, 0, -1)), [0, 0]);
  assert.deepEqual(pos(edit.belowCell(doc, id, 0, 1)), [1, 1]);
  const below = edit.belowCell(doc, id, 1, 1);
  assert.equal(doc.blocks.find((b) => b.id === below.id).type, "p");
  assert.deepEqual(pos(edit.nextCell(doc, id, 1, 1, 1)), [2, 0]);
  assert.equal(serialize(doc), `${T}|  |  |\n`);
  assert.deepEqual(pos(edit.removeRow(doc, id, 2)), [1, 1]);
  assert.equal(serialize(doc), T);
  assert.equal(edit.removeRow(doc, id, 1), null);
});
test("clicking below the note gives one empty line, not many", () => {
  const doc = parse(T), a = edit.tailText(doc), b = edit.tailText(doc);
  assert.equal(a.id, b.id);
  assert.equal(serialize(doc), T);
});
