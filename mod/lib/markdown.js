// Reads a note into blocks and writes it back. Text here always has "\n" line ends; see merge.js for "\r\n".
// A block keeps its original lines in `src`. Only a block whose `src` is null is written from its parts,
// so a note that nobody edited comes back exactly as it was.

const FENCE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const HEADING = /^(#{1,6})(?:[ \t]+(.*))?$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const TASK = /^\[([ xX])\](?:[ \t]+(.*))?$/;
const QUOTE = /^ {0,3}> ?/;
const CALLOUT = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/;
const DIVIDER = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

let ids = 0;

export const isList = (type) => type === "todo" || type === "ul" || type === "ol";
export const isHeading = (type) => /^h[1-6]$/.test(type);

export function newBlock(type, text = "", props = {}) {
  return { id: `b${++ids}`, type, text, gap: [], src: null, adj: null, level: 0, ...props };
}

const blank = (line) => !line.trim();
const width = (space) => [...space].reduce((n, c) => (c === "\t" ? n + 4 - (n % 4) : n + 1), 0);

export function splitCells(line) {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (/(^|[^\\])\|$/.test(row)) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

const startsTable = (lines, i) =>
  lines[i].includes("|") && i + 1 < lines.length && lines[i + 1].includes("|") && DIVIDER.test(lines[i + 1].trim())
  && !/^\s/.test(lines[i]) && splitCells(lines[i]).length === splitCells(lines[i + 1]).length;

// Does line i start something that ends the paragraph above it?
function interrupts(lines, i) {
  const line = lines[i];
  if (blank(line) || HEADING.test(line) || FENCE.test(line) || QUOTE.test(line) || RULE.test(line) || startsTable(lines, i)) return true;
  const item = ITEM.exec(line);
  return Boolean(item && item[4]?.trim() && (!/\d/.test(item[2]) || parseInt(item[2], 10) === 1));
}

export function parse(text) {
  const lines = text.split("\n");
  const blocks = [];
  const doc = { blocks, tail: [], unit: "  " };
  let gap = [], i = 0, parents = [], unitKnown = false;
  const add = (type, body, from, props) => {
    const block = newBlock(type, body, { gap, src: lines.slice(from, i), adj: blocks.at(-1)?.id ?? null, ...props });
    blocks.push(block);
    gap = [];
    return block;
  };

  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) {
      i = end + 1;
      add("raw", lines.slice(0, i).join("\n"), 0);
    }
  }

  while (i < lines.length) {
    const line = lines[i], from = i;
    if (blank(line)) { gap.push(line); i++; continue; }
    const lead = /^\s*/.exec(line)[0];
    if (!lead) parents = ITEM.test(line) ? parents : [];
    let m;

    if ((m = FENCE.exec(line)) && !(m[2][0] === "`" && m[3].includes("`"))) {
      const close = new RegExp(`^\\s*${m[2][0]}{${m[2].length},}\\s*$`);
      i++;
      while (i < lines.length && !close.test(lines[i])) i++;
      const body = lines.slice(from + 1, i).map((l) => (l.startsWith(m[1]) ? l.slice(m[1].length) : l.trimStart()));
      if (i < lines.length) i++;
      add("code", body.join("\n"), from, { ind: m[1], fence: m[2], lang: m[3].trim(), level: parents.length });
      continue;
    }
    if ((m = HEADING.exec(line))) {
      i++;
      add(`h${m[1].length}`, m[2] ?? "", from);
      continue;
    }
    if (RULE.test(line)) { i++; add("hr", "", from); continue; }
    if ((m = ITEM.exec(line)) && (parents.length || width(m[1]) < 4)) {
      const w = width(m[1]);
      while (parents.length && w < parents.at(-1).w + 2) parents.pop();
      const parent = parents.at(-1), ordered = /\d/.test(m[2]);
      if (parent && !unitKnown && !parent.ordered) {
        doc.unit = m[1].includes("\t") ? "\t" : " ".repeat(Math.min(8, w - parent.w));
        unitKnown = true;
      }
      const task = ordered ? null : TASK.exec(m[4] ?? "");
      const body = [task ? task[2] ?? "" : m[4] ?? ""];
      i++;
      while (i < lines.length && !blank(lines[i]) && width(/^\s*/.exec(lines[i])[0]) > w
        && !ITEM.test(lines[i]) && !FENCE.test(lines[i]) && !/^\s*>/.test(lines[i])) body.push(lines[i++].trim());
      add(task ? "todo" : ordered ? "ol" : "ul", body.join("\n"), from, {
        level: parents.length, ind: m[1], marker: m[2], pad: m[3] ?? " ",
        ...(task ? { checked: task[1] !== " ", tick: task[1] === "X" ? "X" : "x" } : {}),
      });
      parents.push({ w, ordered });
      continue;
    }
    if (QUOTE.test(line)) {
      while (i < lines.length && QUOTE.test(lines[i])) i++;
      const body = lines.slice(from, i).map((l) => l.replace(QUOTE, ""));
      const call = CALLOUT.exec(body[0]);
      if (call) body[0] = call[3];
      add("quote", body.join("\n"), from, call ? { call: call[1], fold: call[2] } : {});
      continue;
    }
    if (startsTable(lines, i)) {
      i += 2;
      while (i < lines.length && !blank(lines[i]) && lines[i].includes("|") && !/^\s/.test(lines[i])) i++;
      const rows = lines.slice(from, i).filter((_, k) => k !== 1).map((src) => ({ src, cells: splitCells(src) }));
      const columns = rows[0].cells.length;
      for (const row of rows) while (row.cells.length < columns) row.cells.push("");
      add("table", "", from, { rows, divider: lines[from + 1] });
      continue;
    }
    i++;
    while (i < lines.length && !interrupts(lines, i)) i++;
    const own = lines.slice(from, i);
    // Indented text that belongs to no list item is code in Markdown. Text with uneven indents stays as it is.
    if ((!parents.length && width(lead) >= 4) || own.some((l) => /^\s*/.exec(l)[0] !== lead)) add("raw", own.join("\n"), from, { level: parents.length });
    else add("p", own.map((l) => l.slice(lead.length)).join("\n"), from, { ind: lead, level: lead ? parents.length : 0 });
  }
  doc.tail = gap;
  return doc;
}

