import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { passwordPrint } from "../auth";

// Who may manage this app from outside, through /mcp: Claude, ChatGPT, Cursor, your own code…
// An app signs in (you press Allow, it gets short-lived tokens) or uses an access key you made in Settings.
// Kept in .data/mcp.json, apart from the main data. Tokens and keys are only stored hashed: they can't be read back.

/** "manage" can change everything the tools cover. "read" only looks. */
export type Access = "manage" | "read";
export const ACCESS: Access[] = ["manage", "read"];

interface Token {
  hash: string;
  kind: "key" | "access" | "refresh";
  /** Keys have no end date. */
  expires?: number;
  /** Refresh tokens: when it was swapped for a new one. */
  usedAt?: number;
}

export interface McpConnection {
  id: string;
  /** "app" signed in with Allow. "key" uses an access key. */
  kind: "app" | "key";
  name: string;
  /** Apps: where you were sent back to after Allow, e.g. "claude.ai". Unlike the name, an app can't make this up. */
  host?: string;
  access: Access;
  clientId?: string;
  /** The address its tokens are for. */
  resource?: string;
  /** See passwordPrint(). */
  password: string;
  createdAt: string;
  lastUsedAt?: string;
  tokens: Token[];
}

/** One thing a connected app changed, for the list in Settings. */
export interface McpActivity {
  at: string;
  who: string;
  what: string;
  ok: boolean;
}

