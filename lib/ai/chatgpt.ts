import crypto from "node:crypto";
import { withLock } from "../lock";
import { privateFile } from "../private-file";

// "Continue with ChatGPT": the owner signs in with their own ChatGPT account and the agents answer on that plan,
// without an API key. OpenAI documents this for open-source apps you run yourself, and calls it a preview:
// https://developers.openai.com/siwc/token-sharing-open-source
//
// This file signs in and keeps the sign-in fresh. lib/ai/chatgpt-model.ts asks the models.
// Tokens stay in .data/chatgpt.json and never go to the browser.

const ISSUER = "https://auth.openai.com";
const AUTHORIZE = `${ISSUER}/api/accounts/authorize`;
const TOKEN = `${ISSUER}/api/accounts/oauth/token`;
const REVOKE = `${ISSUER}/api/accounts/oauth/revoke`;
const KEYS = `${ISSUER}/.well-known/jwks.json`;
const RESOURCE = "https://api.openai.com/v1";
/** Lets the app use the plan. Without it a sign-in only says who you are. */
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
/** Only for the very first sign-in: OpenAI answers with this installation's own client id. */
const FIRST_TIME = "dynamic_agent_client";
const APP_NAME = "DM AI CHAT";
/** Where OpenAI sends the browser back to. It always has to be this address on the owner's own computer; only the port may differ. */
const CALLBACK_PATH = "/auth/callback";
const DEFAULT_PORT = "1455";
export const USAGE_URL = "https://chatgpt.com/settings/usage";

const SIGN_IN_MS = 15 * 60_000;
/** Renew the hourly token this long before it ends. */
const EARLY_MS = 5 * 60_000;
/** After "usage limit reached", leave the plan alone for a while instead of asking again for every message. */
const PAUSE_MS = 5 * 60_000;

interface Tokens {
  access: string;
  refresh: string;
  expires: number;
}
/** One ChatGPT account. Its id is also the id of its entry in Settings → AI. */
export interface PlanAccount {
  id: string;
  /** Given by OpenAI at the first sign-in, and reused every time after. */
  clientId: string;
  subject: string;
  email: string;
  idToken?: string;
  /** Missing after signing out, or when OpenAI ended the sign-in. */
  tokens?: Tokens;
  pausedUntil?: number;
}
interface PlanFile {
  /** Names this installation to OpenAI. Random, and says nothing about the owner. */
  hostId: string;
  accounts: PlanAccount[];
}

interface Pending {
  verifier: string;
  nonce: string;
  redirectUri: string;
  account?: PlanAccount;
  expires: number;
  result?: { id: string } | { error: string };
}

/** Problems the owner can do something about. The text is shown as it is. */
export class ChatGptError extends Error {}
export const SIGN_IN_AGAIN = "The ChatGPT sign-in has ended. Sign in again in Settings → AI.";

const file = privateFile<PlanFile>("chatgpt.json", () => ({ hostId: `urn:uuid:${crypto.randomUUID()}`, accounts: [] }));
const g = globalThis as unknown as { __dmaichatSignIns?: Map<string, Pending> };
const signIns = () => (g.__dmaichatSignIns ??= new Map());
const random = () => crypto.randomBytes(32).toString("base64url");

export const planAccount = (id: string) => file.read().accounts.find((a) => a.id === id);
/** Accounts that signed out. Signing in again keeps their client id, as OpenAI asks. */
export const signedOutAccounts = () => file.read().accounts.filter((a) => !a.tokens);

export type PlanState = "ready" | "limit" | "signed-out";
export function planState(id: string): PlanState {
  const a = planAccount(id);
  return !a?.tokens ? "signed-out" : (a.pausedUntil ?? 0) > Date.now() ? "limit" : "ready";
}

function change(id: string, values: Partial<PlanAccount>) {
  file.update((d) => {
    const a = d.accounts.find((x) => x.id === id);
    if (a) Object.assign(a, values);
  });
}
export const pausePlan = (id: string) => change(id, { pausedUntil: Date.now() + PAUSE_MS });
/** It answered, or the owner asked to try again. */
export function resumePlan(id: string) {
  if (planAccount(id)?.pausedUntil) change(id, { pausedUntil: undefined });
}

// ---------- Signing in ----------

/**
 * The address to open for signing in. `origin` is where the owner has this app open: on their own computer OpenAI can
 * send them straight back into the app. On a server it can't, so they copy the address they end up on.
 */
