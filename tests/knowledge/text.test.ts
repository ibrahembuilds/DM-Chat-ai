import { describe, expect, it } from "vitest";
import { chunkText, detectLanguage, tokenize } from "@/lib/knowledge/text";

describe("tokenize", () => {
  it("lowercases, stems lightly and drops English stop words", () => {
    const t = tokenize("Shipping is FREE!");
    expect(t).toContain("ship");
    expect(t).toContain("free");
    expect(t).not.toContain("is");
  });

  it("folds accents", () => {
    expect(tokenize("Café crème")).toEqual(expect.arrayContaining(["cafe", "creme"]));
  });

  it("normalizes Arabic letters, diacritics and the article", () => {
    expect(tokenize("الأسعار")).toEqual(tokenize("اسعار"));
    expect(tokenize("مدرسة")).toEqual(tokenize("مدرسه"));
    expect(tokenize("سَلام")).toEqual(tokenize("سلام"));
    expect(tokenize("على")).toEqual(tokenize("علي"));
  });

  it("strips Arabic prefixes only when 3+ letters remain", () => {
    expect(tokenize("والكتاب")).toContain("كتاب");
    expect(tokenize("بلد")).toEqual(["بلد"]);
  });

  it("splits Chinese into overlapping pairs", () => {
    expect(tokenize("价格表")).toEqual(["价格", "格表"]);
  });

  it("returns [] for blank input", () => {
    expect(tokenize("   ")).toEqual([]);
  });
});

describe("detectLanguage", () => {
  it("recognizes Arabic, English and Chinese", () => {
    expect(detectLanguage("مرحبا بكم في متجرنا، الأسعار تبدأ من ١٨ دولار")).toBe("ar");
    expect(detectLanguage("Welcome to our shop. Prices start at $18 and shipping is free over $50.")).toBe("en");
    expect(detectLanguage("欢迎光临，我们的价格从十八美元起。")).toBe("zh");
  });
});

describe("chunkText", () => {
  const section = (h: string) => `## ${h}\n` + Array.from({ length: 12 }, (_, i) => `${h} sentence number ${i} with some helpful words.`).join(" ");
  const text = [section("Prices"), section("Shipping"), section("Refunds"), section("Hours"), section("Coaching")].join("\n\n");

  it("makes ~1,000 char chunks that overlap", () => {
    const chunks = chunkText(text, { title: "FAQ", url: "https://example.com/faq" });
    expect(text.length).toBeGreaterThan(2500);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(1200);
      expect(c.title).toBe("FAQ");
      expect(c.url).toBe("https://example.com/faq");
    }
    for (let i = 1; i < chunks.length; i++) {
      const prev = chunks[i - 1].text;
      const tail = prev.slice(-100);
      // either the next chunk repeats the previous tail, or it starts a new section at a heading
      expect(chunks[i].text.includes(tail) || chunks[i].text.startsWith("## ")).toBe(true);
    }
  });

  it("starts a section's first chunk at its heading", () => {
    const chunks = chunkText(text, { title: "FAQ" });
    expect(chunks.some((c) => c.text.startsWith("## Refunds"))).toBe(true);
  });

  it("returns [] for blank text", () => {
    expect(chunkText("  \n ", { title: "x" })).toEqual([]);
  });
});
