import { PDFDocument, rgb } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __setLookup } from "@/lib/knowledge/fetch";
import { createSource, deleteSource, startImport } from "@/lib/knowledge/import";
import { readKnowledge, resetKnowledgeCache, updateKnowledge } from "@/lib/knowledge/store";
import { KNOWLEDGE_LIMITS } from "@/lib/knowledge/types";
import { chunk, useTempDataDir } from "./helpers";

const FAQ = "## Refunds\nThe 12-Week Program can be refunded within 14 days.\n\n## Hours\nSupport is open Monday to Friday, 9am to 5pm.";

beforeEach(() => {
  useTempDataDir();
  resetKnowledgeCache();
  __setLookup(async () => ["93.184.216.34"]);
});
afterEach(() => vi.unstubAllGlobals());

const get = (id: string) => readKnowledge().sources.find((s) => s.id === id);

describe("import pipeline", () => {
  it("imports pasted text", async () => {
    const s = createSource({ kind: "text", title: "FAQ", text: FAQ });
    expect(s.status).toBe("importing");
    await startImport(s.id);
    const done = get(s.id)!;
    expect(done.status).toBe("ready");
    expect(done.chunks).toBeGreaterThan(0);
    expect(done.language).toBe("en");
    expect(done.chars).toBe(FAQ.length);
    expect(readKnowledge().chunks.filter((c) => c.sourceId === s.id).length).toBe(done.chunks);
  });

  it("names a single page after its title, unless the owner named it", async () => {
    vi.stubGlobal("fetch", async () => new Response("<title>Pricing</title><p>Family plan costs $299 a month.</p>", { headers: { "content-type": "text/html" } }));
    const auto = createSource({ kind: "page", url: "https://example.com/pricing" });
    await startImport(auto.id);
    expect(get(auto.id)!.title).toBe("Pricing");
    const named = createSource({ kind: "page", url: "https://example.com/pricing", title: "Our prices" });
    await startImport(named.id);
    expect(get(named.id)!.title).toBe("Our prices");
  });

  it("only accepts 'all' or a list of agent ids for who may use a source", () => {
    expect(createSource({ kind: "text", text: FAQ, agentIds: ["sales", "sales"] }).agentIds).toEqual(["sales"]);
    expect(() => createSource({ kind: "text", text: FAQ, agentIds: "wholesales" as never })).toThrow("Choose which agents use this source.");
    expect(() => createSource({ kind: "text", text: FAQ, agentIds: [1] as never })).toThrow("Choose which agents use this source.");
  });

  it("refuses unknown source types instead of saving them", () => {
    expect(() => createSource({ kind: "video" as never, text: FAQ })).toThrow("Pick a website, page, PDF or text.");
    expect(readKnowledge().sources).toHaveLength(0);
  });

  it("pdf with no text → error", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]).drawRectangle({ x: 10, y: 10, width: 50, height: 50, color: rgb(0, 0, 0) });
    const s = createSource({ kind: "pdf", title: "scan.pdf" });
    await startImport(s.id, await doc.save());
    expect(get(s.id)!.status).toBe("error");
    expect(get(s.id)!.error).toBe("No text found in this PDF. It may be a scanned image.");
  });

  it("rejects a second import of the same source while one is running", async () => {
    let release!: () => void;
    vi.stubGlobal("fetch", () => new Promise<Response>((r) => (release = () => r(new Response("<title>T</title><p>Hello there friends</p>", { headers: { "content-type": "text/html" } })))));
    const s = createSource({ kind: "page", url: "https://example.com/a" });
    const first = startImport(s.id);
    expect(() => startImport(s.id)).toThrow("Already importing");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    release();
    await first;
    expect(get(s.id)!.status).toBe("ready");
  });

  it("deleting during an import leaves nothing behind", async () => {
    let release!: () => void;
    vi.stubGlobal("fetch", () => new Promise<Response>((r) => (release = () => r(new Response("<title>T</title><p>Hello there friends</p>", { headers: { "content-type": "text/html" } })))));
    const s = createSource({ kind: "page", url: "https://example.com/a" });
    const pending = startImport(s.id);
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    deleteSource(s.id);
    release();
    await pending;
    expect(get(s.id)).toBeUndefined();
    expect(readKnowledge().chunks.some((c) => c.sourceId === s.id)).toBe(false);
  });

  it("stops when the library is full", async () => {
    updateKnowledge((k) => {
      k.sources.push({ ...createSourceShape("big") });
      for (let i = 0; i < KNOWLEDGE_LIMITS.maxChunks; i++) k.chunks.push(chunk("big", `passage ${i}`));
    });
    const s = createSource({ kind: "text", title: "More", text: FAQ });
    await startImport(s.id);
    expect(get(s.id)!.status).toBe("error");
    expect(get(s.id)!.error).toBe("The library is full (5,000 passages). Delete a source first.");
  });

  it("re-importing pasted text replaces its passages", async () => {
    const s = createSource({ kind: "text", title: "FAQ", text: FAQ });
    await startImport(s.id);
    updateKnowledge((k) => (k.sources.find((x) => x.id === s.id)!.text = "## Prices\nCoaching is $199 per month."));
    await startImport(s.id);
    const texts = readKnowledge().chunks.filter((c) => c.sourceId === s.id).map((c) => c.text).join(" ");
    expect(texts).toContain("$199");
    expect(texts).not.toContain("14 days");
  });
});

function createSourceShape(id: string) {
  return { id, kind: "text" as const, title: id, agentIds: "all" as const, status: "ready" as const, language: "en", maxPages: 50, pages: 1, chunks: KNOWLEDGE_LIMITS.maxChunks, chars: 0, createdAt: new Date().toISOString() };
}
