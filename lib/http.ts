import { knowledgeRevision } from "./knowledge/store";
import { revision } from "./store";

/**
 * JSON response with an ETag tied to the data revisions (main data + knowledge library). When nothing
 * changed since the browser's last request, it answers "304 Not Modified" without building the body at all.
 */
export function cachedJson(req: Request, make: () => unknown) {
  const tag = `"${revision()}-${knowledgeRevision()}-${new URL(req.url).search}"`;
  const headers = { ETag: tag, "Cache-Control": "no-cache" };
  if (req.headers.get("if-none-match") === tag) return new Response(null, { status: 304, headers });
  return Response.json(make(), { headers });
}

/** The request's JSON body, or null if it isn't valid JSON (so a bad request gets a 400, not a crash). */
export async function readJson<T>(req: Request): Promise<T | null> {
  try {
    const body = (await req.json()) as unknown;
    return body && typeof body === "object" && !Array.isArray(body) ? (body as T) : null;
  } catch {
    return null;
  }
}

export const invalidJson = () => Response.json({ error: "That request wasn't valid. Reload the page and try again." }, { status: 400 });

/** An address only this computer or network can open, like http://localhost:3000. Customers can't follow links to it. */
export function isLocalAddress(address: string) {
  try {
    const host = new URL(address).hostname.replace(/^\[|\]$/g, "");
    return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0$|::1$|f[cd][0-9a-f]{2}:)/i.test(host) || /\.(local|localhost|internal)$/i.test(host);
  } catch {
    return true;
  }
}

/**
 * The address people reach this app on: DMAICHAT_URL when set, otherwise the request's own address.
 * Behind an https proxy (Caddy, nginx) the app itself is reached over http, so the proxy's
 * x-forwarded-proto decides the scheme. Used for the widget, Google sign-in and links in emails.
 */
export function publicOrigin(req: Request) {
  const env = process.env.DMAICHAT_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  return `${proto === "https" || proto === "http" ? proto : url.protocol.slice(0, -1)}://${url.host}`;
}
