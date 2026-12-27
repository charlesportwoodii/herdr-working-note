// One note on disk. It knows the text both sides had last (`base`) and the operator's text now (`mine`).
import { readTextFile, writeTextFile } from "herdr";
import { keepEol, merge3, toLf } from "./lib/merge.js";

export class NoteFile {
  // `on.theirs(file, before, after, merged)` runs when the other side changed the file; `on.saved(file)` after a save.
  constructor(path, on) {
    this.path = path;
    this.on = on;
    this.raw = null;
    this.base = this.mine = "";
    this.missing = false;
    this.error = null;
    this.queue = Promise.resolve();
  }

  get dirty() { return this.mine !== this.base; }

  // Reads and saves never overlap.
  next(work) {
    const run = this.queue.then(work);
    this.queue = run.catch(() => {});
    return run;
  }

  open() {
    return this.next(async () => {
      this.take(await this.read(), true);
    });
  }

  async read() {
    try {
      const raw = await readTextFile(this.path);
      if (this.error?.kind === "read") this.error = null;
      return raw;
    } catch (e) {
      this.error = { kind: "read", text: `Cannot read this file. ${e?.message ?? e}` };
      return undefined;
    }
  }

  // Takes in the text on disk. True when it differs from the text read last.
  take(raw, first = false) {
    if (raw === undefined) return false;
    this.missing = raw === null;
    if (raw === null || raw === this.raw) return false;
    const before = this.base, theirs = toLf(raw);
    const merged = first ? theirs : merge3(before, this.mine, theirs);
    this.raw = raw;
    this.base = theirs;
    this.mine = merged;
    if (!first && before !== theirs) this.on.theirs(this, before, theirs, merged);
    return true;
  }

  poll() {
    return this.next(async () => { this.take(await this.read()); });
  }

  // Saves only over the text read last. When the file changed in between, both texts are joined first.
  save() {
    return this.next(async () => {
      for (let tries = 0; tries < 6 && this.dirty && !this.missing; tries++) {
        const text = this.mine, out = keepEol(this.raw ?? "", text);
        try {
          await writeTextFile(this.path, out, this.raw);
          this.raw = out;
          this.base = text;
          if (this.error?.kind === "write") this.error = null;
          this.on.saved(this);
        } catch (e) {
          const raw = await this.read();
          if (raw === undefined) return;
          if (!this.take(raw)) {
            if (!this.missing) this.error = { kind: "write", text: `Cannot save this file. Your text is still here. ${e?.message ?? e}` };
            return;
          }
        }
      }
    });
  }

  // Makes a file that is gone again, with the text in the panel.
  create() {
    return this.next(async () => {
      try {
        const text = this.mine, out = keepEol(this.raw ?? "", text);
        await writeTextFile(this.path, out, null);
        this.raw = out;
        this.base = text;
        this.missing = false;
        this.error = null;
        this.on.saved(this);
      } catch (e) {
        this.error = { kind: "write", text: `Cannot make this file. ${e?.message ?? e}` };
      }
    });
  }
}
