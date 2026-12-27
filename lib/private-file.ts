import fs from "node:fs";
import path from "node:path";

// A small JSON file in the data folder that only this server's user may read: sign-ins and hashed access keys.
// Kept apart from db.json so nothing that shows, exports or resets the main data can touch it.

type Cached = { path: string; mtime: number; data: unknown };
const g = globalThis as unknown as { __dmaichatFiles?: Map<string, Cached> };
const cache = (g.__dmaichatFiles ??= new Map());

export function privateFile<T>(name: string, empty: () => T) {
  const at = () => path.join(process.env.DMAICHAT_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data"), name);
  const keep = (p: string, mtime: number, data: T) => (cache.set(name, { path: p, mtime, data }), data);

  /** The shared copy. Don't change it: use update(). */
  function read(): T {
    const p = at();
    const mtime = fs.statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    const had = cache.get(name);
    if (had?.path === p && had.mtime === mtime) return had.data as T;
    return keep(p, mtime, mtime ? (JSON.parse(fs.readFileSync(p, "utf8")) as T) : empty());
  }

  /** Changes the file. Everything here is synchronous, so two requests can't overwrite each other's change. */
  function update<R>(fn: (data: T) => R): R {
    const data = structuredClone(read());
    const result = fn(data);
    const p = at();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    // Written next to it first, so a crash halfway never leaves a broken file.
    fs.writeFileSync(`${p}.tmp`, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(`${p}.tmp`, p);
    keep(p, fs.statSync(p).mtimeMs, data);
    return result;
  }

  return { exists: () => fs.existsSync(at()), read, update };
}
