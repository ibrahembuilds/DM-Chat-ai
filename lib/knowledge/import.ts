import { ImportError, pdfToText } from "./extract";
import { crawlSite, fetchPage } from "./fetch";
import { readKnowledge, runningImports, updateKnowledge } from "./store";
import { chunkText, detectLanguage } from "./text";
import type { Chunk, KnowledgeSource, SourceKind } from "./types";
import { KNOWLEDGE_LIMITS } from "./types";

// Adding sources to the knowledge library. Imports run in the background inside the server process;
// live progress ("12 of 50 pages") is kept in memory so we don't rewrite the file on every page.

const g = globalThis as unknown as { __dmaiImportProgress?: Map<string, string> };
export const importProgress: Map<string, string> = (g.__dmaiImportProgress ??= new Map());

const rid = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();

/** Who may use a source, checked: "all" or a list of agent ids. Requests come from outside, so never trust the shape. */
export function agentIdsOf(value: unknown): "all" | string[] {
  if (value === undefined || value === "all") return "all";
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return [...new Set(value as string[])];
  throw new ImportError("Choose which agents use this source.");
}

export function createSource(input: {
  kind: SourceKind;
  url?: string;
  title?: string;
  text?: string;
  fileName?: string;
  maxPages?: number;
  agentIds?: "all" | string[];
}): KnowledgeSource {
  if (!["website", "page", "pdf", "text"].includes(input.kind)) throw new ImportError("Pick a website, page, PDF or text.");
  if ((input.kind === "website" || input.kind === "page") && !/^https?:\/\//i.test(input.url ?? "")) {
    throw new ImportError("Add a web address that starts with http:// or https://.");
  }
  if (input.kind === "text" && !input.text?.trim()) throw new ImportError("Paste some text first.");
  const host = input.url ? new URL(input.url).host : "";
  const source: KnowledgeSource = {
    id: rid(),
    kind: input.kind,
    title: input.title?.trim() || (input.kind === "website" ? host : input.kind === "page" ? input.url! : input.fileName || "Pasted text"),
    ...(input.url ? { url: input.url } : {}),
    ...(input.fileName ? { fileName: input.fileName } : {}),
    ...(input.kind === "text" ? { text: input.text } : {}),
    agentIds: agentIdsOf(input.agentIds),
    status: "importing",
    language: "other",
    maxPages: Math.min(Math.max(1, Math.round(input.maxPages ?? KNOWLEDGE_LIMITS.defaultPages)), KNOWLEDGE_LIMITS.maxPages),
    pages: 0,
    chunks: 0,
    chars: 0,
    createdAt: now(),
  };
  updateKnowledge((k) => k.sources.push(source));
  return source;
}

/** Starts (or restarts) an import in the background. Throws if this source is already importing. */
export function startImport(id: string, pdfBytes?: Uint8Array): Promise<void> {
  if (runningImports.has(id)) throw new ImportError("Already importing");
  runningImports.add(id);
  updateKnowledge((k) => {
    const s = k.sources.find((x) => x.id === id);
    if (s) Object.assign(s, { status: "importing", error: undefined });
  });
  importProgress.set(id, "Starting…");
  return run(id, pdfBytes).finally(() => {
    runningImports.delete(id);
    importProgress.delete(id);
  });
}

export function deleteSource(id: string) {
  updateKnowledge((k) => {
    k.sources = k.sources.filter((s) => s.id !== id);
    k.chunks = k.chunks.filter((c) => c.sourceId !== id);
  });
}

type Doc = { title: string; url?: string; text: string };

async function collect(src: KnowledgeSource, pdfBytes?: Uint8Array): Promise<Doc[]> {
  switch (src.kind) {
    case "website":
      return crawlSite(src.url!, src.maxPages, (done, total) => importProgress.set(src.id, `${done} of ${total} pages`));
    case "page": {
      const p = await fetchPage(src.url!);
      return [{ title: p.title || src.title, url: p.url, text: p.text }];
    }
    case "pdf": {
      if (!pdfBytes) throw new ImportError("Upload the PDF again to re-import it.");
      const { pages } = await pdfToText(pdfBytes);
      if (pages.every((p) => !p.trim())) throw new ImportError("No text found in this PDF. It may be a scanned image.");
      return pages.map((text, i) => ({ title: `${src.title} · page ${i + 1}`, text })).filter((d) => d.text.trim());
    }
    case "text":
      return [{ title: src.title, text: src.text ?? "" }];
  }
}

async function run(id: string, pdfBytes?: Uint8Array) {
  const src = readKnowledge().sources.find((s) => s.id === id);
  if (!src) return;
  try {
    const docs = await collect(src, pdfBytes);
    const chunks: Chunk[] = docs.flatMap((d) => chunkText(d.text, { title: d.title || src.title, url: d.url })).map((c) => ({ ...c, id: rid(), sourceId: id }));
    if (chunks.length === 0) throw new ImportError("No text found to import.");
    const others = readKnowledge().chunks.filter((c) => c.sourceId !== id).length;
    if (others + chunks.length > KNOWLEDGE_LIMITS.maxChunks) throw new ImportError("The library is full (5,000 passages). Delete a source first.");
    const allText = docs.map((d) => d.text).join("\n");

    updateKnowledge((k) => {
      const s = k.sources.find((x) => x.id === id);
      if (!s) return; // deleted while importing: discard the result
      k.chunks = [...k.chunks.filter((c) => c.sourceId !== id), ...chunks];
      Object.assign(s, {
        status: "ready",
        error: undefined,
        language: detectLanguage(allText),
        pages: docs.length,
        chunks: chunks.length,
        chars: allText.length,
        importedAt: now(),
        // Swap the placeholder name (host or URL) for the page's own title; keep names the owner chose.
        ...(docs[0]?.title && src.url && s.title === (src.kind === "website" ? new URL(src.url).host : src.url) ? { title: docs[0].title } : {}),
      });
    });
  } catch (err) {
    const message = err instanceof ImportError ? err.message : "Something went wrong while importing. Try again.";
    updateKnowledge((k) => {
      const s = k.sources.find((x) => x.id === id);
      if (s) Object.assign(s, { status: "error", error: message });
    });
  }
}
