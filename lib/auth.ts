import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// An optional password for the whole app (everything except what customers use: the website chat,
// booking pages, unsubscribe links and email tracking). Off until you set one in Settings → Security,
// or set DMAICHAT_PASSWORD. Stored hashed in .data/auth.json, separate from the main data.

type AuthFile = { hash: string; salt: string; sessionKey: string };

const DAY = 24 * 60 * 60_000;
const SESSION_DAYS = 30;

const file = () => path.join(process.env.DMAICHAT_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data"), "auth.json");

const g = globalThis as unknown as { __dmaiAuth?: { path: string; mtime: number; data: AuthFile | null } };

/** Tests only. */
export const __resetAuth = () => void (g.__dmaiAuth = undefined);

function read(): AuthFile | null {
  const p = file();
  const mtime = fs.statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  if (g.__dmaiAuth?.path === p && g.__dmaiAuth.mtime === mtime) return g.__dmaiAuth.data;
  const data = mtime ? (JSON.parse(fs.readFileSync(p, "utf8")) as AuthFile) : null;
  g.__dmaiAuth = { path: p, mtime, data };
  return data;
}

const hash = (password: string, salt: string) => crypto.scryptSync(password, salt, 32).toString("hex");
const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The key sessions are signed with. Changes with the password, so a new password logs everyone out. */
function sessionKey(): string | null {
  const env = process.env.DMAICHAT_PASSWORD;
  if (env) return crypto.createHash("sha256").update(`dmai-session:${env}`).digest("hex");
  return read()?.sessionKey ?? null;
}

let print: { key: string; value: string } | undefined;
/**
 * Changes with the password: connections made under an old password stop working, like logins do (lib/mcp/access.ts).
 * It's stored next to those connections, so it's slow to compute on purpose: nobody can guess the password from it.
 */
export function passwordPrint() {
  const key = sessionKey() ?? "none";
  if (print?.key !== key) print = { key, value: hash(key, "dmai-mcp") };
  return print.value;
}

export const passwordEnabled = () => Boolean(process.env.DMAICHAT_PASSWORD || read());
export const passwordFromEnv = () => Boolean(process.env.DMAICHAT_PASSWORD);

export function verifyPassword(password: string): boolean {
  const env = process.env.DMAICHAT_PASSWORD;
  if (env) return same(hash(password, "env"), hash(env, "env"));
  const a = read();
  return Boolean(a && same(hash(password, a.salt), a.hash));
}

export function setPassword(password: string) {
  if (password.length < 8) throw new Error("Use at least 8 characters.");
  const salt = crypto.randomBytes(16).toString("hex");
  const data: AuthFile = { salt, hash: hash(password, salt), sessionKey: crypto.randomBytes(32).toString("hex") };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(data), { mode: 0o600 });
  __resetAuth();
}

export function removePassword() {
  fs.rmSync(file(), { force: true });
  __resetAuth();
}

/** A signed cookie value: "<expires>.<signature>". */
export function makeSession(now = Date.now()) {
  const key = sessionKey();
  if (!key) throw new Error("No password set.");
  const expires = String(now + SESSION_DAYS * DAY);
  return `${expires}.${crypto.createHmac("sha256", key).update(expires).digest("base64url")}`;
}

export function checkSession(value: string | undefined, now = Date.now()): boolean {
  const key = sessionKey();
  if (!key || !value) return false;
  const [expires, sig] = value.split(".");
  if (!expires || !sig || Number(expires) < now) return false;
  return same(sig, crypto.createHmac("sha256", key).update(expires).digest("base64url"));
}

/** Did this request come over HTTPS (directly, or through a proxy that says so)? Login cookies are then marked Secure. */
export const isSecureRequest = (req: Request) => new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";

/** Servers set DMAICHAT_REQUIRE_PASSWORD=1 (the Docker image does): with no password yet, the app stays locked. */
export const passwordRequired = () => ["1", "true"].includes(process.env.DMAICHAT_REQUIRE_PASSWORD ?? "");

export const SESSION_COOKIE = "dmai_session";
export const SESSION_MAX_AGE = SESSION_DAYS * 24 * 60 * 60;

/**
 * Paths customers (or Google, Meta, or a cron job) use, which never ask for the password. Claude, ChatGPT and other
 * apps reach /mcp and its sign-in addresses here too: /mcp checks their token itself, and nobody gets a token without
 * the owner pressing Allow on /oauth/authorize, which does need the password.
 */
export function isPublicPath(p: string) {
  return (
    /^\/(mcp|oauth\/register|oauth\/token|auth\/callback)\/?$/.test(p) ||
    /^\/\.well-known\/oauth-(protected-resource|authorization-server)(\/|$)/.test(p) ||
    /^\/(_next|favicon|logo\.svg|w(\/|$)|widget\.js|book(\/|$)|u\/|login(\/|$)|locked(\/|$))/.test(p) ||
    /^\/api\/(widget|webhooks\/|book\/|u\/|t\/|login|cron|health)/.test(p)
  );
}

// Slow down password guessing: a few tries per minute per address.
const tries = new Map<string, number[]>();
export function tooManyTries(ip: string, now = Date.now()) {
  const recent = (tries.get(ip) ?? []).filter((t) => t > now - 60_000);
  tries.set(ip, [...recent, now]);
  return recent.length >= 5;
}
