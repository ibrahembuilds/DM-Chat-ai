import { describe, expect, it } from "vitest";
import { KNOWLEDGE_LIMITS } from "@/lib/knowledge/types";

describe("KNOWLEDGE_LIMITS", () => {
  it("holds the values from the spec", () => {
    expect(KNOWLEDGE_LIMITS.promptPassages).toBe(6);
    expect(KNOWLEDGE_LIMITS.toolPassages).toBe(5);
    expect(KNOWLEDGE_LIMITS.defaultPages).toBe(50);
    expect(KNOWLEDGE_LIMITS.maxPages).toBe(200);
    expect(KNOWLEDGE_LIMITS.pdfBytes).toBe(20971520);
    expect(KNOWLEDGE_LIMITS.maxChunks).toBe(5000);
  });
});
