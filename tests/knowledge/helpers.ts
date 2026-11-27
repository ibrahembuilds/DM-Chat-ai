import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Chunk, KnowledgeSource } from "@/lib/knowledge/types";

/** Points the data folder at a fresh temp dir. Call before touching any store. */
export function useTempDataDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dmaichat-test-"));
  process.env.DMAICHAT_DATA_DIR = dir;
  return dir;
}

export function source(partial: Partial<KnowledgeSource> & { id: string }): KnowledgeSource {
  return {
    kind: "text",
    title: partial.id,
    agentIds: "all",
    status: "ready",
    language: "en",
    maxPages: 50,
    pages: 1,
    chunks: 1,
    chars: 0,
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

export function chunk(sourceId: string, text: string, title = sourceId): Chunk {
  return { id: `${sourceId}-${Math.random().toString(36).slice(2, 8)}`, sourceId, title, text };
}