interface McpFile {
  /** Signs the client ids we hand out (lib/mcp/oauth.ts). */
  secret: string;
  connections: McpConnection[];
  activity: McpActivity[];
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const ACCESS_TOKEN_MS = 60 * MINUTE;
const REFRESH_TOKEN_MS = 60 * DAY;
const CODE_MS = 5 * MINUTE;
/** An app that lost our answer may ask again with the same refresh token for this long. Later than that, it was stolen. */
const REUSE_MS = 2 * MINUTE;
const MAX_CONNECTIONS = 50;
const KEEP_ACTIVITY = 100;

const file = () => path.join(process.env.DMAICHAT_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data"), "mcp.json");
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");
const secretText = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

interface PendingCode {
  clientId: string;
  redirectUri: string;
  challenge: string;
  name: string;
  host: string;
  access: Access;
  resource: string;
  password: string;
  expires: number;
}

const g = globalThis as unknown as { __dmaiMcp?: { path: string; mtime: number; data: McpFile }; __dmaiMcpCodes?: Map<string, PendingCode> };
const codes = () => (g.__dmaiMcpCodes ??= new Map());

function read(): McpFile {
  const p = file();
  const mtime = fs.statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  if (g.__dmaiMcp?.path === p && g.__dmaiMcp.mtime === mtime) return g.__dmaiMcp.data;
  const data = mtime ? (JSON.parse(fs.readFileSync(p, "utf8")) as McpFile) : { secret: secretText(), connections: [], activity: [] };
  g.__dmaiMcp = { path: p, mtime, data };
  return data;
}

function write(data: McpFile) {
  const p = file();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  // Written next to it first, so a crash halfway never leaves a broken file.
  fs.writeFileSync(`${p}.tmp`, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(`${p}.tmp`, p);
  g.__dmaiMcp = { path: p, mtime: fs.statSync(p).mtimeMs, data };
}

/** Changes the file. Everything here is synchronous, so two requests can't overwrite each other's change. */
function update<T>(fn: (data: McpFile) => T): T {
  const data = structuredClone(read());
  const print = passwordPrint();
  const now = Date.now();
  for (const c of data.connections) c.tokens = c.tokens.filter((t) => !t.expires || t.expires > now);
  data.connections = data.connections.filter((c) => c.password === print && c.tokens.length);
  const result = fn(data);
  write(data);
  return result;
}

const working = (c: McpConnection) => c.password === passwordPrint();

/** The key client ids are signed with. Doesn't change with the password, so an app can simply ask you to Allow it again. */
export function clientSecret(): string {
  if (!fs.existsSync(file())) write(read());
  return read().secret;
}

function add(data: McpFile, c: Omit<McpConnection, "id" | "password" | "createdAt">): McpConnection {
  if (data.connections.length >= MAX_CONNECTIONS) throw new Error("That's too many connections. Remove one in Settings first.");
  const created = { ...c, id: crypto.randomUUID(), password: passwordPrint(), createdAt: new Date().toISOString() };
  data.connections.unshift(created);
  return created;
}

/** Makes an access key. This is the only time it can be read. */
export function createKey(name: string, access: Access): { id: string; key: string } {
  const key = `dmai_${secretText()}`;
  const c = update((data) => add(data, { kind: "key", name: name.trim().slice(0, 60) || "Access key", access, tokens: [{ hash: sha(key), kind: "key" }] }));
  return { id: c.id, key };
}

export const removeConnection = (id: string) => update((data) => void (data.connections = data.connections.filter((c) => c.id !== id)));

/** Whose key or access token is this? Null when it's unknown, expired, for another address, or from before a password change. */
export function whoHas(token: string, resource: string): { connection: McpConnection; expires: number } | null {
  const hash = sha(token);
  const now = Date.now();
  for (const c of read().connections) {
    const t = c.tokens.find((x) => x.hash === hash);
    if (!t) continue;
    if (t.kind === "refresh" || (t.expires && t.expires <= now) || !working(c) || (c.resource && c.resource !== resource)) return null;
    // "Last used" by the minute is plenty: no need to write the file on every call.
    if (!c.lastUsedAt || now - Date.parse(c.lastUsedAt) > MINUTE) update((data) => void Object.assign(data.connections.find((x) => x.id === c.id) ?? {}, { lastUsedAt: new Date(now).toISOString() }));
    return { connection: c, expires: t.expires ?? now + ACCESS_TOKEN_MS };
  }
  return null;
}

/** After Allow: a code the app swaps for tokens within five minutes. */
export function createCode(input: Omit<PendingCode, "expires" | "password">): string {
  const now = Date.now();
  for (const [k, c] of codes()) if (c.expires < now) codes().delete(k);
  const code = secretText();
  codes().set(sha(code), { ...input, password: passwordPrint(), expires: now + CODE_MS });
  return code;
}

export interface TokenAnswer {
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: number;
  scope: Access;
}

/** Gives a connection a new pair of tokens. */
function newTokens(c: McpConnection): TokenAnswer {
  const access_token = `dmai_at_${secretText()}`;
  const refresh_token = `dmai_rt_${secretText()}`;
  const now = Date.now();
  c.tokens.push({ hash: sha(access_token), kind: "access", expires: now + ACCESS_TOKEN_MS }, { hash: sha(refresh_token), kind: "refresh", expires: now + REFRESH_TOKEN_MS });
  c.tokens = c.tokens.slice(-20);
  return { access_token, refresh_token, token_type: "Bearer", expires_in: ACCESS_TOKEN_MS / 1000, scope: c.access };
}

/** Swaps a code for tokens. Null when anything about it is off; a code only gets one try. */
export function swapCode(input: { code: string; clientId: string; redirectUri: string; verifier: string; resource?: string }): TokenAnswer | null {
  const key = sha(input.code);
  const p = codes().get(key);
  codes().delete(key);
  if (!p || p.expires < Date.now() || p.password !== passwordPrint()) return null;
  if (p.clientId !== input.clientId || p.redirectUri !== input.redirectUri || p.challenge !== sha(input.verifier)) return null;
  if (input.resource && input.resource !== p.resource) return null;
  return update((data) => newTokens(add(data, { kind: "app", name: p.name, host: p.host, access: p.access, clientId: p.clientId, resource: p.resource, tokens: [] })));
}

/** Swaps a refresh token for new tokens. Using an old one again ends the connection: someone may have copied it. */
export function swapRefreshToken(input: { token: string; clientId: string; resource?: string }): TokenAnswer | null {
  const hash = sha(input.token);
  const theirs = (data: McpFile) => data.connections.find((x) => x.tokens.some((t) => t.hash === hash && t.kind === "refresh"));
  // Anyone can call this, so a made-up token must not cost a write.
  if (!theirs(read())) return null;
  return update((data) => {
    const c = theirs(data);
    if (!c || c.clientId !== input.clientId || (input.resource && input.resource !== c.resource)) return null;
    const t = c.tokens.find((x) => x.hash === hash)!;
    if (t.usedAt && Date.now() - t.usedAt > REUSE_MS) {
      data.connections = data.connections.filter((x) => x.id !== c.id);
      return null;
    }
    t.usedAt ??= Date.now();
    return newTokens(c);
  });
}

/** Remembers something a connected app changed. */
export const noteActivity = (who: string, what: string, ok: boolean) =>
  update((data) => void (data.activity = [{ at: new Date().toISOString(), who, what, ok }, ...data.activity].slice(0, KEEP_ACTIVITY)));

/** For Settings. No tokens, not even hashed ones. */
export function mcpView() {
  const data = read();
  return {
    connections: data.connections.filter((c) => working(c) && c.tokens.some((t) => !t.expires || t.expires > Date.now())).map(({ id, kind, name, host, access, createdAt, lastUsedAt }) => ({ id, kind, name, host, access, createdAt, lastUsedAt })),
    activity: data.activity.slice(0, 20),
  };
}
export type McpView = ReturnType<typeof mcpView>;
