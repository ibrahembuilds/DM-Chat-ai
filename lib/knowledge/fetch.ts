import dns from "node:dns/promises";
import net from "node:net";
import { htmlToText, ImportError } from "./extract";
import { KNOWLEDGE_LIMITS } from "./types";

// Fetching web pages for the knowledge library, politely and safely:
// public addresses only (re-checked after every redirect), same site only, robots.txt honored,
// a pause between requests, and a timeout per page.

const UA = "DM-AI-CHAT";
const PRIVATE_MSG = "That address is on a private network. Use your public website URL.";

let lookup = async (host: string): Promise<string[]> => (await dns.lookup(host, { all: true })).map((a) => a.address);
/** Tests replace DNS with a fixed table. */
export function __setLookup(fn: (host: string) => Promise<string[]>) {
  lookup = fn;
}

function isPrivateIp(ip: string): boolean {
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = ip.toLowerCase();
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

export async function assertPublicUrl(url: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new ImportError("That doesn't look like a web address.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new ImportError("Use a web address that starts with http:// or https://.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  let ips: string[];
  if (net.isIP(host)) ips = [host];
  else {
    try {
      ips = await lookup(host);
    } catch {
      throw new ImportError(`Couldn't find ${host}. Check the address.`);
    }
  }
  if (ips.length === 0 || ips.some(isPrivateIp)) throw new ImportError(PRIVATE_MSG);
  return u;
}

/** `sameHost`: refuse redirects to another site (the crawler uses this so it never leaves your site). */
export async function fetchPage(url: string, opts: { sameHost?: string } = {}): Promise<{ url: string; title: string; text: string; links: string[] }> {
  let current = (await assertPublicUrl(url)).toString();
  for (let hop = 0; hop < 6; hop++) {
    let res: Response;
    try {
      res = await fetch(current, { redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(KNOWLEDGE_LIMITS.timeoutMs) });
    } catch {
      throw new ImportError("The site didn't answer in time.");
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const next = new URL(res.headers.get("location")!, current);
      if (opts.sameHost && next.host !== opts.sameHost) throw new ImportError("This page redirects to another site.");
      current = (await assertPublicUrl(next.toString())).toString();
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new ImportError("This page needs a login.");
    if (!res.ok) throw new ImportError(`The site answered ${res.status}.`);
    if (!/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "")) throw new ImportError("That link isn't a web page.");
    return { url: current, ...htmlToText(await res.text(), current) };
  }
  throw new ImportError("Too many redirects.");
}

/** Disallowed path prefixes for us, from robots.txt ("User-agent: *" or our name). */
async function robotsRules(origin: string): Promise<string[]> {
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(KNOWLEDGE_LIMITS.timeoutMs) });
    if (!res.ok) return [];
    const rules: string[] = [];
    let applies = false;
    let inAgents = false;
    for (const raw of (await res.text()).split(/\r?\n/)) {
      const line = raw.replace(/#.*/, "").trim();
      const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
      if (!m) continue;
      const [key, value] = [m[1].toLowerCase(), m[2].trim()];
      if (key === "user-agent") {
        if (!inAgents) applies = false;
        inAgents = true;
        if (value === "*" || value.toLowerCase() === UA.toLowerCase()) applies = true;
      } else {
        inAgents = false;
        if (applies && key === "disallow" && value) rules.push(value);
      }
    }
    return rules;
  } catch {
    return [];
  }
}

async function sitemapUrls(origin: string): Promise<string[]> {
  try {
    const res = await fetch(`${origin}/sitemap.xml`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(KNOWLEDGE_LIMITS.timeoutMs) });
    if (!res.ok) return [];
    return [...(await res.text()).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
  } catch {
    return [];
  }
}

const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|ico|zip|rar|gz|mp4|mp3|mov|avi|docx?|xlsx?|pptx?|css|js|json|xml)$/i;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reads up to `maxPages` pages of one site. Failed pages are skipped but count toward the limit. */
export async function crawlSite(
  start: string,
  maxPages: number,
  onProgress: (done: number, total: number) => void,
  opts: { delayMs?: number } = {},
): Promise<{ url: string; title: string; text: string }[]> {
  const delayMs = opts.delayMs ?? KNOWLEDGE_LIMITS.delayMs;
  const first = await fetchPage(start); // the start page must work
  const base = new URL(first.url);
  const sameSite = (u: string) => {
    try {
      return new URL(u).host === base.host;
    } catch {
      return false;
    }
  };
  const disallow = await robotsRules(base.origin);
  const allowedPath = (u: string) => !disallow.some((p) => new URL(u).pathname.startsWith(p));

  const results = [{ url: first.url, title: first.title, text: first.text }];
  const seen = new Set<string>([start, first.url]);
  const queue: string[] = [];
  const enqueue = (u: string) => {
    if (!seen.has(u) && sameSite(u) && !SKIP_EXT.test(new URL(u).pathname) && allowedPath(u)) {
      seen.add(u);
      queue.push(u);
    }
  };
  for (const u of await sitemapUrls(base.origin)) enqueue(u);
  first.links.forEach(enqueue);

  let done = 1;
  onProgress(done, Math.min(maxPages, done + queue.length));
  while (queue.length && done < maxPages) {
    const url = queue.shift()!;
    if (delayMs) await wait(delayMs);
    done++;
    try {
      const p = await fetchPage(url, { sameHost: base.host });
      if (sameSite(p.url)) {
        results.push({ url: p.url, title: p.title, text: p.text });
        p.links.forEach(enqueue);
      }
    } catch {
      // one bad page doesn't stop the import
    }
    onProgress(done, Math.min(maxPages, done + queue.length));
  }
  onProgress(done, done);
  return results;
}
