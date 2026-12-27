import crypto from "node:crypto";
import type { MetaChannel } from "../types";

// One way to call Meta. Instagram accounts connected with "Instagram login" use Instagram's own address;
// Facebook Pages and WhatsApp use Facebook's. Everything else is the same.
// Docs: https://developers.facebook.com/documentation/instagram-platform (add .md to any page for plain text)

const VERSION = "v27.0";
const HOST: Record<MetaChannel, string> = {
  instagram: "https://graph.instagram.com",
  messenger: "https://graph.facebook.com",
  whatsapp: "https://graph.facebook.com",
};

export class MetaError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly status?: number,
  ) {
    super(message);
  }
  /** The access token expired or was removed: nothing works until the account is connected again. */
  get tokenDead() {
    return this.code === 190;
  }
}

/** Meta's error codes that need a clearer explanation than Meta's own. */
const EXPLAIN: Record<number, string> = {
  190: "Meta no longer accepts this access token. Connect the account again with a new one.",
  131047: "More than 24 hours since they last wrote, so WhatsApp doesn't allow a normal reply any more.",
  131026: "WhatsApp couldn't deliver this. The number may not be on WhatsApp, or they haven't accepted the latest terms.",
  131030: "This number isn't on your test list. In the Meta app, add it under WhatsApp → API setup, or use a real business number.",
  130429: "Too many messages at once. Wait a minute and try again.",
  551: "This person isn't available on Messenger right now.",
};

type Options = { method?: "GET" | "POST" | "DELETE"; query?: Record<string, string>; body?: unknown; timeoutMs?: number };

/** Calls Meta and returns its JSON. Throws a MetaError with words the owner can act on. */
export async function graph<T>(channel: MetaChannel, path: string, token: string, { method = "GET", query, body, timeoutMs = 15_000 }: Options = {}): Promise<T> {
  // Token renewal is the one call without a version in its address.
  const url = new URL(path.startsWith("/") ? `${HOST[channel]}${path}` : `${HOST[channel]}/${VERSION}/${path}`);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    throw new MetaError("Couldn't reach Meta. Check the server's internet connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: number; error_user_msg?: string; error_data?: { details?: string } } }) | null;
  if (!res.ok || data?.error || !data) {
    const e = data?.error;
    const said = e?.error_user_msg || e?.error_data?.details || e?.message || `Meta answered with an error (${res.status}).`;
    throw new MetaError((e?.code && EXPLAIN[e.code]) || said, e?.code, res.status);
  }
  return data;
}

/** WhatsApp reports some failures later, in a webhook, with the same codes. */
export const explainCode = (code: number | undefined, fallback: string) => (code && EXPLAIN[code]) || fallback;

/**
 * Signs a call with the app secret. Meta refuses the call if the secret belongs to another app, which is how we
 * catch a wrong secret while connecting, instead of losing every message later.
 */
export function secretProof(token: string, secret: string, now = Date.now()) {
  const time = String(Math.floor(now / 1000));
  return { appsecret_proof: crypto.createHmac("sha256", secret).update(`${token}|${time}`).digest("hex"), appsecret_time: time };
}
