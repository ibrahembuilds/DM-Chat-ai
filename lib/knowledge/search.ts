import { knowledgeRevision, readKnowledge } from "./store";
import { tokenize } from "./text";
import type { Chunk, KnowledgeSource, Passage } from "./types";
import { KNOWLEDGE_LIMITS } from "./types";

// BM25 keyword ranking over the library's passages. The index lives in memory and is rebuilt
// whenever the library changes. To swap in semantic search later, keep this function's signature.

const K1 = 1.2;
const B = 0.75;

type Indexed = { chunk: Chunk; tf: Map<string, number>; len: number };
type Index = { rev: string; docs: Indexed[]; df: Map<string, number>; avgLen: number; sources: Map<string, KnowledgeSource> };

const g = globalThis as unknown as { __dmaiKnowledgeIndex?: Index };

function index(): Index {
  const rev = knowledgeRevision();
  if (g.__dmaiKnowledgeIndex?.rev === rev) return g.__dmaiKnowledgeIndex;
  const k = readKnowledge();
  const sources = new Map(k.sources.map((s) => [s.id, s]));
  const df = new Map<string, number>();
  const docs: Indexed[] = [];
  for (const chunk of k.chunks) {
    if (sources.get(chunk.sourceId)?.status !== "ready") continue;
    const terms = tokenize(`${chunk.title} ${chunk.text}`);
    const tf = new Map<string, number>();
    for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    docs.push({ chunk, tf, len: terms.length });
  }
  const avgLen = docs.reduce((n, d) => n + d.len, 0) / (docs.length || 1);
  g.__dmaiKnowledgeIndex = { rev, docs, df, avgLen, sources };
  return g.__dmaiKnowledgeIndex;
}

/** Can this agent use this source? No agentId = the owner's view (everything). */
function allowed(s: KnowledgeSource | undefined, agentId?: string | null) {
  if (!s || s.status !== "ready") return false;
  if (agentId === undefined || s.agentIds === "all") return true;
  return agentId !== null && s.agentIds.includes(agentId);
}

export function searchKnowledge(query: string, opts: { agentId?: string | null; k?: number } = {}): Passage[] {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0) return [];
  const { docs, df, avgLen, sources } = index();
  const n = docs.length;
  const scored: Passage[] = [];
  for (const d of docs) {
    if (!allowed(sources.get(d.chunk.sourceId), opts.agentId)) continue;
    let score = 0;
    for (const t of terms) {
      const f = d.tf.get(t);
      if (!f) continue;
      const idf = Math.log(1 + (n - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      score += (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / avgLen));
    }
    if (score > 0) {
      const c = d.chunk;
      scored.push({ chunkId: c.id, sourceId: c.sourceId, title: c.title, ...(c.url ? { url: c.url } : {}), text: c.text, score });
    }
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, opts.k ?? KNOWLEDGE_LIMITS.promptPassages);
}

/** Languages of the ready sources this agent may use, e.g. ["en", "ar"]. */
export function libraryLanguages(agentId?: string | null): string[] {
  return [...new Set(readKnowledge().sources.filter((s) => allowed(s, agentId)).map((s) => s.language))];
}
