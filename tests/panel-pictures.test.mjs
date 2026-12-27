// Pasting and dropping pictures in the panel, with a fake clipboard.
import test from "node:test";
import assert from "node:assert/strict";
import { wait, TEA, MILK, cx, open } from "./support/panel.mjs";

test("a pasted screenshot is linked in the note, at the cursor", async () => {
  const p = await open({ [TEA]: "- [ ] Check the total\n" }, { A: { note: TEA, project: "x" } }, "A");
  p.editor.toEnd(cx);
  let script = ""; H.exec = async (_c, a) => { if (!a.at(-1).includes("Clipboard")) throw new Error("no such program"); script = a.at(-1); return { code: 0, stdout: `${/Save\('([^']+)'/.exec(script)[1]}\r\n`, stderr: "" }; };
  p.pastePicture(cx); await wait(900); H.exec = null;
  assert.match(H.disk.get(TEA), /^- \[ \] Check the total !\[Screenshot\]\(attachments\/Tea-\d{4}-\d\d-\d\d-\d{6}\.png\)\n$/);
});
test("a paste with no picture changes nothing, and an error is shown", async () => {
  const p = await open({ [TEA]: "- a\n" }, { A: { note: TEA, project: "x" } }, "A");
  H.exec = async () => ({ code: 3, stdout: "", stderr: "" }); p.pastePicture(cx); await wait(50);
  assert.equal(p.pictureTrouble, null);
  H.exec = async () => ({ code: 1, stdout: "", stderr: "disk full" }); p.pastePicture(cx); await wait(700); H.exec = null;
  assert.match(p.pictureTrouble, /disk full/); assert.equal(H.disk.get(TEA), "- a\n");
});
test("a paste that ends after a switch does not change the other note", async () => {
  const p = await open({ [TEA]: "- a\n", [MILK]: "- m\n" }, { A: { note: TEA, project: "x" }, B: { note: MILK, project: "y" } }, "A");
  H.exec = async () => { await wait(600); return { code: 0, stdout: "C:/n/attachments/x.png", stderr: "" }; };
  p.pastePicture(cx); H.focus = "B"; await wait(1500); H.exec = null;
  assert.equal(p.file.path, MILK); assert.equal(H.disk.get(MILK), "- m\n"); assert.match(p.pictureTrouble, /x\.png/);
});
test("dropped files: pictures are linked, others are not", async () => {
  const p = await open({ [TEA]: "- a\n" }, { A: { note: TEA, project: "x" } }, "A");
  p.editor.toEnd(cx); p.addPictures(["C:\\my shots\\a.png", "C:\\x.exe"], cx);
  for (let n = 0; n < 40 && H.disk.get(TEA) === "- a\n"; n++) await wait(100);
  assert.equal(H.disk.get(TEA), "- a ![a.png](<C:/my shots/a.png>)\n");
});
