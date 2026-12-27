// Puts the panel in Herdr, or takes it out. Usage: node tools/install.mjs [--home <Herdr home>] [--layout <name>] [--remove]
import { cpSync, copyFileSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ID = "working-note";
const KEY = "alt-n";
const BLOCK = { id: ID, type: "block", content: { mod: ID }, size: { px: 390 }, min: 300, max: 900, padding: [1, 0] };

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const hit = find(child, id); if (hit) return hit; }
  return null;
}

// Beside the terminals: at the end of the row "sheet", else at the end of the outer row.
export function addToLayout(layout) {
  const next = structuredClone(layout);
  if (find(next, ID)) return next;
  const sheet = find(next, "sheet");
  const row = sheet?.type === "row" ? sheet : next.type === "row" ? next : null;
  if (!row?.children) throw new Error("This layout has no row to put the panel in.");
  row.children.push(structuredClone(BLOCK));
  return next;
}

export function removeFromLayout(layout) {
  const next = structuredClone(layout);
  const walk = (node) => {
    if (!node?.children) return;
    node.children = node.children.filter((c) => c.id !== ID);
    node.children.forEach(walk);
  };
  walk(next);
  return next;
}

const TOGGLE = `layout.toggle:${ID}`;

// A key that does something else already stays as it is.
export function addKeys(keys) {
  const now = keys.global?.[KEY];
  if (now !== undefined) return { keys, note: now === TOGGLE ? null : `${KEY} is in use already. Pick another key for "${TOGGLE}" in keys.json.` };
  return { keys: { ...keys, global: { ...keys.global, [KEY]: TOGGLE } }, note: null };
}

export function removeKeys(keys) {
  return { ...keys, global: Object.fromEntries(Object.entries(keys.global ?? {}).filter(([, v]) => v !== TOGGLE)) };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

// Writes a changed JSON file. The old one stays beside it, with the date in its name.
function change(path, edit) {
  const old = readFileSync(path, "utf8"), before = JSON.parse(old), after = edit(before);
  if (same(before, after)) return false;
  copyFileSync(path, `${path}.before-working-note-${stamp()}`);
  writeFileSync(path, `${JSON.stringify(after, null, 2)}${old.endsWith("\n") ? "\n" : ""}`);
  return true;
}

function main(args) {
  const at = args.indexOf("--home"), home = at >= 0 ? args[at + 1] : join(homedir(), ".config", "herdr-app");
  const remove = args.includes("--remove");
  if (!home || !existsSync(join(home, "mods"))) throw new Error(`No Herdr home at ${home}`);
  const target = join(home, "mods", ID), from = join(fileURLToPath(new URL("..", import.meta.url)), "mod"), keys = join(home, "keys.json");
  const name = args.includes("--layout") ? args[args.indexOf("--layout") + 1] : JSON.parse(readFileSync(join(home, "shared.json"), "utf8")).layout;
  const layouts = join(home, "layouts");
  const layout = join(layouts, `${name}.json`);
  if (!existsSync(layout)) throw new Error(`No layout at ${layout}`);
  if (remove) {
    // A layout that is not in use can hold the panel too.
    for (const file of readdirSync(layouts).filter((f) => f.endsWith(".json"))) {
      if (change(join(layouts, file), removeFromLayout)) console.log(`Took the panel out of ${join(layouts, file)}`);
    }
    if (existsSync(keys)) change(keys, removeKeys);
    if (existsSync(target)) { rmSync(target, { recursive: true }); console.log(`Removed ${target}`); }
    console.log(`Your notes and ${join(home, ID)} stay.`);
    return;
  }
  // The files first: a layout must not name a mod that is not there.
  if (existsSync(target)) rmSync(target, { recursive: true });
  cpSync(from, target, { recursive: true });
  console.log(`Copied the mod to ${target}`);
  console.log(change(layout, addToLayout) ? `Put the panel in ${layout}` : `The panel is already in ${layout}`);
  if (!existsSync(keys)) return;
  const { note } = addKeys(JSON.parse(readFileSync(keys, "utf8")));
  change(keys, (k) => addKeys(k).keys);
  console.log(note ?? `${KEY} shows and hides the panel`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
