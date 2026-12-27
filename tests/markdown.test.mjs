import test from "node:test";
import assert from "node:assert/strict";
import { parse, serialize, spans, newBlock, plainText } from "../mod/lib/markdown.js";

const SAMPLE = `# Tea shop note

> [!warning] Before the release
> Clear the test orders first.

## Check by hand

- [ ] Turn on the **kettle photo** in \`settings\`
  - [ ] Look at the lid
- [x] Read [[Shop/Colors|the colors]]

1. Start
2. Stop

| Kettle | Price |
| --- | --- |
| Small | 20 |

\`\`\`sh
npm run preview
\`\`\`
`;

const CORPUS = [
  "", "\n", "\n\n\n", "text", "text\n", "text\n\n\n", "   \ntext", SAMPLE, SAMPLE.trimEnd(),
  "---\ntitle: x\ntags: [a]\n---\n\n# T\n", "---\nnot closed\n", "a\n---\nb\n", "- - -\n***\n___\n",
  "- a\n    - four\n        - eight\n", "- a\n\t- tab\n\t\t- tabs\n", "1. a\n   - b\n   - c\n2) d\n", "* a\n+ b\n- c\n",
  "- [ ]\n- [ ] \n- [X] big\n- [x](http://a.b)\n- []\n", "- item\n  more text\n  and more\n- next\n", "- item\nlazy text\n",
  "- item\n\n  loose text\n\n  ```js\n  code()\n  ```\n- after\n", "```\nnever closed\n- [ ] no\n", "````md\n```\ninner\n```\n````\n", "~~~\ntilde\n~~~\n",
  "    indented code\n    more\n", "| a | b |\n|:-:|--:|\n| 1 \\| 2 | `x` |\n| short |\n| too | many | cells |\n", "a | b\n--- | ---\n1 | 2\n", "| not | a table |\n",
  ">no space\n> > deep\n>\n> end\n", "> [!note]-\n> folded\n", "#tag\n# \n#\n####### seven\n#### four\n", "text   \ntext with end spaces  \n  \n\t\nmore\n",
  "2024 was fine\n2025. was not a list\n", "<!-- comment -->\n<details>\n\n- in\n\n</details>\n", "a\n- b\nc\n1. d\ne\n5. f\n", "- a\n - one space\n   - three\n",
  "\n\n- starts with blank lines\n", "- a\n\n\n- b\n\n- c\n", "\u00e9\ud83d\ude00 - [ ] x\n- [ ] \ud83d\ude00\n",
];

test("a note that nobody edited comes back exactly", () => {
  for (const text of CORPUS) assert.equal(serialize(parse(text)), text);
});

test("random notes come back exactly", () => {
  const parts = CORPUS.flatMap((t) => t.split("\n"));
  let seed = 7;
  const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 3000; k++) {
    const text = Array.from({ length: 1 + rand(14) }, () => parts[rand(parts.length)]).join("\n");
    assert.equal(serialize(parse(text)), text, JSON.stringify(text));
  }
});

test("the sample note gives the expected blocks", () => {
  const b = parse(SAMPLE).blocks;
  assert.deepEqual(b.map((x) => x.type), ["h1", "quote", "h2", "todo", "todo", "todo", "ol", "ol", "table", "code"]);
  assert.equal(b[1].call, "warning");
  assert.equal(b[1].text, "Before the release\nClear the test orders first.");
  assert.deepEqual(b.slice(3, 6).map((x) => [x.level, x.checked]), [[0, false], [1, false], [0, true]]);
  assert.deepEqual(b[8].rows.map((r) => r.cells), [["Kettle", "Price"], ["Small", "20"]]);
  assert.equal(b[9].text, "npm run preview");
  assert.equal(b[9].lang, "sh");
});

