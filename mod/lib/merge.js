// Joins two versions of a note line by line. Text can appear twice after both sides change one line, but a line
// that one side added is never lost.

// Line ends and the byte order mark are taken off for editing and put back when the note is saved.
export function toLf(raw) {
  return raw.replace(/^\ufeff/, "").replace(/\r\n/g, "\n");
}

// `text` with the line ends of `raw`: each unchanged line keeps its own, new lines get the most common one.
export function keepEol(raw, text) {
  const bom = raw.startsWith("\ufeff") ? "\ufeff" : "";
  const old = raw.slice(bom.length).split("\n");
  const crlf = old.slice(0, -1).filter((l) => l.endsWith("\r")).length;
  if (!crlf) return bom + text;
  if (crlf === old.length - 1) return bom + text.replace(/\n/g, "\r\n");
  const usual = crlf * 2 >= old.length - 1 ? "\r" : "";
  const plain = old.map((l, i) => (i < old.length - 1 ? l.replace(/\r$/, "") : l)), next = text.split("\n");
  const ends = next.map(() => usual);
  let a = 0, b = 0;
  const same = (to) => { while (a < to) { if (a < old.length - 1) ends[b] = old[a].endsWith("\r") ? "\r" : ""; a++; b++; } };
  for (const h of diff(plain, next)) { same(h.a0); a = h.a1; b = h.b1; }
  same(plain.length);
  return bom + next.map((l, i) => (i < next.length - 1 ? l + ends[i] : l)).join("\n");
}

// Above this many comparisons the changed middle part counts as one change.
const MOST = 4e6;

// The changed parts between two lists of lines: a[a0..a1) became b[b0..b1).
export function diff(a, b) {
  let lo = 0, ea = a.length, eb = b.length;
  while (lo < ea && lo < eb && a[lo] === b[lo]) lo++;
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  if (lo === ea && lo === eb) return [];
  const n = ea - lo, m = eb - lo;
  if (!n || !m || n * m > MOST) return [{ a0: lo, a1: ea, b0: lo, b1: eb }];
  const w = m + 1, best = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    best[i * w + j] = a[lo + i] === b[lo + j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  }
  const out = [];
  let i = 0, j = 0, open = null;
  while (i < n || j < m) {
    if (i < n && j < m && a[lo + i] === b[lo + j]) { open = null; i++; j++; continue; }
    if (!open) out.push(open = { a0: lo + i, a1: lo + i, b0: lo + j, b1: lo + j });
    if (j >= m || (i < n && best[(i + 1) * w + j] >= best[i * w + j + 1])) open.a1 = lo + ++i; else open.b1 = lo + ++j;
  }
  return out;
}

const starts = (part, all) => part.every((l, k) => l === all[k]);
const item = (line) => /^\s*([-*+]|\d+[.)])\s/.test(line);
const row = (line) => /^\s*\|/.test(line);
const divider = (line = "") => /^\s*\|?[\s:|-]*-[\s:|-]*$/.test(line);

// Two parts need a blank line between them, but not inside a list, a table, a quote or a code block.
function apart(above, below) {
  const a = above.at(-1), b = below[0];
  if (!a.trim() || !b.trim() || (item(a) && item(b)) || (a.startsWith(">") && b.startsWith(">"))) return false;
  if (row(a) && row(b) && !divider(below[1])) return false;
  return above.filter((l) => /^\s*(```|~~~)/.test(l)).length % 2 === 0;
}

export function merge3(base, mine, theirs) {
  if (mine === theirs || base === theirs) return mine;
  if (base === mine) return theirs;
  const b = base.split("\n");
  const gone = new Set(), added = new Map();
  for (const [who, text] of [mine, theirs].entries()) {
    const lines = text.split("\n");
    for (const h of diff(b, lines)) {
      for (let k = h.a0; k < h.a1; k++) gone.add(k);
      if (h.b1 === h.b0) continue;
      if (!added.has(h.a0)) added.set(h.a0, []);
      added.get(h.a0).push({ who, replaces: h.a1 > h.a0, lines: lines.slice(h.b0, h.b1) });
    }
  }
  const out = [];
  for (let k = 0; k <= b.length; k++) {
    const here = added.get(k) ?? [];
    const [m, t] = [here.find((x) => x.who === 0), here.find((x) => x.who === 1)];
    // Both sides added the same: it is there once. An equal line further down does not count, because "check price"
    // can belong under two items.
    if (m && t && starts(t.lines, m.lines)) t.lines = [];
    else if (m && t && starts(m.lines, t.lines)) m.lines = [];
    // New lines go above a changed line at the same place; else mine go first.
    here.sort((x, y) => x.replaces - y.replaces || x.who - y.who);
    // Two tables or two paragraphs must not run together.
    if (m?.lines.length && t?.lines.length && m.replaces === t.replaces && apart([...out, ...m.lines], t.lines)) m.lines.push("");
    for (const x of here) out.push(...x.lines);
    if (k < b.length && !gone.has(k)) out.push(b[k]);
  }
  return out.join("\n");
}
