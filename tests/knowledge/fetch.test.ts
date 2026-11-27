import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportError } from "@/lib/knowledge/extract";
import { __setLookup, assertPublicUrl, crawlSite, fetchPage } from "@/lib/knowledge/fetch";

const IPS: Record<string, string> = { "example.com": "93.184.216.34", "other.com": "93.184.216.35", localhost: "127.0.0.1", "intranet.local": "10.0.0.7" };
const html = (title: string, body: string) => `<html><head><title>${title}</title></head><body><main>${body}</main></body></html>`;

let fetched: string[] = [];
function fakeWeb(pages: Record<string, Response | (() => Response)>) {
  fetched = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    fetched.push(url);
    const r = pages[url];
    if (!r) return new Response("not found", { status: 404 });
    return typeof r === "function" ? r() : r.clone();
  });
}
const page = (title: string, body: string) => new Response(html(title, body), { headers: { "content-type": "text/html; charset=utf-8" } });

beforeEach(() => {
  __setLookup(async (host) => {
    const ip = IPS[host];
    if (!ip) throw new Error("ENOTFOUND");
    return [ip];
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("assertPublicUrl", () => {
  it("rejects private, local and non-web addresses with the spec message", async () => {
    for (const u of ["http://localhost:3000", "http://192.168.1.5", "http://intranet.local/x", "http://[::1]/"]) {
      await expect(assertPublicUrl(u)).rejects.toThrow("That address is on a private network. Use your public website URL.");
    }
    await expect(assertPublicUrl("ftp://example.com")).rejects.toBeInstanceOf(ImportError);
  });

  it("accepts public addresses", async () => {
    await expect(assertPublicUrl("https://example.com/a")).resolves.toBeInstanceOf(URL);
    await expect(assertPublicUrl("http://93.184.216.34/")).resolves.toBeInstanceOf(URL);
  });
});

describe("fetchPage", () => {
  it("401/403 page → error", async () => {
    fakeWeb({ "https://example.com/members": new Response("no", { status: 403, headers: { "content-type": "text/html" } }) });
    await expect(fetchPage("https://example.com/members")).rejects.toThrow("This page needs a login.");
  });

  it("refuses non-HTML", async () => {
    fakeWeb({ "https://example.com/a.zip": new Response("PK", { headers: { "content-type": "application/zip" } }) });
    await expect(fetchPage("https://example.com/a.zip")).rejects.toThrow("That link isn't a web page.");
  });

  it("follows redirects but re-checks every hop", async () => {
    fakeWeb({ "https://example.com/old": new Response(null, { status: 301, headers: { location: "http://localhost/secret" } }) });
    await expect(fetchPage("https://example.com/old")).rejects.toThrow("private network");
  });
});

describe("crawlSite", () => {
  it("crawl stays on host", async () => {
    fakeWeb({
      "https://example.com/": page("Home", `<a href="/about">About</a><a href="https://other.com/x">Other</a><a href="/moved">Moved</a>`),
      "https://example.com/about": page("About", "We coach."),
      "https://example.com/moved": new Response(null, { status: 302, headers: { location: "https://other.com/landing" } }),
      "https://other.com/x": page("Other", "nope"),
      "https://other.com/landing": page("Landing", "nope"),
    });
    const pages = await crawlSite("https://example.com/", 10, () => {}, { delayMs: 0 });
    expect(pages.map((p) => p.url).sort()).toEqual(["https://example.com/", "https://example.com/about"]);
    expect(fetched).not.toContain("https://other.com/x");
    expect(fetched).not.toContain("https://other.com/landing"); // an off-site redirect is not followed
  });

  it("honors robots.txt", async () => {
    fakeWeb({
      "https://example.com/robots.txt": new Response("User-agent: *\nDisallow: /private\n", { headers: { "content-type": "text/plain" } }),
      "https://example.com/": page("Home", `<a href="/private/a">Secret</a><a href="/public">Public</a>`),
      "https://example.com/public": page("Public", "ok"),
      "https://example.com/private/a": page("Secret", "nope"),
    });
    await crawlSite("https://example.com/", 10, () => {}, { delayMs: 0 });
    expect(fetched).not.toContain("https://example.com/private/a");
    expect(fetched).toContain("https://example.com/public");
  });

  it("uses sitemap.xml and stops at maxPages", async () => {
    const pages: Record<string, Response> = {
      "https://example.com/sitemap.xml": new Response(`<urlset>${[1, 2, 3, 4, 5].map((i) => `<url><loc>https://example.com/p${i}</loc></url>`).join("")}</urlset>`, {
        headers: { "content-type": "application/xml" },
      }),
      "https://example.com/": page("Home", "home"),
    };
    for (const i of [1, 2, 3, 4, 5]) pages[`https://example.com/p${i}`] = page(`P${i}`, `page ${i}`);
    fakeWeb(pages);
    const progress: [number, number][] = [];
    const result = await crawlSite("https://example.com/", 3, (d, t) => progress.push([d, t]), { delayMs: 0 });
    expect(result).toHaveLength(3);
    expect(result.some((p) => p.url.includes("/p"))).toBe(true);
    expect(progress.at(-1)).toEqual([3, 3]);
  });
});
