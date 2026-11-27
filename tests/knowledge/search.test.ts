import { beforeEach, describe, expect, it } from "vitest";
import { resetKnowledgeCache, updateKnowledge } from "@/lib/knowledge/store";
import { libraryLanguages, searchKnowledge } from "@/lib/knowledge/search";
import { chunk, source, useTempDataDir } from "./helpers";

function seed() {
  updateKnowledge((k) => {
    k.sources.push(source({ id: "refunds" }), source({ id: "prices", agentIds: ["sales"] }), source({ id: "hours" }), source({ id: "ar", language: "ar" }));
    k.sources.push(source({ id: "pending", status: "importing" }), source({ id: "broken", status: "error" }));
    k.chunks.push(
      chunk("refunds", "Refunds: the 12-Week Program can be refunded within 14 days of purchase."),
      chunk("prices", "Coaching costs $199 per month. The 12-Week Program costs $149 one-time."),
      chunk("hours", "Support hours are Monday to Friday, 9am to 5pm."),
      chunk("ar", "الأسعار: التدريب 199 دولار شهريا"),
      chunk("pending", "Coaching costs nothing during the secret sale."),
      chunk("broken", "Coaching costs one million dollars."),
    );
  });
}

beforeEach(() => {
  useTempDataDir();
  resetKnowledgeCache();
});

describe("searchKnowledge", () => {
  it("search returns [] for empty query", () => {
    seed();
    expect(searchKnowledge("   ", {})).toEqual([]);
  });

  it("returns [] for an empty library", () => {
    expect(searchKnowledge("how much is coaching", {})).toEqual([]);
  });

  it("ranks the most relevant passage first", () => {
    seed();
    const r = searchKnowledge("how much does coaching cost", { agentId: "sales" });
    expect(r[0].sourceId).toBe("prices");
    expect(r[0].score).toBeGreaterThan(0);
  });

  it("finds Arabic passages from an Arabic question", () => {
    seed();
    const r = searchKnowledge("كم سعر التدريب", {});
    expect(r[0]?.sourceId).toBe("ar");
  });

  it("agent restricted to some sources never receives other sources' passages", () => {
    seed();
    expect(searchKnowledge("coaching cost price", { agentId: "support" }).some((p) => p.sourceId === "prices")).toBe(false);
    expect(searchKnowledge("coaching cost price", { agentId: "sales" }).some((p) => p.sourceId === "prices")).toBe(true);
  });

  it("never searches importing or error sources", () => {
    seed();
    const ids = searchKnowledge("coaching costs", { agentId: "sales", k: 20 }).map((p) => p.sourceId);
    expect(ids).not.toContain("pending");
    expect(ids).not.toContain("broken");
  });

  it("respects k", () => {
    seed();
    expect(searchKnowledge("program coaching refunds hours support", { agentId: "sales", k: 2 })).toHaveLength(2);
  });
});

describe("libraryLanguages", () => {
  it("lists languages of the sources an agent may use", () => {
    seed();
    expect(libraryLanguages("support").sort()).toEqual(["ar", "en"]);
  });
});