export function startSignIn(origin: string, accountId?: string) {
  const known = accountId ? planAccount(accountId) : undefined;
  if (accountId && !known) throw new ChatGptError("That account isn't saved here any more. Continue with ChatGPT again.");
  const url = new URL(origin);
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.protocol === "http:";
  const redirectUri = `http://127.0.0.1:${here ? url.port || "80" : DEFAULT_PORT}${CALLBACK_PATH}`;
  const state = random();
  const verifier = random();
  const nonce = random();
  for (const [s, p] of signIns()) if (p.expires < Date.now()) signIns().delete(s);
  signIns().set(state, { verifier, nonce, redirectUri, account: known, expires: Date.now() + SIGN_IN_MS });
  // The first change also saves the host id, which has to exist before the first sign-in.
  if (!file.exists()) file.update(() => {});
  const q = new URLSearchParams({
    client_id: known?.clientId ?? FIRST_TIME,
    ...(known ? { ...(known.idToken && { id_token_hint: known.idToken }), login_hint: known.email } : { agent_name_hint: APP_NAME }),
    ext_agent_host_id: file.read().hostId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: SCOPES,
    resource: RESOURCE,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
  });
  return { url: `${AUTHORIZE}?${q}`, state, comesBack: here };
}

/** What became of a sign-in, for the tab that is waiting for it. */
export const signInResult = (state: string) => signIns().get(state)?.result ?? null;

/** Finishes a sign-in with the address OpenAI sent the browser to. Accepts it with or without "http://" in front. */
export async function finishSignIn(address: string): Promise<PlanAccount> {
  const text = address.trim();
  const q = new URLSearchParams(text.slice(text.indexOf("?") + 1).split("#")[0]);
  const pending = signIns().get(q.get("state") ?? "");
  if (!q.has("state") || !(q.has("code") || q.has("error"))) {
    throw new ChatGptError(`That address doesn't have the sign-in code. Copy the whole address of the page that couldn't open. It starts with 127.0.0.1:${DEFAULT_PORT}.`);
  }
  if (!pending || pending.expires < Date.now() || pending.result) throw new ChatGptError("That sign-in is too old or was already used. Continue with ChatGPT again.");
  try {
    const account = await exchange(pending, q);
    pending.result = { id: account.id };
    return account;
  } catch (err) {
    const error = err instanceof ChatGptError ? err.message : "Couldn't reach ChatGPT to finish the sign-in. Try again.";
    pending.result = { error };
    throw new ChatGptError(error);
  }
}

async function exchange(pending: Pending, q: URLSearchParams): Promise<PlanAccount> {
  const { account: known, redirectUri, verifier, nonce } = pending;
  if (q.has("iss") && q.get("iss") !== ISSUER) throw new ChatGptError("That address isn't from OpenAI. Continue with ChatGPT again.");
  const problem = q.get("error");
  if (problem === "access_denied") throw new ChatGptError("You didn't allow it in ChatGPT, so nothing was connected.");
  if (problem) throw new ChatGptError(`ChatGPT couldn't sign you in (${problem.slice(0, 80)}). Try again.`);

  const issued = q.get("client_id") ?? known?.clientId;
  if (!issued || issued === FIRST_TIME) throw new ChatGptError("ChatGPT didn't finish connecting this app. Continue with ChatGPT again.");
  if (known && issued !== known.clientId) throw new ChatGptError("That sign-in belongs to another ChatGPT account.");

  const r = await askForTokens({ grant_type: "authorization_code", client_id: issued, code: q.get("code")!, code_verifier: verifier, redirect_uri: redirectUri, resource: RESOURCE });
  if (!r.ok) throw new ChatGptError(`ChatGPT didn't accept the sign-in code${r.code ? ` (${r.code})` : ""}. Codes only work for a short time: continue with ChatGPT again.`);
  const { id_token, access_token, refresh_token, expires_in, scope } = r.body;
  const who = await readIdToken(id_token ?? "", issued, nonce);
  if (known && who.subject !== known.subject) throw new ChatGptError(`You signed in with another account. Sign in as ${known.email}, or add this one as a new AI.`);
  if (!(scope ?? "").split(" ").includes(PLAN_SCOPE) || !access_token || !refresh_token) {
    throw new ChatGptError("You're signed in, but using your plan wasn't allowed. Continue with ChatGPT again and allow DM AI CHAT to use your ChatGPT plan.");
  }
  const tokens = { access: access_token, refresh: refresh_token, expires: Date.now() + (expires_in ?? 3600) * 1000 };
  return file.update((d) => {
    const same = d.accounts.find((a) => a.clientId === issued && a.subject === who.subject);
    const saved: PlanAccount = { id: same?.id ?? crypto.randomUUID().slice(0, 8), clientId: issued, ...who, idToken: id_token, tokens };
    d.accounts = [...d.accounts.filter((a) => a !== same), saved];
    return saved;
  });
}

