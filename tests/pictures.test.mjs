// Picture links, and the copies that the panel makes to show them. All pictures are made up.
import "./support/hook.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { parse, spans } from "../mod/lib/markdown.js";
import { fitIn, linksIn, locate, markdownFor, measure, sign } from "../mod/lib/pictures.js";

globalThis.H = { io: 1, wait: (ms) => new Promise((done) => setTimeout(done, ms)), disk: new Map(), agents: [], bytes: new Map() };
const { Pictures } = await import("../mod/pictures.js");

const hrefs = (text) => linksIn(parse(text).blocks[0]);
const png = (w, h, seed = 0) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, seed]);

for (const [name, text, want] of [
  ["plain", "- [ ] Look ![total](shots/a.png) here", ["shots/a.png"]],
  ["spaces without <>", "![x](C:/my shots/order page.png)", ["C:/my shots/order page.png"]],
  ["spaces and brackets", "![](<C:/s/Screenshot (3).png>)", ["C:/s/Screenshot (3).png"]],
  ["brackets without <>", "![](C:/s/Screenshot (3).PNG)", ["C:/s/Screenshot (3).PNG"]],
  ["a Windows path", "![x](C:\\shots\\a.png)", ["C:\\shots\\a.png"]],
  ["a title", '![x](a.png "The total")', ["a.png"]],
  ["an embed with a width", "![[kettle.png|200]]", ["kettle.png"]],
  ["two", "![a](a.png) and ![b](b.jpg)", ["a.png", "b.jpg"]],
  ["text between brackets is not a path", "![a](foo) text (b.png)", ["foo"]],
  ["in a table", "| a | b |\n| - | - |\n| ![x](a.png) | ![y](b.png) |", ["a.png", "b.png"]],
  ["not in inline code", "`![x](a.png)`", []],
  ["not in a code block", "```\n![x](a.png)\n```", []],
  ["an embedded note is not a picture", "![[Kettle]]", []],
  ["a normal link", "[x](a.png)", []],
]) test(`picture links: ${name}`, () => assert.deepEqual(hrefs(text), want));

test("a picture without words shows its file name", () => assert.equal(spans("![](shots/a_b_c.png)")[0].label, "a_b_c.png"));

for (const [href, want] of [
  ["a.png", ["C:/n/a.png", "C:/n/attachments/a.png"]],
  ["../x/./a.png", ["C:/x/a.png"]],
  ["../../../../a.png", ["C:/a.png"]],
  ["~/a.png", ["C:/u/a.png"]],
  ["C:\\t\\a.png", ["C:/t/a.png"]],
  ["file:///C:/t/a.png", ["C:/t/a.png"]],
  ["s/order%20page.png", ["C:/n/s/order%20page.png", "C:/n/s/order page.png"]],
  ["s/100%.png", ["C:/n/s/100%.png"]],
]) test(`the file for ${href}`, () => assert.deepEqual(locate(href, "C:/n", "C:/u").paths, want));

for (const href of ["https://x.test/a.png", "HTTP://x.test/a.png", "data:image/png;base64,AA", "//server/share/a.png", "\\\\server\\share\\a.png", "file://server/share/a.png", "file:////server/a.png", "%5C%5Cserver/a.png", "%2F%2Fserver/a.png", "/\\server/a.png"])
  test(`never loaded: ${href}`, () => assert.ok(locate(href, "C:/n", "C:/u").why, JSON.stringify(locate(href, "C:/n", "C:/u"))));
test("a program is never a picture", () => assert.ok(locate("C:/t/a.png.exe", "C:/n", "C:/u").why));

