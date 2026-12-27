// Shows the pictures of the open note. Herdr draws only pictures in its own folder (`asset` is the path from there), so each one is copied to
// working-note/shown, and the copy is deleted when the note does not show it any more.
import * as fs from "fs/promises";
import { exec, home } from "herdr";
import { extension, linksIn, locate, measure, sign, signText } from "./lib/pictures.js";
import { slash } from "./lib/state.js";

const MOST = 12;
const LARGEST = 25 * 1024 * 1024;
const AGAIN_MS = 15000;
const SLOW_AGAIN_MS = 60000;
const FREE_MS = 2000;

export const quote = (s) => `'${s.replace(/'/g, "''")}'`;
export const powershell = (script, timeout = 15000) =>
  exec("powershell", ["-NoProfile", "-Sta", "-Command", `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`], { timeout });

export class Pictures {
  constructor(dir) {
    this.dir = `${dir}/shown`;
    this.all = new Map();
    this.at = 0;
    this.busy = false;
    this.old = [];
  }

  // Copies that were left when Herdr stopped suddenly.
  async start() {
    await fs.mkdir(this.dir, { recursive: true });
    for (const name of await fs.readdir(this.dir)) await fs.unlink(`${this.dir}/${name}`).catch(() => {});
  }

  get(href) { return this.all.get(href); }

  // Loads what the note needs now and lets go of the rest. Gives true when something to draw changed.
  async look(doc, folder) {
    this.sweep();
    const now = Date.now(), links = [...new Set((doc?.blocks ?? []).flatMap(linksIn))], key = `${folder}\n${links.join("\n")}`;
    if (this.busy || (key === this.key && now < this.at)) return false;
    this.busy = true;
    this.key = key;
    this.at = now + AGAIN_MS;
    let changed = false;
    try {
      if (folder !== this.folder) { for (const p of this.all.values()) this.free(p.file); this.all.clear(); this.folder = folder; changed = true; }
      for (const [href, p] of this.all) if (!links.includes(href)) { this.all.delete(href); this.free(p.file); changed = true; }
      for (const [i, href] of links.entries()) {
        const old = this.all.get(href);
        if (old && now < old.again) continue;
        const next = i < MOST ? await this.load(href, folder) : { why: `Only the first ${MOST} pictures are shown` };
        if (old?.file && old.file !== next.file) this.free(old.file);
        changed ||= !old || old.file !== next.file || old.why !== next.why;
        this.all.set(href, next);
      }
    } finally { this.busy = false; }
    return changed;
  }

  async load(href, folder) {
    const found = locate(href, folder, slash(home()));
    if (found.why) return { why: found.why, again: Infinity };
    for (const path of found.paths) {
      const slow = !path.toLowerCase().startsWith(`${slash(home()).toLowerCase()}/`), again = Date.now() + (slow ? SLOW_AGAIN_MS : AGAIN_MS);
      const bytes = await this.read(path, slow);
      if (!bytes) continue;
      if (bytes.length > LARGEST) return { why: "The picture is larger than 25 MB", path, again };
      const size = measure(bytes);
      if (!size) return { why: "This file is not a picture that can be shown", path, again };
      const name = `${signText(path)}-${sign(bytes)}.${extension(path)}`, file = `${this.dir}/${name}`;
      try { if (!(await fs.exists(file))) await fs.writeFile(file, bytes); } catch (e) { return { why: `Cannot show the picture. ${e?.message ?? e}`, path, again }; }
      return { path, file, asset: `working-note/shown/${name}`, size, again };
    }
    return { why: "Picture not found", path: found.paths[0], again: Date.now() + AGAIN_MS };
  }

  // Herdr reads files only in the home folder of the person. A file elsewhere is copied in first.
  async read(path, slow) {
    try { return await fs.readFile(path); } catch { if (!slow) return null; }
    const copy = `${this.dir}/in-${signText(path)}`;
    const r = await (/^[A-Za-z]:/.test(path)
      ? powershell(`if (!(Test-Path -LiteralPath ${quote(path)} -PathType Leaf)) { exit 3 }; [IO.File]::Copy(${quote(path)}, ${quote(copy)}, $true)`)
      : exec("cp", ["--", path, copy], { timeout: 15000 })).catch(() => null);
    if (r?.code !== 0) return null;
    try { return await fs.readFile(copy); } catch { return null; } finally { await fs.unlink(copy).catch(() => {}); }
  }

  // The frame on the screen can still use the copy for a moment.
  free(file) {
    if (file) this.old.push({ file, at: Date.now() + FREE_MS });
  }

  sweep() {
    const now = Date.now(), due = this.old.filter((o) => now >= o.at);
    if (this.busy || !due.length) return;
    this.old = this.old.filter((o) => now < o.at);
    for (const { file } of due) if (![...this.all.values()].some((p) => p.file === file)) fs.unlink(file).catch(() => {});
  }

  async close() { await Promise.all([...this.all.values(), ...this.old].filter((p) => p.file).map((p) => fs.unlink(p.file).catch(() => {}))); }
}

// Opens a picture in the person's own program for pictures. locate() lets only picture files through.
export const openPicture = (path) => (/^[A-Za-z]:/.test(path)
  ? powershell(`Start-Process -FilePath ${quote(path.replace(/\//g, "\\"))}`)
  : exec("sh", ["-c", 'command -v open >/dev/null && open "$1" || xdg-open "$1"', "sh", path], { timeout: 15000 }));

// Saves the picture on the clipboard as a PNG at `path`. Picture files that were copied are not copied again.
// Gives the paths to link to, or null when the clipboard holds no picture.
export const PASTE = (path) => `Add-Type -AssemblyName System.Windows.Forms, System.Drawing;
$c=[Windows.Forms.Clipboard];
if ($c::ContainsFileDropList()) { $c::GetFileDropList(); exit 0 };
if (!$c::ContainsImage()) { exit 3 };
$i=$c::GetImage(); [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName(${quote(path)}));
$i.Save(${quote(path)}, [Drawing.Imaging.ImageFormat]::Png); ${quote(path)}`;
export async function pastePicture(path) {
  if (!/^[A-Za-z]:/.test(path)) throw new Error("Pasting a picture works only on Windows. Drop the file here.");
  const r = await powershell(PASTE(path));
  if (r.code === 3) return null;
  if (r.code !== 0) throw new Error(r.stderr.trim());
  return r.stdout.split(/\r?\n/).filter(Boolean).map(slash);
}