export const renderRow = (cells) => `| ${cells.join(" | ")} |`;

// The lines of an edited block. `parents` holds the list items above it: [{ ind, marker }].
function write(block, doc, parents) {
  const lines = block.text.split("\n");
  if (isHeading(block.type)) return [`${"#".repeat(Number(block.type[1]))} ${lines.join(" ")}`];
  switch (block.type) {
    case "hr": return ["---"];
    case "code": {
      const longest = Math.max(0, ...[...block.text.matchAll(/`{3,}/g)].map((m) => m[0].length));
      const fence = block.fence?.[0] === "~" ? block.fence : "`".repeat(Math.max(block.fence?.length ?? 3, longest + 1, 3));
      const ind = block.ind ?? "";
      return [`${ind}${fence}${block.lang ?? ""}`, ...lines.map((l) => (l ? ind + l : l)), ind + fence];
    }
    case "quote": {
      if (block.call) lines[0] = `[!${block.call}]${block.fold ?? ""}${lines[0] ? ` ${lines[0]}` : ""}`;
      return lines.map((l) => (l ? `> ${l}` : ">"));
    }
    case "table": return [block.rows[0].src ?? renderRow(block.rows[0].cells), block.divider, ...block.rows.slice(1).map((r) => r.src ?? renderRow(r.cells))];
    case "todo": case "ul": case "ol": {
      const marker = block.marker ?? (block.type === "ol" ? "1." : "-");
      const box = block.type === "todo" ? `[${block.checked ? block.tick ?? "x" : " "}] ` : "";
      const hang = indentOf(block, doc, parents) + " ".repeat(marker.length + 1);
      return [`${indentOf(block, doc, parents)}${marker}${block.pad ?? " "}${box}${lines[0]}`, ...lines.slice(1).map((l) => hang + l)];
    }
    case "p": return lines.map((l) => (block.ind ?? "") + l);
    default: return lines;
  }
}

function indentOf(block, doc, parents) {
  if (block.ind != null) return block.ind;
  const parent = parents[block.level - 1];
  if (!parent) return "";
  return parent.ind + (/\d/.test(parent.marker) ? " ".repeat(parent.marker.length + 1) : doc.unit);
}

// New neighbors get a blank line between them, except list items and what is under or above a heading.
const needsBlank = (above, below) => !(isList(above.type) && isList(below.type)) && !isHeading(above.type) && !isHeading(below.type);

// Each block with the lines it takes in the file, blank lines above it first.
export function layout(doc) {
  const out = [], parents = [];
  let above = null;
  for (const block of doc.blocks) {
    if (block.type === "p" && block.src === null && !block.text.trim()) continue;
    const gap = [...block.gap];
    if (above && block.adj !== above.id && !gap.length && needsBlank(above, block)) gap.push("");
    if (!isList(block.type) && !block.ind) parents.length = 0;
    const own = block.src ?? write(block, doc, parents);
    if (isList(block.type)) {
      parents.length = Math.min(parents.length, block.level);
      parents[block.level] = { ind: indentOf(block, doc, parents), marker: block.marker ?? (block.type === "ol" ? "1." : "-") };
    }
    out.push({ block, gap: !above && block.adj !== null ? [] : gap, own });
    above = block;
  }
  return out;
}

export function serialize(doc) {
  const lines = layout(doc).flatMap((b) => [...b.gap, ...b.own]);
  return [...lines, ...doc.tail].join("\n");
}

const PICTURE = "png|jpe?g|gif|webp|bmp";
const PIECES = [
  // A path with spaces must have <> round it in Markdown. Many people leave them out, so that is read too.
  ["image", new RegExp(`!\\[([^\\]\\n]*)\\]\\((?:<([^<>\\n]+)>|((?:[^()<>\\n]|\\([^()\\n]*\\))*?\\.(?:${PICTURE}))|([^()\\s]+))(?:\\s+"[^"\\n]*")?\\)`, "yi"), (m) => m[1].trim() || fileName(m[2] ?? m[3] ?? m[4]), (m) => m[2] ?? m[3] ?? m[4]],
  ["image", new RegExp(`!\\[\\[([^\\]\\n|]+\\.(?:${PICTURE}))(?:\\|[^\\]\\n]*)?\\]\\]`, "yi"), (m) => fileName(m[1]), (m) => m[1]],
  ["code", /(`+)(?!`)(.+?)(?<!`)\1(?!`)/y, (m) => m[2].trim() || m[2]],
  ["link", /\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/y, (m) => m[2] ?? m[1].split("/").pop()],
  ["link", /\[([^\]\n]+)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)?)(?:\s+"[^"\n]*")?\)/y, (m) => m[1], (m) => m[2]],
  ["bold", /\*\*(?=[^\s*])(.*?[^\s])\*\*(?!\*)/y, (m) => m[1]],
  ["bold", /(?<!\w)__(?=[^\s_])(.*?[^\s])__(?!\w)/y, (m) => m[1]],
  ["strike", /~~(?=\S)(.*?[^\s])~~/y, (m) => m[1]],
  ["italic", /\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/y, (m) => m[1]],
  ["italic", /(?<!\w)_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/y, (m) => m[1]],
];

const fileName = (path) => path.split(/[\\/]/).pop();
const plain = (text) => spans(text).reduceRight((out, s) => out.slice(0, s.start) + s.label + out.slice(s.end), text);

// The formatted pieces in a line of text. The piece around `caret` is left out: it is being edited.
export function spans(text, caret = -1) {
  const out = [];
  for (let at = 0; at < text.length;) {
    const c = text[at];
    if (c === "\\") { at += 2; continue; }
    if (!"`[*_~!".includes(c) || (c === "[" && text[at - 1] === "!")) { at++; continue; }
    let hit = null;
    for (const [kind, re, label, href] of PIECES) {
      re.lastIndex = at;
      const m = re.exec(text);
      if (!m) continue;
      hit = { start: at, end: at + m[0].length, kind, label: kind === "code" || kind === "image" ? label(m) : plain(label(m)) };
      if (href) hit.href = href(m);
      break;
    }
    // Marks with nothing to close them are skipped as one run, so "****" is not read as two pieces.
    if (!hit) { const run = c; while (text[at] === run) at++; continue; }
    if (!(hit.start < caret && caret < hit.end)) out.push(hit);
    at = hit.end;
  }
  return out;
}

// A block's text with no marks, for lists of changes and for the count of items.
export const plainText = (text) => plain(text).replace(/\s+/g, " ").trim();
