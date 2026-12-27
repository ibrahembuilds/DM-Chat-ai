import crypto from "node:crypto";
import { assertPublicUrl } from "../knowledge/fetch";
import type { Access } from "./access";
import { clientSecret } from "./access";

// "Sign in with your app", the way Claude, ChatGPT and other MCP apps expect it (OAuth 2.1 with PKCE).
// An app introduces itself in one of two ways:
//  - with a web address that describes it (Claude Code, ChatGPT). We read that page, so its address proves who it is.
//  - by registering here first. Its name is then only what it says it is, so the Allow screen shows where it sends you.

export interface OauthClient {
  id: string;
  name: string;
  redirectUris: string[];
  /** The site that vouches for it, when it introduced itself with a web address. */
  site?: string;
}

/** Shown to you or the app when a sign-in can't go on. */
export class OauthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The one address tokens are for. */
export const resourceOf = (origin: string) => `${origin}/mcp`;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
// A link that runs code or opens a file must never be somewhere we send you.
const NEVER = /^(javascript|data|vbscript|blob|file|about|ftp|ws|wss|view-source):/i;

function goodRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500 || NEVER.test(uri.trim())) return false;
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === "http:") return LOOPBACK.has(u.hostname);
    // https, or an app on your computer that opens its own links (cursor://…).
    return u.protocol === "https:" ? Boolean(u.hostname) : /^[a-z][a-z0-9+.-]*:\/\//i.test(uri);
  } catch {
    return false;
  }
}

/** Is this one of the addresses the app told us? Apps on your computer pick a free port each time, so there the port may differ. */
export function redirectAllowed(client: OauthClient, uri: string): boolean {
  if (!goodRedirect(uri)) return false;
  if (client.redirectUris.includes(uri)) return true;
  const u = new URL(uri);
  if (u.protocol !== "http:" || !LOOPBACK.has(u.hostname)) return false;
  return client.redirectUris.some((x) => {
    const r = new URL(x);
    return r.protocol === "http:" && r.hostname === u.hostname && r.pathname === u.pathname && r.search === u.search;
  });
}

/** Where Allow sends you, in words: "claude.ai", "an app on this computer". */
export function redirectPlace(uri: string): { host: string; local: boolean } {
  const u = new URL(uri);
  const local = u.protocol !== "https:";
  return { host: local ? (u.protocol === "http:" ? "this computer" : `${u.protocol.slice(0, -1)} on this computer`) : u.host, local };
}

const cleanName = (v: unknown) => (typeof v === "string" ? v.replace(/\p{C}/gu, "").trim().slice(0, 60) : "");
const sign = (payload: string) => crypto.createHmac("sha256", clientSecret()).update(payload).digest("base64url");

/** Registers an app. Everything we need is in the signed id we hand back, so strangers can't fill the disk by registering. */
export function registerClient(body: Record<string, unknown>): OauthClient {
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(goodRedirect)) throw new OauthError("invalid_redirect_uri", "redirect_uris must be https addresses, or http on localhost.");
  const name = cleanName(body.client_name) || "An app";
  const payload = Buffer.from(JSON.stringify({ n: name, r: uris })).toString("base64url");
  return { id: `dmai.${payload}.${sign(payload)}`, name, redirectUris: uris };
}

const pages = new Map<string, { at: number; client: OauthClient }>();
const PAGE_MS = 10 * 60_000;
const PAGE_BYTES = 50_000;

