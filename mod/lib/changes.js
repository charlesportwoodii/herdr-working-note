// What the other side changed in a note since the operator last marked it as seen.
// A record is { text, fresh: [key], gone: [{ key, lines, label, after }] }.
import { parse, serialize, isList, plainText } from "./markdown.js";

const MOST = 100;

const label = (b) => {
  if (b.type === "table") return `table ${b.rows[0].cells.map((c) => plainText(c).trim()).join(", ")}`;
  if (b.type === "code" || b.type === "raw") return `${b.type === "code" ? "code " : ""}${b.text.trim().split("\n")[0]}`;
  return plainText(b.text);
};

// Two blocks with one key are the same item. A tick and a new level do not make an item new.
export function keyOf(block) {
  const kind = isList(block.type) ? "li" : block.type;
  const text = block.type === "table" ? block.rows.map((r) => r.cells.join("|")).join("\n") : block.text;
  return `${kind}:${text}`;
}

const items = (text) => parse(text).blocks.filter((b) => b.type !== "hr" && (b.text?.trim() || b.type === "table"));

export const newRecord = (text) => ({ text, fresh: [], gone: [] });
export const count = (record) => record.fresh.length + record.gone.length;

// The other side changed the file from `oldText` to `newText`.
export function outside(record, oldText, newText) {
  const old = items(oldText), now = items(newText);
  const left = new Map();
  for (const b of old) left.set(keyOf(b), (left.get(keyOf(b)) ?? 0) + 1);
  const fresh = new Set(record.fresh);
  let gone = [...record.gone];
  for (const b of now) {
    const key = keyOf(b), n = left.get(key) ?? 0;
    if (n) { left.set(key, n - 1); continue; }
    // An item that comes back is not a removed item any more, and not a new one.
    if (gone.some((g) => g.key === key)) gone = gone.filter((g) => g.key !== key);
    else fresh.add(key);
  }
  old.forEach((b, i) => {
    const key = keyOf(b), n = left.get(key) ?? 0;
    if (!n) return;
    left.set(key, n - 1);
    if (fresh.delete(key)) return;
    // A table with one changed cell is not a removed table.
    const like = (list) => list.filter((n) => n.type === "table" && n.rows[0].cells.join("|") === b.rows[0].cells.join("|")).length;
    if (b.type === "table" && like(now) >= like(old)) return;
    gone.push({ key, lines: b.src, label: label(b), level: b.level, after: old.slice(Math.max(0, i - 5), i).reverse().map(keyOf) });
  });
  return { text: newText, fresh: [...fresh].slice(-MOST), gone: gone.slice(-MOST) };
}

// The operator changed the note to `newText`.
export function mine(record, newText) {
  const keys = new Set(items(newText).map(keyOf));
  return { text: newText, fresh: record.fresh.filter((k) => keys.has(k)), gone: record.gone.filter((g) => !keys.has(g.key)) };
}

// Puts a removed item back below the nearest old neighbor that is still there.
export function restore(record, index, text) {
  const item = record.gone[index];
  if (!item) return { record, text };
  const doc = parse(text), keys = doc.blocks.map(keyOf);
  let at = -1;
  for (const key of item.after) { at = keys.indexOf(key); if (at >= 0) break; }
  if (at < 0 && item.after.length) at = doc.blocks.findLastIndex((b) => isList(b.type));
  const back = parse(item.lines.join("\n")).blocks.map((b) => ({ ...b, gap: [], adj: "back" }));
  // Not between the neighbor and the items under it.
  if (at >= 0 && isList(back[0].type)) while (isList(doc.blocks[at + 1]?.type) && doc.blocks[at + 1].level > (item.level ?? 0)) at++;
  doc.blocks.splice(at < 0 ? (item.after.length ? doc.blocks.length : 0) : at + 1, 0, ...back);
  const next = serialize(doc);
  return { record: { text: next, fresh: record.fresh, gone: record.gone.filter((_, i) => i !== index) }, text: next };
}
