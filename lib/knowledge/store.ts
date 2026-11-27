import fs from "node:fs";
import path from "node:path";
import type { KnowledgeFile } from "./types";

// The knowledge library lives in its own file next to db.json, so big libraries never slow down the inbox.
// Same approach as lib/store.ts: parsed once, cached in memory, re-read only if the file changes on disk.

type Cache = { file: KnowledgeFile; path: string; mtimeMs: number; rev: number };
const g = globalThis as unknown as { __dmaiKnowledge?: Cache; __dmaiKnowledgeBoot?: string; __dmaiKnowledgeRev?: number; __dmaiImports?: Set<string> };
g.__dmaiKnowledgeBoot ??= Date.now().toString(36);

/** Source ids with an import running in this process (see lib/knowledge/import.ts). */
export const runningImports: Set<string> = (g.__dmaiImports ??= new Set());

const filePath = () => path.join(process.env.DMAICHAT_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data"), "knowledge.json");
const empty = (): KnowledgeFile => ({ version: 1, sources: [], chunks: [] });

// Only ever goes up, even when the cache is dropped, so a revision never points at old data.
const nextRev = () => (g.__dmaiKnowledgeRev = (g.__dmaiKnowledgeRev ?? 0) + 1);

function remember(file: KnowledgeFile, p: string) {
  g.__dmaiKnowledge = { file, path: p, mtimeMs: fs.statSync(p).mtimeMs, rev: nextRev() };
}

export function readKnowledge(): KnowledgeFile {
  const p = filePath();
  const cached = g.__dmaiKnowledge;
  if (!fs.existsSync(p)) {
    if (cached?.path === p) return cached.file;
    const file = empty();
    g.__dmaiKnowledge = { file, path: p, mtimeMs: 0, rev: nextRev() };
    return file;
  }
  if (cached?.path === p && cached.mtimeMs === fs.statSync(p).mtimeMs) return cached.file;

  const firstLoad = !cached || cached.path !== p;
  const file = JSON.parse(fs.readFileSync(p, "utf8")) as KnowledgeFile;
  if (firstLoad) {
    // An import can't survive a restart. Say so instead of spinning forever.
    for (const s of file.sources) {
      if (s.status === "importing" && !runningImports.has(s.id)) {
        s.status = "error";
        s.error = "Import was interrupted. Re-import it.";
        s.progress = undefined;
      }
    }
  }
  remember(file, p);
  return file;
}

export function writeKnowledge(file: KnowledgeFile) {
  const p = filePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(file));
  fs.renameSync(tmp, p);
  remember(file, p);
}

/** Read, change and save in one step. */
export function updateKnowledge<T>(fn: (k: KnowledgeFile) => T): T {
  const file = readKnowledge();
  let result: T;
  try {
    result = fn(file);
  } catch (err) {
    g.__dmaiKnowledge = undefined;
    throw err;
  }
  writeKnowledge(file);
  return result;
}

/** Changes on every write. Part of API ETags and the search index's cache key. */
export function knowledgeRevision() {
  readKnowledge();
  return `${g.__dmaiKnowledgeBoot}-${g.__dmaiKnowledge?.rev ?? 0}`;
}

/** Forget the in-memory copy (tests use this to simulate a restart). */
export function resetKnowledgeCache() {
  g.__dmaiKnowledge = undefined;
}