/** Reads the page an app introduces itself with. Only called once you're logged in, so strangers can't make this server fetch things. */
async function clientFromPage(id: string): Promise<OauthClient> {
  const known = pages.get(id);
  if (known && Date.now() - known.at < PAGE_MS) return known.client;
  const unreadable = () => new OauthError("invalid_client", "Couldn't check who this app is. Try again in a minute.");
  const url = new URL(id);
  if (url.pathname === "/" || url.hash || url.username || id.length > 500) throw unreadable();
  let body: Record<string, unknown>;
  try {
    await assertPublicUrl(id);
    const res = await fetch(id, { redirect: "error", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
    const text = await res.text();
    if (!res.ok || text.length > PAGE_BYTES) throw new Error(`Answered ${res.status}`);
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw unreadable();
  }
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter(goodRedirect) : [];
  if (body?.client_id !== id || !uris.length) throw unreadable();
  const client = { id, name: cleanName(body.client_name) || url.host, redirectUris: uris, site: url.host };
  if (pages.size > 100) pages.clear();
  pages.set(id, { at: Date.now(), client });
  return client;
}

export async function findClient(id: string): Promise<OauthClient> {
  if (id.startsWith("https://")) return clientFromPage(id);
  const [prefix, payload = "", sig = ""] = id.split(".");
  const good = sign(payload);
  if (prefix === "dmai" && sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) {
    const { n, r } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { n: string; r: string[] };
    return { id, name: n, redirectUris: r };
  }
  throw new OauthError("invalid_client", "This app isn't registered here. Remove it in the other app, then add it again.");
}

export interface SignInRequest {
  client: OauthClient;
  redirectUri: string;
  state: string | null;
  challenge: string;
  /** The most it asks for. */
  wants: Access;
  resource: string;
}

/** Adds the answer to the address the app gave. `iss` says who answered, so an app can't be fooled into sending the code elsewhere. */
export function backTo(redirectUri: string, origin: string, state: string | null, answer: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries({ ...answer, ...(state !== null ? { state } : {}), iss: origin })) u.searchParams.set(k, v);
  return u.toString();
}

/**
 * Checks a sign-in request. Throws when it can't be trusted enough to send you back to the app; other problems come
 * back as `refused`: the address to send you to, with the reason for the app.
 */
export async function readSignIn(query: string, origin: string): Promise<SignInRequest | { refused: string }> {
  const p = new URLSearchParams(query);
  const id = p.get("client_id");
  if (!id) throw new OauthError("invalid_request", "This sign-in link is incomplete. Start again from the app you want to connect.");
  const client = await findClient(id);
  const redirectUri = p.get("redirect_uri") ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : "");
  if (!redirectAllowed(client, redirectUri)) throw new OauthError("invalid_request", "This app wants to send you to an address it didn't register, so this was stopped.");
  const state = p.get("state");
  const refuse = (error: string, error_description: string) => ({ refused: backTo(redirectUri, origin, state, { error, error_description }) });
  if (p.get("response_type") !== "code") return refuse("unsupported_response_type", "Only response_type=code is supported.");
  const challenge = p.get("code_challenge") ?? "";
  if (!/^[\w-]{43}$/.test(challenge) || p.get("code_challenge_method") !== "S256") return refuse("invalid_request", "PKCE with S256 is required.");
  const resource = p.get("resource");
  if (resource && resource.replace(/\/$/, "") !== resourceOf(origin)) return refuse("invalid_target", `This server is ${resourceOf(origin)}.`);
  const scopes = (p.get("scope") ?? "").split(" ").filter(Boolean);
  return { client, redirectUri, state, challenge, wants: scopes.includes("read") && !scopes.includes("manage") ? "read" : "manage", resource: resourceOf(origin) };
}

/** RFC 8414: how to sign in here. */
export const signInMetadata = (origin: string) => ({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  registration_endpoint: `${origin}/oauth/register`,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["none"],
  code_challenge_methods_supported: ["S256"],
  scopes_supported: ["manage", "read", "offline_access"],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});

/** RFC 9728: what /mcp is, and where to sign in for it. */
export const resourceMetadata = (origin: string) => ({
  resource: resourceOf(origin),
  resource_name: "DM AI CHAT",
  authorization_servers: [origin],
  scopes_supported: ["manage", "read"],
  bearer_methods_supported: ["header"],
});