test("sizes", () => {
  assert.deepEqual(measure(png(1600, 500)), { w: 1600, h: 500 });
  assert.deepEqual(measure(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 1, 0, 2, 0, 3])), { w: 512, h: 256 });
  assert.equal(measure(Uint8Array.from([1, 2, 3])), null);
  assert.equal(measure(new Uint8Array()), null);
});
test("a picture gets smaller to fit, never larger", () => {
  assert.deepEqual(fitIn({ w: 1600, h: 500 }, 320, 300), { w: 320, h: 100 });
  assert.deepEqual(fitIn({ w: 80, h: 40 }, 320, 300), { w: 80, h: 40 });
  assert.deepEqual(fitIn({ w: 300, h: 3000 }, 320, 300), { w: 30, h: 300 });
});
test("a change of the last bytes gives another name", () => assert.notEqual(sign(png(10, 10, 1)), sign(png(10, 10, 2))));
test("a new link can be read again", () => {
  for (const p of ["C:/s/Screenshot (3).png", "a.png", "C:/my shots/a.png"]) assert.deepEqual(hrefs(markdownFor(p, "Order [new]")), [p]);
});

const shown = () => [...H.bytes.keys()].filter((p) => p.startsWith("C:/h/working-note/shown/"));
async function pictures(files) {
  H.bytes = new Map(Object.entries(files)); H.exec = null;
  const p = new Pictures("C:/h/working-note"); await p.start(); return p;
}
test("a copy is made for the note in view, and deleted when the link goes", async () => {
  const p = await pictures({ "C:/u/n/a.png": png(100, 50), "C:/h/working-note/shown/left-over.png": png(1, 1) });
  assert.deepEqual(shown(), []);
  assert.equal(await p.look(parse("![x](a.png)"), "C:/u/n"), true);
  assert.deepEqual(p.get("a.png").size, { w: 100, h: 50 });
  assert.deepEqual(shown(), [p.get("a.png").file]);
  assert.equal(`C:/h/${p.get("a.png").asset}`, p.get("a.png").file);
  await p.look(parse("text"), "C:/u/n"); await H.wait(2100); await p.look(parse("text"), "C:/u/n");
  assert.deepEqual(shown(), []);
  assert.ok(H.bytes.has("C:/u/n/a.png"));
});
test("a picture that changes, comes late or is broken", async () => {
  const p = await pictures({ "C:/u/n/bad.png": Uint8Array.from([1, 2, 3]) }), doc = parse("![x](a.png) ![y](bad.png)"), again = () => { p.at = 0; for (const x of p.all.values()) x.again = 0; return p.look(doc, "C:/u/n"); };
  await again();
  assert.equal(p.get("a.png").why, "Picture not found"); assert.match(p.get("bad.png").why, /not a picture/);
  H.bytes.set("C:/u/n/a.png", png(10, 10, 1)); assert.equal(await again(), true);
  const first = p.get("a.png").file; assert.ok(first);
  assert.equal(await again(), false);
  H.bytes.set("C:/u/n/a.png", png(10, 10, 2)); assert.equal(await again(), true);
  assert.notEqual(p.get("a.png").file, first);
});
test("the same link in another folder is another picture", async () => {
  const p = await pictures({ "C:/u/n/a.png": png(10, 10, 1), "C:/u/m/a.png": png(20, 20, 2) }), doc = parse("![x](a.png)");
  await p.look(doc, "C:/u/n"); await p.look(doc, "C:/u/m");
  assert.deepEqual(p.get("a.png").size, { w: 20, h: 20 });
});
test("a file outside the home folder is copied in; quotes in its name stay text", async () => {
  const p = await pictures({}), calls = [];
  H.exec = async (_c, a) => { calls.push(a.at(-1)); const to = /Copy\(.*, '([^']+)', \$true\)/.exec(a.at(-1))[1]; H.bytes.set(to, png(30, 30)); return { code: 0, stdout: "", stderr: "" }; };
  await p.look(parse("![x](<D:/it's; x/a.png>)"), "C:/u/n");
  assert.deepEqual(p.get("D:/it's; x/a.png").size, { w: 30, h: 30 });
  assert.match(calls[0], /'D:\/it''s; x\/a\.png'/);
  assert.equal(shown().length, 1);
  H.exec = null;
});
test("at close no copy stays", async () => {
  const p = await pictures({ "C:/u/n/a.png": png(10, 10) });
  await p.look(parse("![x](a.png)"), "C:/u/n"); await p.close();
  assert.deepEqual(shown(), []);
});
