import { beforeEach, describe, expect, it } from "vitest";
import { knowledgeRevision, readKnowledge, resetKnowledgeCache, updateKnowledge } from "@/lib/knowledge/store";
import { source, useTempDataDir } from "./helpers";

beforeEach(() => {
  useTempDataDir();
  resetKnowledgeCache();
});

describe("knowledge store", () => {
  it("starts empty and saves changes", () => {
    expect(readKnowledge()).toEqual({ version: 1, sources: [], chunks: [] });
    updateKnowledge((k) => k.sources.push(source({ id: "a" })));
    resetKnowledgeCache();
    expect(readKnowledge().sources.map((s) => s.id)).toEqual(["a"]);
  });

  it("marks imports interrupted by a restart as errors", () => {
    updateKnowledge((k) => k.sources.push(source({ id: "a", status: "importing" })));
    resetKnowledgeCache(); // simulate a server restart
    const s = readKnowledge().sources[0];
    expect(s.status).toBe("error");
    expect(s.error).toBe("Import was interrupted. Re-import it.");
  });

  it("changes the revision on every write", () => {
    const before = knowledgeRevision();
    updateKnowledge((k) => k.sources.push(source({ id: "a" })));
    expect(knowledgeRevision()).not.toBe(before);
  });

  it("never reuses a revision after the cache is dropped", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      updateKnowledge((k) => k.sources.push(source({ id: `s${i}` })));
      seen.add(knowledgeRevision());
      resetKnowledgeCache();
      expect(() =>
        updateKnowledge(() => {
          throw new Error("boom");
        }),
      ).toThrow("boom");
    }
    expect(seen.size).toBe(3);
  });
});
