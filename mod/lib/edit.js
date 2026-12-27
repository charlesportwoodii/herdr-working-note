// What each key and typing rule does to the blocks. Every function changes `doc` and returns the new cursor
// { id, at, row?, col? }, or null when nothing applies and the text field does its usual thing.
import { isHeading, isList, newBlock, parse, renderRow, spans } from "./markdown.js";

const at = (doc, id) => doc.blocks.findIndex((b) => b.id === id);
const end = (block) => ({ id: block.id, at: block.text.length });
const touch = (block, changes = {}) => Object.assign(block, changes, { src: null });

// A block of a new kind needs a blank line between it and its neighbors, as a new block does.
function retype(doc, i, changes) {
  touch(doc.blocks[i], { ...changes, adj: "new" });
  if (doc.blocks[i + 1]) doc.blocks[i + 1].adj = "new";
}

const STARTS = [
  [/^\[( |x|X|)\] $/, (m) => ({ type: "todo", checked: /x/i.test(m[1]), marker: "-" }), ["p", "ul"]],
  [/^[-*+] $/, () => ({ type: "ul", marker: "-" }), ["p"]],
  [/^(\d{1,9}[.)]) $/, (m) => ({ type: "ol", marker: m[1] }), ["p"]],
  [/^(#{1,3}) $/, (m) => ({ type: `h${m[1].length}` }), ["p"]],
  [/^> $/, () => ({ type: "quote" }), ["p"]],
  [/^```$/, () => ({ type: "code", lang: "" }), ["p"]],
];

// The operator typed: `text` is the field's new text. A cursor comes back only when a rule changed the block.
export function typed(doc, id, text, caret) {
  const i = at(doc, id), b = doc.blocks[i];
  touch(b, { text });
  if (b.type === "p" && text === "---") {
    retype(doc, i, { type: "hr", text: "" });
    const next = newBlock("p", "", { gap: [""] });
    doc.blocks.splice(i + 1, 0, next);
    return end(next);
  }
  const before = text.slice(0, caret);
  for (const [re, props, from] of STARTS) {
    const m = re.exec(before);
    if (!m || !from.includes(b.type)) continue;
    const next = props(m);
    retype(doc, i, { text: text.slice(caret), pad: " ", ind: b.type === "p" ? null : b.ind, level: b.type === "p" ? 0 : b.level, ...next });
    return { id, at: 0 };
  }
  return null;
}

function toText(doc, i) {
  retype(doc, i, { type: "p", ind: null, level: 0, checked: undefined });
  settle(doc, i + 1);
  return { id: doc.blocks[i].id, at: 0 };
}

// The items under item i, which move with it.
function under(doc, i) {
  let n = i + 1;
  while (n < doc.blocks.length && isList(doc.blocks[n].type) && doc.blocks[n].level > doc.blocks[i].level) n++;
  return n;
}

function shift(doc, i, by) {
  const last = under(doc, i);
  for (let k = i; k < last; k++) touch(doc.blocks[k], { level: Math.max(0, doc.blocks[k].level + by), ind: null });
}

const deepest = (doc, i) => {
  const above = doc.blocks[i - 1];
  return above && (isList(above.type) || above.level) ? above.level + 1 : 0;
};

// After the item above went away, an item can be too deep. Bring it up with everything under it.
function settle(doc, i) {
  while (doc.blocks[i] && isList(doc.blocks[i].type) && doc.blocks[i].level > deepest(doc, i)) {
    const next = under(doc, i);
    shift(doc, i, deepest(doc, i) - doc.blocks[i].level);
    i = next;
  }
}

const number = (block) => parseInt(block.marker ?? "1", 10);

function sibling(doc, i, by) {
  for (let k = i + by; doc.blocks[k] && isList(doc.blocks[k].type) && doc.blocks[k].level >= doc.blocks[i].level; k += by) {
    if (doc.blocks[k].level === doc.blocks[i].level) return doc.blocks[k].type === "ol" ? k : -1;
  }
  return -1;
}

// A new number after item i, and the items below counted on. A list that uses "1." everywhere stays like that.
function countOn(doc, i, fresh) {
  const b = doc.blocks[i], above = sibling(doc, i, -1), below = sibling(doc, i, 1);
  const same = [above, below].some((k) => k >= 0 && number(doc.blocks[k]) === number(b));
  let n = number(b) + (same ? 0 : 1);
  fresh.marker = n + b.marker.replace(/\d+/, "");
  if (same) return;
  for (let k = below; k >= 0 && number(doc.blocks[k]) === n; k = sibling(doc, k, 1)) touch(doc.blocks[k], { marker: ++n + doc.blocks[k].marker.replace(/\d+/, "") });
}

export function enter(doc, id, from, to = from) {
  const i = at(doc, id), b = doc.blocks[i];
  const before = b.text.slice(0, from), after = b.text.slice(to);
  if (b.type === "raw") { touch(b, { text: `${before}\n${after}` }); return { id, at: from + 1 }; }
  if (b.type === "code" || b.type === "quote") {
    // Enter on an empty last line leaves.
    if (!after && (!before || before.endsWith("\n"))) {
      touch(b, { text: before.replace(/\n$/, "") });
      const next = newBlock("p", "", { gap: [""] });
      doc.blocks.splice(i + 1, 0, next);
      return end(next);
    }
    touch(b, { text: `${before}\n${after}` });
    return { id, at: from + 1 };
  }
  if (isList(b.type) && !before && !after) {
    if (!b.level) return toText(doc, i);
    shift(doc, i, -1);
    return { id, at: 0 };
  }
  if (isHeading(b.type) && !before && after) {
    doc.blocks.splice(i, 0, newBlock("p", "", { gap: b.gap }));
    return { id, at: 0 };
  }
  const next = newBlock(isList(b.type) ? b.type : "p", after);
  if (isList(b.type)) {
    const child = doc.blocks[i + 1], deeper = !after && child && isList(child.type) && child.level > b.level;
    Object.assign(next, { level: deeper ? child.level : b.level, ind: deeper ? child.ind : b.ind, marker: deeper ? child.marker : b.marker, pad: " " });
    if (deeper) next.type = child.type;
    if (next.type === "todo") next.checked = false;
    if (isList(doc.blocks[i - 1]?.type)) next.gap = [...b.gap];
    if (next.type === "ol" && !deeper) countOn(doc, i, next);
  } else next.gap = isHeading(b.type) ? [] : [""];
  touch(b, { text: before });
  doc.blocks.splice(i + 1, 0, next);
  return { id: next.id, at: 0 };
}

// Backspace with the cursor at the start of a block.
export function backspace(doc, id) {
  const i = at(doc, id), b = doc.blocks[i], above = doc.blocks[i - 1];
  if (isList(b.type) && b.level) { shift(doc, i, -1); return { id, at: 0 }; }
  if (b.type === "raw") return null;
  if (b.type !== "p") return toText(doc, i);
  if (!above) return null;
  if (above.type === "hr") { doc.blocks.splice(i - 1, 1); return { id, at: 0 }; }
  if (!b.text) {
    doc.blocks.splice(i, 1);
    settle(doc, i);
    if (above.type !== "table") return end(above);
    const row = above.rows.length - 1, col = above.rows[row].cells.length - 1;
    return { id: above.id, row, col, at: above.rows[row].cells[col].length };
  }
  if (["table", "code", "raw"].includes(above.type)) return null;
  const join = above.text.length;
  touch(above, { text: above.text + (isHeading(above.type) ? b.text.replace(/\n/g, " ") : b.text) });
  doc.blocks.splice(i, 1);
  return { id: above.id, at: join };
}

export function indent(doc, id, by) {
  const i = at(doc, id), b = doc.blocks[i];
  if (!isList(b.type)) return null;
  const level = Math.max(0, Math.min(deepest(doc, i), b.level + by));
  if (level !== b.level) { shift(doc, i, level - b.level); settle(doc, i + 1); }
  return { id };
}

export function tick(doc, id) {
  const b = doc.blocks[at(doc, id)];
  if (b?.type !== "todo") return null;
  touch(b, { checked: !b.checked });
  return { id };
}

// Pastes text with several lines as blocks. Null: the field pastes it as plain text.
export function pasteMarkdown(doc, id, from, to, text) {
  const i = at(doc, id), b = doc.blocks[i];
  if (!text.includes("\n") || ["code", "quote", "raw", "table"].includes(b.type)) return null;
  const fresh = parse(text).blocks;
  if (!fresh.length) return null;
  fresh[0].gap = [];
  fresh[0].adj = "paste";
  const before = b.text.slice(0, from), after = b.text.slice(to);
  const inList = isList(b.type) && isList(fresh[0].type);
  if (inList && b.level) for (const f of fresh) if (isList(f.type)) touch(f, { level: f.level + b.level, ind: null });
  const rest = after ? [newBlock(isList(b.type) ? b.type : "p", after, isList(b.type) ? { level: b.level, ind: b.ind, marker: b.marker, checked: false } : {})] : [];
  const empty = !before && (b.type === "p" || inList);
  if (!empty) touch(b, { text: before });
  if (empty && !isList(doc.blocks[i - 1]?.type)) fresh[0].gap = b.gap;
  doc.blocks.splice(empty ? i : i + 1, empty ? 1 : 0, ...fresh, ...rest);
  const last = fresh.at(-1);
  return last.type === "table" || last.type === "hr" ? tailText(doc, last.id) : end(last);
}

// Takes blocks out. The blank lines above them stay above what comes next.
function cut(doc, from, to = from) {
  const [first] = doc.blocks.splice(from, to - from + 1), next = doc.blocks[from];
  if (next && first.gap.length > next.gap.length) next.gap = first.gap;
}

export function removeBlocks(doc, from, to) {
  cut(doc, from, to);
  settle(doc, from);
  ensureText(doc);
  const next = doc.blocks[Math.min(from, doc.blocks.length - 1)];
  return { id: next.id, at: 0, ...(next.type === "table" ? { row: 0, col: 0 } : {}) };
}

export function clearDone(doc) {
  let n = 0;
  for (let i = doc.blocks.length - 1; i >= 0; i--) {
    if (doc.blocks[i].type !== "todo" || !doc.blocks[i].checked) continue;
    cut(doc, i);
    settle(doc, i);
    n++;
  }
  ensureText(doc);
  return n;
}

// An empty note still needs a line to type in.
export function ensureText(doc) {
  if (!doc.blocks.length) doc.blocks.push(newBlock("p"));
  return doc;
}

// An empty line below block `id`, or at the end of the note. An empty line that is there already is used.
export function tailText(doc, id = doc.blocks.at(-1)?.id) {
  const i = at(doc, id), below = doc.blocks[i + 1] ?? (i === doc.blocks.length - 1 ? doc.blocks[i] : null);
  if (below?.type === "p" && !below.text) return { id: below.id, at: 0 };
  const next = newBlock("p", "", { gap: [""] });
  doc.blocks.splice(i + 1, 0, next);
  return end(next);
}

const MARK = { bold: "**", italic: "*", code: "`", strike: "~~" };

// Puts marks around the selection, or takes them off. With no selection the cursor goes between new marks.
export function format(text, from, to, kind) {
  const mark = MARK[kind];
  const on = spans(text).find((s) => s.kind === kind && s.start <= from && to <= s.end && (from !== to || (s.start < from && to < s.end)));
  if (on) {
    const size = kind === "code" ? /^`+/.exec(text.slice(on.start))[0].length : mark.length;
    const inner = text.slice(on.start + size, on.end - size);
    return { text: text.slice(0, on.start) + inner + text.slice(on.end), start: on.start, end: on.start + inner.length };
  }
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  if (text.slice(from, to).includes("\n")) return null;
  return { text: text.slice(0, from) + mark + text.slice(from, to) + mark + text.slice(to), start: from + mark.length, end: to + mark.length };
}

export function setCell(doc, id, row, col, text) {
  const b = doc.blocks[at(doc, id)], r = b.rows[row];
  // A bare "|" would end the cell.
  r.cells[col] = text.replace(/\s*\n\s*/g, " ").replace(/(?<!\\)\|/g, "\\|");
  r.src = renderRow(r.cells.map((c) => c.trim()));
  b.src = null;
}

const cell = (b, row, col) => ({ id: b.id, row, col, at: b.rows[row].cells[col].length });

// The cell before or after. After the last cell a new row starts.
export function nextCell(doc, id, row, col, by) {
  const b = doc.blocks[at(doc, id)], width = b.rows[0].cells.length, n = row * width + col + by;
  if (n < 0) return cell(b, 0, 0);
  if (n >= b.rows.length * width) {
    b.rows.push({ src: null, cells: Array(width).fill("") });
    b.src = null;
  }
  return cell(b, Math.floor(n / width), n % width);
}

// Enter goes one row down. From the last row it leaves the table.
export function belowCell(doc, id, row, col) {
  const b = doc.blocks[at(doc, id)];
  return row + 1 < b.rows.length ? cell(b, row + 1, col) : tailText(doc, id);
}

// Backspace in an empty row removes it, but never the head row.
export function removeRow(doc, id, row) {
  const b = doc.blocks[at(doc, id)];
  if (!row || b.rows[row].cells.some((c) => c.trim())) return null;
  b.rows.splice(row, 1);
  b.src = null;
  return cell(b, row - 1, b.rows[0].cells.length - 1);
}
