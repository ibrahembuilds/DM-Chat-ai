// Shapes for the knowledge library: your website, pages, PDFs and pasted text, split into passages.
// Stored in its own file (.data/knowledge.json), separate from the main data, so the app stays fast.

export type SourceKind = "website" | "page" | "pdf" | "text";

export interface KnowledgeSource {
  id: string;
  kind: SourceKind;
  title: string;
  url?: string;
  fileName?: string;
  /** Only for kind "text": the pasted content, so it can be edited and re-imported. */
  text?: string;
  /** Which agents may use it. */
  agentIds: "all" | string[];
  status: "importing" | "ready" | "error";
  error?: string;
  /** Shown while importing, e.g. "12 of 50 pages". */
  progress?: string;
  /** Main language, detected from the text (e.g. "en", "ar"). */
  language: string;
  /** Websites: how many pages to read at most. */
  maxPages: number;
  pages: number;
  chunks: number;
  chars: number;
  createdAt: string;
  importedAt?: string;
}

/** One passage of about 1,000 characters. */
export interface Chunk {
  id: string;
  sourceId: string;
  title: string;
  url?: string;
  text: string;
}

export interface KnowledgeFile {
  version: 1;
  sources: KnowledgeSource[];
  chunks: Chunk[];
}

/** A search result handed to an agent. */
export interface Passage {
  chunkId: string;
  sourceId: string;
  title: string;
  url?: string;
  text: string;
  score: number;
}

export const KNOWLEDGE_LIMITS = {
  defaultPages: 50,
  maxPages: 200,
  delayMs: 300,
  timeoutMs: 10_000,
  pdfBytes: 20 * 1024 * 1024,
  maxChunks: 5000,
  chunkChars: 1000,
  overlapChars: 150,
  promptPassages: 6,
  toolPassages: 5,
} as const;
