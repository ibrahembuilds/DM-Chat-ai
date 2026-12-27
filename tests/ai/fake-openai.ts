import crypto from "node:crypto";

// A stand-in for OpenAI's side of "Continue with ChatGPT", as strict as its documentation says it is:
// https://developers.openai.com/siwc/token-sharing-open-source

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const REFUSED_FIELDS = ["background", "conversation", "max_output_tokens", "max_tool_calls", "metadata", "moderation", "previous_response_id", "prompt", "prompt_cache_retention", "safety_identifier", "temperature", "top_logprobs", "top_p", "truncation", "user"];

type Json = Record<string, unknown>;
type Item = Json & { type?: string; role?: string; name?: string };
/** What the model answers: text, or a call to one of the app's tools. */
type Turn = string | { tool: string; args: object };

export function fakeOpenAi() {
  const ai = {
    email: "owner@example.com",
    subject: "user-1",
    scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
    /** Changes to the ID token, to check that a wrong one is refused. */
    idToken: {} as Json,
    wrongKey: false,
    turns: [] as Turn[],
    /** Answers instead of the normal ones, first in, first out. */
    responses: [] as (() => Response)[],
    refreshes: [] as (() => Response)[],
    requests: [] as Json[],
    calls: [] as { url: string; form?: URLSearchParams; token?: string }[],
    access: "",
    refresh: "",
    revoked: false,
  };
  const codes = new Map<string, { clientId: string; challenge: string; nonce: string; redirectUri: string }>();
  let n = 0;

  const issue = () => ({ access_token: (ai.access = `at-${++n}`), refresh_token: (ai.refresh = `rt-${n}`), expires_in: 3600, scope: ai.scope, token_type: "Bearer" });
  const idToken = (clientId: string, nonce: string) => {
    const body = `${b64({ alg: "RS256", kid: "k1" })}.${b64({ iss: "https://auth.openai.com", aud: clientId, sub: ai.subject, email: ai.email, nonce, exp: Math.floor(Date.now() / 1000) + 600, ...ai.idToken })}`;
    return `${body}.${crypto.sign("RSA-SHA256", Buffer.from(body), ai.wrongKey ? other.privateKey : privateKey).toString("base64url")}`;
  };
  const oauthError = (error: string) => Response.json({ error }, { status: 400 });

  function token(form: URLSearchParams) {
    if (form.get("resource") !== "https://api.openai.com/v1") return oauthError("invalid_target");
    if (form.get("grant_type") === "refresh_token") {
      const planned = ai.refreshes.shift();
      if (planned) return planned();
      return form.get("refresh_token") === ai.refresh && form.get("client_id") === "oaiapp_1" ? Response.json(issue()) : oauthError("refresh_token_reused");
    }
    const c = codes.get(form.get("code") ?? "");
    codes.delete(form.get("code") ?? "");
    const proof = crypto.createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
    if (!c || c.clientId !== form.get("client_id") || c.redirectUri !== form.get("redirect_uri") || c.challenge !== proof) return oauthError("invalid_grant");
    return Response.json({ ...issue(), id_token: idToken(c.clientId, c.nonce) });
  }

  function respond(body: Json) {
    ai.requests.push(body);
    const no = (param: string) => Response.json({ error: { code: "subscription_sharing_unsupported_capability", param, message: `Unsupported: ${param}` } }, { status: 400 });
    if (body.store !== false) return no("store");
    if (body.stream !== true) return no("stream");
    if (!Array.isArray(body.input)) return no("input");
    const field = REFUSED_FIELDS.find((f) => f in body);
    if (field) return no(field);
    const input = body.input as Item[];
    if (input.some((i) => i.role === "system")) return no("input.role");
    // Nothing is stored, so there is nothing to point at.
    if (input.some((i) => i.type === "item_reference")) return no("input.item_reference");
    if (((body.tools as Item[]) ?? []).some((t) => t.type !== "namespace")) return no("tools");

    const turn = ai.turns.shift() ?? "ready";
    const item =
      typeof turn === "string"
        ? { type: "message", id: `msg_${++n}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: turn, annotations: [], logprobs: [] }] }
        : { type: "function_call", id: `fc_${++n}`, call_id: `call_${n}`, name: turn.tool, namespace: "app", arguments: JSON.stringify(turn.args), status: "completed" };
    // Reasoning models think first. That has to come back with the next step, and is only readable when it was asked for.
    const thinking = { type: "reasoning", id: `rs_${n}`, summary: [], encrypted_content: (body.include as string[])?.includes("reasoning.encrypted_content") ? `thought-${n}` : null };
    const response = { id: `resp_${n}`, object: "response", created_at: 1, model: body.model, status: "completed", incomplete_details: null, usage: { input_tokens: 5, output_tokens: 2 } };
    return events([
      { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
      { type: "response.output_item.done", output_index: 0, item: thinking },
      { type: "response.output_item.done", output_index: 1, item },
      { type: "response.completed", response: { ...response, output: [] } },
    ]);
  }

  const handle = async (url: string, init?: RequestInit): Promise<Response> => {
    const form = init?.body instanceof URLSearchParams ? init.body : undefined;
    const bearer = new Headers(init?.headers).get("authorization")?.slice(7);
    ai.calls.push({ url, form, token: bearer });
    switch (url) {
      case "https://auth.openai.com/.well-known/jwks.json":
        return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
      case "https://auth.openai.com/api/accounts/oauth/token":
        return token(form!);
      case "https://auth.openai.com/api/accounts/oauth/revoke":
        ai.revoked = form?.get("token") === ai.refresh && form.get("client_id") === "oaiapp_1";
        return new Response(null, { status: 200 });
    }
    if (!url.startsWith("https://api.openai.com/v1/")) throw new Error(`Unexpected call to ${url}`);
    if (bearer !== ai.access) return Response.json({ detail: "Unauthorized" }, { status: 401 });
    if (url.endsWith("/models")) {
      return Response.json({
        models: [
          { slug: "gpt-6.2-sol", display_name: "GPT-6.2 Sol", visibility: "list" },
          { slug: "gpt-secret", display_name: "Hidden", visibility: "hide" },
          { slug: "gpt-6-luna", display_name: "GPT-6 Luna", visibility: "list" },
        ],
      });
    }
    return ai.responses.shift()?.() ?? respond(JSON.parse(String(init?.body)));
  };

  /** The owner signs in and presses Allow. Returns the address their browser ends up on. */
  const allow = (signInUrl: string, extra: Record<string, string> = {}) => {
    const q = new URL(signInUrl).searchParams;
    const first = q.get("client_id") === "dynamic_agent_client";
    const code = `code-${++n}`;
    const clientId = first ? "oaiapp_1" : q.get("client_id")!;
    codes.set(code, { clientId, challenge: q.get("code_challenge")!, nonce: q.get("nonce")!, redirectUri: q.get("redirect_uri")! });
    return `${q.get("redirect_uri")}?${new URLSearchParams({ code, scope: ai.scope, state: q.get("state")!, ...(first && { client_id: clientId }), ...extra })}`;
  };
  return Object.assign(ai, { handle, allow, fetch: (url: unknown, init?: RequestInit) => handle(String(url), init) });
}

export const events = (list: object[]) => new Response(list.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } });
