import crypto from "node:crypto";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { POST as authorize } from "@/app/api/mcp/authorize/route";
import { GET, POST } from "@/app/mcp/route";
import { POST as register } from "@/app/oauth/register/route";
import { POST as token } from "@/app/oauth/token/route";
import { createKey, type Access } from "@/lib/mcp/access";

export const ORIGIN = "https://chat.example.com";
export const CLAUDE = "https://claude.ai/api/mcp/auth_callback";

/** Talks to /mcp the way Claude and ChatGPT do: the official client, over HTTP requests. */
export async function connectWith(bearer: string) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
      fetch: async (url, init) => ((init?.method ?? "GET") === "POST" ? POST : GET)(new Request(String(url), init as RequestInit)),
    }),
  );
  return client;
}

/** Calls a tool and returns its answer: parsed JSON, or the text when it's an error. */
export function caller(client: Client) {
  return async <T = Record<string, unknown>>(name: string, args: object = {}): Promise<T> => {
    const r = (await client.callTool({ name, arguments: args as Record<string, unknown> })) as { isError?: boolean; content: { text: string }[] };
    if (r.isError) throw new Error(r.content[0].text);
    return JSON.parse(r.content[0].text) as T;
  };
}

export const withKey = async (access: Access = "manage") => {
  const client = await connectWith(createKey("Test key", access).key);
  return { client, ask: caller(client) };
};

export const pkce = () => {
  const verifier = crypto.randomBytes(32).toString("base64url");
  return { verifier, challenge: crypto.createHash("sha256").update(verifier).digest("base64url") };
};

export async function registerApp(redirect_uris: unknown = [CLAUDE], client_name = "Claude") {
  const res = await register(new Request(`${ORIGIN}/oauth/register`, { method: "POST", body: JSON.stringify({ client_name, redirect_uris }) }));
  return { status: res.status, body: (await res.json()) as { client_id: string; error?: string } };
}

export const askFor = (clientId: string, challenge: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: CLAUDE, state: "s 1", code_challenge: challenge, code_challenge_method: "S256", scope: "manage read offline_access", resource: `${ORIGIN}/mcp`, ...extra }).toString();

export async function answer(query: string, body: object = {}, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) {
  const res = await authorize(new Request(`${ORIGIN}/api/mcp/authorize`, { method: "POST", headers, body: JSON.stringify({ query, ...body }) }));
  return { status: res.status, body: (await res.json()) as { goTo?: string; error?: string; name?: string; host?: string; local?: boolean; wants?: string; site?: string | null } };
}

export async function swap(form: Record<string, string>) {
  const res = await token(new Request(`${ORIGIN}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) }));
  return { status: res.status, body: (await res.json()) as { access_token: string; refresh_token: string; scope?: string; expires_in?: number; error?: string } };
}

/** The whole sign-in, up to the tokens. */
export async function signIn(access: Access = "manage") {
  const { body } = await registerApp();
  const { verifier, challenge } = pkce();
  const back = new URL((await answer(askFor(body.client_id, challenge), { answer: "allow", access })).body.goTo!);
  const tokens = (await swap({ grant_type: "authorization_code", code: back.searchParams.get("code")!, client_id: body.client_id, redirect_uri: CLAUDE, code_verifier: verifier, resource: `${ORIGIN}/mcp` })).body;
  return { clientId: body.client_id, tokens };
}
