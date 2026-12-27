// Pictures in a note: which file a link means, how large the picture is, and the Markdown for a new one.
import { spans } from "./markdown.js";

const NAME = /\.(png|jpe?g|gif|webp|bmp)$/i;
export const isPicture = (path) => NAME.test(path);
export const extension = (path) => NAME.exec(path)?.[1].toLowerCase();

// The picture links in a block, in order.
export function linksIn(block) {
  if (["code", "raw", "hr"].includes(block.type)) return [];
  const texts = block.type === "table" ? block.rows.flatMap((r) => r.cells) : [block.text];
  return texts.flatMap((t) => spans(t)).filter((s) => s.kind === "image").map((s) => s.href);
}

function tidy(path) {
  const out = [];
  for (const part of path.split("/")) {
    if (part === ".." && out.length > 1) out.pop();
    else if (part !== "." && part !== ".." && (part || !out.length)) out.push(part);
  }
  return out.join("/");
}

// The files that a link can mean, best first; or `why` it is not shown.
// Nothing here may reach the network: a note must not make this computer call a server.
export function locate(href, folder, home) {
  let path = href.trim();
  if (/^file:/i.test(path)) path = path.replace(/^file:(\/\/(localhost)?(?=\/))?/i, "").replace(/^\/(?=[A-Za-z]:)/, "");
  else if (/^[a-z][a-z\d+.-]+:/i.test(path)) return { why: "Pictures from the web are not loaded" };
  path = path.replace(/\\/g, "/");
  const forms = [path];
  try { if (decodeURIComponent(path) !== path) forms.push(decodeURIComponent(path).replace(/\\/g, "/")); } catch { /* a plain "%" in the name */ }
  if (forms.some((p) => p.startsWith("//"))) return { why: "Pictures on the network are not loaded" };
  if (!isPicture(path)) return { why: "Not a PNG, JPEG, GIF, WebP or BMP picture" };
  return { paths: forms.flatMap((p) => {
    if (p.startsWith("~/")) return [tidy(home + p.slice(1))];
    if (/^([A-Za-z]:)?\//.test(p)) return [tidy(p)];
    return p.includes("/") ? [tidy(`${folder}/${p}`)] : [`${folder}/${p}`, `${folder}/attachments/${p}`];
  }) };
}

// Width and height from the first bytes of the file; null when it is not a picture.
export function measure(b) {
  const be = (i) => (b[i] << 8) | b[i + 1], le = (i) => b[i] | (b[i + 1] << 8), is = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  let w = 0, h = 0;
  if (b[0] === 0x89 && is(1, "PNG")) { w = be(16) * 65536 + be(18); h = be(20) * 65536 + be(22); }
  else if (is(0, "GIF8")) { w = le(6); h = le(8); }
  else if (is(0, "BM")) { w = le(18) + le(20) * 65536; h = Math.abs(le(22) | (le(24) << 16)); }
  else if (is(0, "RIFF") && is(8, "WEBP")) {
    if (is(12, "VP8X")) { w = 1 + le(24) + b[26] * 65536; h = 1 + le(27) + b[29] * 65536; }
    else if (is(12, "VP8L")) { w = 1 + (le(21) & 0x3fff); h = 1 + (((b[24] & 0xf) << 10) | (b[23] << 2) | (b[22] >> 6)); }
    else { w = le(26) & 0x3fff; h = le(28) & 0x3fff; }
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const kind = b[i + 1];
      if (kind === 0xff) { i++; continue; }
      if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) { h = be(i + 5); w = be(i + 7); break; }
      i += 2 + be(i + 2);
    }
  }
  return w > 0 && h > 0 ? { w, h } : null;
}

// Fits a picture in a box. It never grows.
export function fitIn(size, width, height) {
  const k = Math.min(1, width / size.w, height / size.h);
  return { w: Math.max(1, Math.round(size.w * k)), h: Math.max(1, Math.round(size.h * k)) };
}

// A short name for the content. The end of a PNG holds check numbers, so any change of a pixel changes it.
export function sign(b) {
  let h = 0x811c9dc5 ^ b.length;
  const add = (x) => { h = Math.imul(h ^ x, 0x01000193) >>> 0; };
  for (let i = 0, step = Math.max(1, Math.floor(b.length / 4096)); i < b.length; i += step) add(b[i]);
  for (let i = Math.max(0, b.length - 64); i < b.length; i++) add(b[i]);
  return h.toString(36);
}

export const signText = (text) => sign([...text].map((c) => c.charCodeAt(0) & 0xffff));

export function markdownFor(path, label) {
  const target = /[\s()]/.test(path) ? `<${path}>` : path;
  return `![${label.replace(/[[\]\n]/g, " ").trim()}](${target})`;
}
