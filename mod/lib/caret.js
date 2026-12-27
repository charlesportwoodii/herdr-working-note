// Herdr does not say where a field wraps its lines. This estimates it, so that Up and Down can go from one block
// to the next with the cursor at the same place across.

const CLASSES = [[/[ilj.,:;'|!]/, 0.27], [/[frt()[\]{}\-"`*/\\ ]/, 0.36], [/[mwMW@%]/, 0.86], [/[A-Z]/, 0.67], [/[\u2e80-\uffff]/, 1]];
const charWidth = (c, mono) => (mono ? 0.6 : CLASSES.find(([re]) => re.test(c))?.[1] ?? 0.57);

// The width of each character in em. A formatted piece spreads its label over its characters.
export function widths(text, pieces = [], mono = false) {
  const w = Array.from({ length: text.length }, (_, i) => charWidth(text[i], mono));
  for (const p of pieces) {
    const label = [...p.label].reduce((n, c) => n + charWidth(c, p.kind === "code"), p.kind === "code" ? 0.5 : 0);
    for (let i = p.start; i < p.end; i++) w[i] = label / (p.end - p.start);
  }
  return w;
}

export function wrap(text, w, width) {
  const lines = [];
  let from = 0;
  for (const part of text.split("\n")) {
    const end = from + part.length;
    let start = from, x = 0;
    for (const word of part.match(/\S+\s*|\s+/g) ?? []) {
      let size = 0;
      for (let i = 0; i < word.length; i++) size += w[from + i];
      if (x && x + size > width) { lines.push({ start, end: from }); start = from; x = 0; }
      x += size;
      from += word.length;
    }
    lines.push({ start, end });
    from = end + 1;
  }
  return lines;
}

// `count` is the number of lines on screen. The width is changed until the estimate has as many.
export function fit(text, w, width, count) {
  let best = wrap(text, w, width);
  for (let k = 1; k <= 12 && best.length !== count; k++) {
    const next = wrap(text, w, width * (best.length > count ? 1 + k * 0.03 : 1 - k * 0.03));
    if (Math.abs(next.length - count) < Math.abs(best.length - count)) best = next;
  }
  return best;
}

export function xAt(lines, w, caret) {
  let n = lines.findLastIndex((l) => caret >= l.start);
  if (n < 0) n = 0;
  let x = 0;
  for (let i = lines[n].start; i < caret; i++) x += w[i];
  return { line: n, x };
}

export function atX(line, w, x) {
  let i = line.start, sum = 0;
  while (i < line.end && sum + w[i] / 2 < x) sum += w[i++];
  return i;
}

// The cursor in a text that another writer changed, when the text before or after the cursor is the same.
export function follow(before, after, caret) {
  if (before.slice(0, caret) === after.slice(0, caret)) return caret;
  const rest = before.length - caret;
  if (before.slice(caret) === after.slice(after.length - rest)) return after.length - rest;
  return Math.min(caret, after.length);
}
