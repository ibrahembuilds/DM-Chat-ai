import { HTMLElement, Node, NodeType, parse } from "node-html-parser";
import { extractText } from "unpdf";

// Turns web pages and PDFs into plain text for the knowledge library.

/** A problem the owner should see in plain words ("This page needs a login."). */
export class ImportError extends Error {}

const DROP = "script, style, noscript, template, nav, footer, header, form, svg, iframe, [aria-hidden=true], [id*=cookie], [class*=cookie], [id*=consent], [class*=consent]";
const BLOCK = new Set(["p", "div", "section", "article", "main", "aside", "blockquote", "pre", "br", "dd", "dt", "figcaption", "address"]);

export function htmlToText(html: string, baseUrl: string): { title: string; text: string; links: string[] } {
  const root = parse(html, { comment: false });
  const title = (root.querySelector("title")?.text ?? root.querySelector("h1")?.text ?? "").replace(/\s+/g, " ").trim();

  // Links first, so that dropping <nav> doesn't hide the site's menu from the crawler.
  const links = new Set<string>();
  for (const a of root.querySelectorAll("a[href]")) {
    try {
      const u = new URL(a.getAttribute("href") ?? "", baseUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      u.hash = "";
      links.add(u.toString());
    } catch {
      // not a URL
    }
  }

  for (const el of root.querySelectorAll(DROP)) el.remove();
  const body = root.querySelector("body") ?? root;
  const lines: string[] = [];
  let line = "";
  const flush = () => {
    const t = line.replace(/\s+/g, " ").trim();
    if (t) lines.push(t);
    line = "";
  };
  const inline = (n: Node): string => (n.nodeType === NodeType.TEXT_NODE ? n.text : n.childNodes.map(inline).join(""));

  const walk = (n: Node) => {
    if (n.nodeType === NodeType.TEXT_NODE) {
      line += n.text;
      return;
    }
    if (!(n instanceof HTMLElement)) return;
    const tag = n.tagName?.toLowerCase() ?? "";
    if (/^h[1-6]$/.test(tag)) {
      flush();
      lines.push(`## ${inline(n).replace(/\s+/g, " ").trim()}`);
      return;
    }
    if (tag === "li") {
      flush();
      lines.push(`- ${inline(n).replace(/\s+/g, " ").trim()}`);
      return;
    }
    if (tag === "tr") {
      flush();
      const cells = n.childNodes.filter((c): c is HTMLElement => c instanceof HTMLElement && /^t[dh]$/i.test(c.tagName)).map((c) => inline(c).replace(/\s+/g, " ").trim());
      if (cells.some(Boolean)) lines.push(cells.join(" | "));
      return;
    }
    if (BLOCK.has(tag)) flush();
    n.childNodes.forEach(walk);
    if (BLOCK.has(tag)) flush();
  };
  walk(body);
  flush();

  return { title, text: lines.filter((l) => l !== "## " && l !== "-").join("\n"), links: [...links] };
}

/** One string per page. Scanned PDFs come back as blank pages (no text layer). */
export async function pdfToText(bytes: Uint8Array): Promise<{ pages: string[] }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ImportError("This PDF took too long to read.")), 30_000);
  });
  try {
    const { text } = await Promise.race([extractText(new Uint8Array(bytes)), timeout]);
    return { pages: text };
  } catch (err) {
    if (err instanceof ImportError) throw err;
    throw new ImportError("This file couldn't be read as a PDF.");
  } finally {
    clearTimeout(timer);
  }
}