test("text under an item belongs to the item", () => {
  const b = parse("- item\n  more\n- next\n").blocks;
  assert.equal(b[0].text, "item\nmore");
  b[0].text = "item\nchanged"; b[0].src = null;
  assert.equal(serialize({ blocks: b, tail: [""], unit: "  " }), "- item\n  changed\n- next\n");
});

test("an edit changes only its own lines", () => {
  for (const text of CORPUS) {
    const n = parse(text).blocks.length;
    for (let k = 0; k < n; k++) {
      const doc = parse(text), b = doc.blocks[k];
      if (!["p", "todo", "ul", "ol", "h1", "h2"].includes(b.type) || !b.text) continue;
      const before = b.src;
      b.src = null; b.text += " EDIT";
      const got = serialize(doc).split("\n"), old = text.split("\n");
      const changed = got.findIndex((l) => l.endsWith(" EDIT"));
      assert.ok(changed >= 0);
      assert.deepEqual(got.slice(changed + 1), old.slice(old.length - (got.length - changed - 1)), JSON.stringify([text, k]));
      assert.deepEqual(got.slice(0, changed - before.length + 1), old.slice(0, changed - before.length + 1));
    }
  }
});

test("a new nested item uses the note's indent, or the number's width", () => {
  const four = parse("- a\n    - b\n- c\n");
  four.blocks.push(newBlock("ul", "d", { level: 1 }));
  assert.equal(serialize(four), "- a\n    - b\n- c\n    - d\n");
  const num = parse("1. a\n");
  num.blocks.push(newBlock("todo", "b", { level: 1 }));
  assert.equal(serialize(num), "1. a\n   - [ ] b\n");
});

test("new neighbors get a blank line where Markdown needs one", () => {
  const doc = parse("# T\n");
  doc.blocks.push(newBlock("p", "one"), newBlock("p", "two"), newBlock("todo", "a"), newBlock("todo", "b"), newBlock("hr"), newBlock("p", ""));
  assert.equal(serialize(doc), "# T\none\n\ntwo\n\n- [ ] a\n- [ ] b\n\n---\n");
});

test("when the first block goes, the note does not start with a blank line", () => {
  const doc = parse("# T\n\ntext\n");
  doc.blocks.shift();
  assert.equal(serialize(doc), "text\n");
});

test("code that holds a fence gets a longer fence", () => {
  const doc = parse("");
  doc.blocks.push(newBlock("code", "```\nx\n```"));
  assert.equal(serialize(doc), "````\n```\nx\n```\n````\n");
});

const kinds = (t, caret) => spans(t, caret).map((s) => [s.kind, s.label]);
test("formatted pieces", () => {
  assert.deepEqual(kinds("a **b c** *d* `e` ~~f~~ _g_ __h__"), [["bold", "b c"], ["italic", "d"], ["code", "e"], ["strike", "f"], ["italic", "g"], ["bold", "h"]]);
  assert.deepEqual(kinds("[[Shop/Colors|the colors]] [[Shop/Colors]]"), [["link", "the colors"], ["link", "Colors"]]);
  assert.equal(spans("[x](https://a.b/c_(d))")[0].href, "https://a.b/c_(d)");
  assert.deepEqual(kinds("`**no**` and **a `b` c**"), [["code", "**no**"], ["bold", "a b c"]]);
  for (const t of ["2 * 3 * 4", "snake_case_name", "** a **", "****", "\\*no\\*", "**open", "!(a.png)", "! [", "a*", "~~ ~~"]) assert.deepEqual(kinds(t), [], t);
  assert.deepEqual(kinds("see ![the total](a.png)!"), [["image", "the total"]]);
});

test("the piece around the cursor is left out", () => {
  assert.deepEqual(kinds("**a** `b`", 3), [["code", "b"]]);
  assert.equal(kinds("**a** `b`", 5).length, 2);
});

test("plain text has no marks", () => assert.equal(plainText("Turn on **Kettle `x`** in [s](http://a)\nnow"), "Turn on Kettle x in s now"));