/** Checks who signed in: OpenAI's signature, meant for this app, for this sign-in, and not expired. */
async function readIdToken(token: string, clientId: string, nonce: string) {
  const bad = new ChatGptError("ChatGPT's sign-in couldn't be checked, so nothing was connected. Try again.");
  const [head, body, signature] = token.split(".");
  if (!head || !body || !signature) throw bad;
  const part = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Record<string, unknown>;
  const { alg, kid } = part(head);
  const { keys } = (await (await fetch(KEYS, { cache: "no-store", signal: AbortSignal.timeout(15_000) })).json()) as { keys: (crypto.JsonWebKey & { kid?: string })[] };
  const key = keys.find((k) => k.kid === kid && k.kty === "RSA");
  if (alg !== "RS256" || !key) throw bad;
  const signed = crypto.verify("RSA-SHA256", Buffer.from(`${head}.${body}`), crypto.createPublicKey({ key, format: "jwk" }), Buffer.from(signature, "base64url"));
  const claims = part(body);
  const forUs = [claims.aud].flat().includes(clientId);
  if (!signed || claims.iss !== ISSUER || !forUs || claims.nonce !== nonce || Number(claims.exp) * 1000 < Date.now() || typeof claims.sub !== "string") throw bad;
  return { subject: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
}

type TokenBody = { access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string };
async function askForTokens(form: Record<string, string>): Promise<{ ok: true; body: TokenBody } | { ok: false; status: number; code: string }> {
  const res = await fetch(TOKEN, { method: "POST", body: new URLSearchParams(form), cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const body = (await res.json().catch(() => ({}))) as TokenBody & { error?: string | { code?: string } };
  if (res.ok) return { ok: true, body };
  return { ok: false, status: res.status, code: typeof body.error === "string" ? body.error : (body.error?.code ?? "") };
}

// ---------- Staying signed in ----------

/** These mean the sign-in is over. Anything else (offline, OpenAI down) may pass. */
const ENDED = ["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"];

/**
 * A token that works now. It lasts an hour and is swapped for a new one just before that. Every swap also replaces the
 * refresh token, so two chats must never do it at once. `refused`: a token OpenAI just turned down.
 */
export function planToken(id: string, refused?: string): Promise<string> {
  return withLock(`chatgpt:${id}`, async () => {
    const a = planAccount(id);
    if (!a?.tokens) throw new ChatGptError(SIGN_IN_AGAIN);
    const { access, refresh, expires } = a.tokens;
    if (access !== refused && expires - Date.now() > EARLY_MS) return access;
    const r = await askForTokens({ grant_type: "refresh_token", client_id: a.clientId, refresh_token: refresh, resource: RESOURCE }).catch(() => null);
    if (r?.ok && r.body.access_token) {
      const { access_token, refresh_token, id_token, expires_in } = r.body;
      change(id, { tokens: { access: access_token, refresh: refresh_token ?? refresh, expires: Date.now() + (expires_in ?? 3600) * 1000 }, ...(id_token && { idToken: id_token }) });
      return access_token;
    }
    if (r && !r.ok && ENDED.includes(r.code)) {
      change(id, { tokens: undefined });
      throw new ChatGptError(SIGN_IN_AGAIN);
    }
    if (access !== refused && expires > Date.now()) return access;
    throw new ChatGptError("Couldn't renew the ChatGPT sign-in just now. Try again in a minute.");
  });
}

/** Ends the sign-in at OpenAI and forgets the tokens. False when OpenAI couldn't confirm it. */
export async function signOut(id: string): Promise<boolean> {
  return withLock(`chatgpt:${id}`, async () => {
    const a = planAccount(id);
    if (!a?.tokens) return true;
    const form = new URLSearchParams({ token: a.tokens.refresh, token_type_hint: "refresh_token", client_id: a.clientId });
    const ended = async () => (await fetch(REVOKE, { method: "POST", body: form, signal: AbortSignal.timeout(10_000) }).catch(() => null))?.ok ?? false;
    const ok = (await ended()) || (await ended());
    change(id, { tokens: undefined, idToken: undefined, pausedUntil: undefined });
    return ok;
  });
}
