import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { htmlToText, pdfToText } from "@/lib/knowledge/extract";

const HTML = `<!doctype html><html><head><title>Peak Form · FAQ</title><script>var secret = "tracking";</script><style>.x{}</style></head>
<body>
  <nav><a href="/">Home</a> Menu stuff</nav>
  <div class="cookie-banner">Accept cookies</div>
  <main>
    <h2>Prices</h2>
    <p>Our &amp; your <b>best</b> plans.</p>
    <ul><li>Small: $18</li><li>Large: $32</li></ul>
    <table><tr><th>Plan</th><th>Price</th></tr><tr><td>Coaching</td><td>$199</td></tr></table>
    <a href="/refunds#policy">Refunds</a> <a href="https://other.com/x">Elsewhere</a> <a href="mailto:a@b.c">Mail</a>
  </main>
  <footer>Footer text</footer>
</body></html>`;

describe("htmlToText", () => {
  const r = htmlToText(HTML, "https://example.com/faq");

  it("keeps headings, lists, tables and decoded text", () => {
    expect(r.title).toBe("Peak Form · FAQ");
    expect(r.text).toContain("## Prices");
    expect(r.text).toContain("- Small: $18");
    expect(r.text).toContain("Plan | Price");
    expect(r.text).toContain("Coaching | $199");
    expect(r.text).toContain("Our & your best plans.");
  });

  it("drops nav, footer, scripts and cookie banners", () => {
    expect(r.text).not.toContain("Menu stuff");
    expect(r.text).not.toContain("Footer text");
    expect(r.text).not.toContain("tracking");
    expect(r.text).not.toContain("Accept cookies");
  });

  it("returns absolute http(s) links without fragments", () => {
    expect(r.links).toContain("https://example.com/refunds");
    expect(r.links).toContain("https://other.com/x");
    expect(r.links.some((l) => l.startsWith("mailto:"))).toBe(false);
  });
});

async function makePdf(pages: string[] | null) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages ?? ["", ""]) {
    const page = doc.addPage([300, 200]);
    if (pages) page.drawText(text, { x: 20, y: 150, size: 12, font });
    else page.drawRectangle({ x: 20, y: 20, width: 100, height: 100, color: rgb(0.5, 0.5, 0.5) }); // "scanned": no text
  }
  return doc.save();
}

describe("pdfToText", () => {
  it("returns one text per page", async () => {
    const r = await pdfToText(await makePdf(["Refunds within 14 days", "Hours: 9 to 5"]));
    expect(r.pages).toHaveLength(2);
    expect(r.pages[0]).toContain("Refunds within 14 days");
    expect(r.pages[1]).toContain("Hours: 9 to 5");
  });

  it("returns blank pages for a PDF without text (scanned)", async () => {
    const r = await pdfToText(await makePdf(null));
    expect(r.pages.every((p) => p.trim() === "")).toBe(true);
  });
});
