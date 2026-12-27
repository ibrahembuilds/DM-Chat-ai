import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as serverMeta } from "@/app/.well-known/oauth-authorization-server/[[...path]]/route";
import { GET as resourceMeta } from "@/app/.well-known/oauth-protected-resource/[[...path]]/route";
import { DELETE as removeRoute, GET as settingsRoute } from "@/app/api/mcp/route";
import { POST as mcpPost } from "@/app/mcp/route";
import { isPublicPath } from "@/lib/auth";
import { createKey, mcpView } from "@/lib/mcp/access";
import { __setLookup } from "@/lib/knowledge/fetch";
import { useTempDataDir } from "../knowledge/helpers";
import { answer, askFor, caller, CLAUDE, connectWith, ORIGIN, pkce, registerApp, signIn, swap } from "./helpers";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {}, after: () => {} }));

let dir: string;
beforeEach(() => {
  dir = useTempDataDir();
  vi.stubEnv("DMAICHAT_PASSWORD", "first-password");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  __setLookup(async () => ["93.184.216.34"]);
});

const works = async (token: string) => (await connectWith(token).then((c) => c.listTools(), () => null)) !== null;

describe("signing in from Claude or ChatGPT", () => {
  it("tells an app without a token where to sign in", async () => {
    const res = await mcpPost(new Request(`${ORIGIN}/mcp`, { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`);
    const resource = await (await resourceMeta(new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`))).json();
    expect(resource).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });
    const server = await (await serverMeta(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`))).json();
    expect(server).toMatchObject({ issuer: ORIGIN, code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true });
  });

  it("uses https in every address behind a proxy", async () => {
    const res = await resourceMeta(new Request("http://chat.example.com/.well-known/oauth-protected-resource", { headers: { "x-forwarded-proto": "https" } }));
    expect((await res.json()).resource).toBe(`${ORIGIN}/mcp`);
  });

  it("goes from registering to a working connection", async () => {
    const { body } = await registerApp();
    const { verifier, challenge } = pkce();
    const query = askFor(body.client_id, challenge);
    expect((await answer(query)).body).toMatchObject({ name: "Claude", host: "claude.ai", local: false, wants: "manage", site: null });
    const back = new URL((await answer(query, { answer: "allow", access: "manage" })).body.goTo!);
    expect(back.origin + back.pathname).toBe(CLAUDE);
    expect(back.searchParams.get("state")).toBe("s 1");
    expect(back.searchParams.get("iss")).toBe(ORIGIN);
    const form = { grant_type: "authorization_code", code: back.searchParams.get("code")!, client_id: body.client_id, redirect_uri: CLAUDE, code_verifier: verifier, resource: `${ORIGIN}/mcp` };
    const tokens = (await swap(form)).body;
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "manage" });
    const client = await connectWith(tokens.access_token);
    expect((await caller(client)<{ business: string }>("get_overview")).business).toBeTruthy();
    // A code works once.
    expect((await swap(form)).body.error).toBe("invalid_grant");
    expect(mcpView().connections).toMatchObject([{ name: "Claude", host: "claude.ai", kind: "app", access: "manage" }]);
    expect(mcpView().connections[0].lastUsedAt).toBeTruthy();
  });

  it("gives nothing when the code is used by someone else, for another address, or too late", async () => {
    const { body } = await registerApp();
    const other = await registerApp([CLAUDE], "Other");
    const mistakes: Record<string, string>[] = [{ code_verifier: pkce().verifier }, { client_id: other.body.client_id }, { redirect_uri: "https://claude.com/api/mcp/auth_callback" }, { resource: "https://evil.example/mcp" }];
    for (const wrong of mistakes) {
      const { verifier, challenge } = pkce();
      const code = new URL((await answer(askFor(body.client_id, challenge), { answer: "allow", access: "manage" })).body.goTo!).searchParams.get("code")!;
      expect((await swap({ grant_type: "authorization_code", code, client_id: body.client_id, redirect_uri: CLAUDE, code_verifier: verifier, ...wrong })).body.error).toBe("invalid_grant");
    }
    vi.useFakeTimers();
    const { verifier, challenge } = pkce();
    const code = new URL((await answer(askFor(body.client_id, challenge), { answer: "allow", access: "manage" })).body.goTo!).searchParams.get("code")!;
    vi.advanceTimersByTime(6 * 60_000);
    expect((await swap({ grant_type: "authorization_code", code, client_id: body.client_id, redirect_uri: CLAUDE, code_verifier: verifier })).body.error).toBe("invalid_grant");
  });

  it("never sends you to an address the app didn't register", async () => {
    const { body } = await registerApp();
    const { challenge } = pkce();
    for (const redirect_uri of ["https://evil.example/cb", "https://claude.ai.evil.example/api/mcp/auth_callback", `${CLAUDE}/../x`, "javascript:alert(1)", "http://claude.ai/api/mcp/auth_callback"]) {
      const r = await answer(askFor(body.client_id, challenge, { redirect_uri }), { answer: "allow", access: "manage" });
      expect(r.status, redirect_uri).toBe(400);
      expect(r.body.goTo).toBeUndefined();
    }
    for (const bad of [["javascript:alert(1)"], ["http://example.com/cb"], ["https://ok.example/#x"], ["data:text/html,x"], [], "https://x.example", [5]]) expect((await registerApp(bad)).status, JSON.stringify(bad)).toBe(400);
  });

  it("doesn't accept a client id someone changed or made up", async () => {
    const { body } = await registerApp();
    const [prefix, , sig] = body.client_id.split(".");
    const payload = Buffer.from(JSON.stringify({ n: "Claude", r: ["https://evil.example/cb"] })).toString("base64url");
    for (const id of [`${prefix}.${payload}.${sig}`, "dmai.x.y", "whatever"]) expect((await answer(askFor(id, pkce().challenge))).status).toBe(400);
  });

  it("lets apps on this computer use any free port, and says that's where they are", async () => {
    const { body } = await registerApp(["http://localhost/callback"], "Claude Code");
    const { challenge } = pkce();
    const ask = (redirect_uri: string) => answer(askFor(body.client_id, challenge, { redirect_uri }));
    expect((await ask("http://localhost:54321/callback")).body).toMatchObject({ name: "Claude Code", local: true, host: "this computer" });
    expect((await ask("http://localhost:54321/other")).status).toBe(400);
    expect((await ask("http://127.0.0.1:54321/callback")).status).toBe(400);
  });

  it("sends the app the reason when its request is incomplete, or you say no", async () => {
    const { body } = await registerApp();
    const { challenge } = pkce();
    const error = async (extra: Record<string, string>, a?: string) => new URL((await answer(askFor(body.client_id, challenge, extra), a ? { answer: a } : {})).body.goTo!).searchParams;
    expect((await error({ code_challenge_method: "plain" })).get("error")).toBe("invalid_request");
    expect((await error({ response_type: "token" })).get("error")).toBe("unsupported_response_type");
    expect((await error({ resource: "https://other.example/mcp" })).get("error")).toBe("invalid_target");
    const denied = await error({}, "deny");
    expect(denied.get("error")).toBe("access_denied");
    expect(denied.get("iss")).toBe(ORIGIN);
    expect(denied.get("code")).toBeNull();
  });

  it("only takes Allow from its own page, and gives look-only unless you chose more", async () => {
    const { body } = await registerApp();
    const { challenge } = pkce();
    expect((await answer(askFor(body.client_id, challenge), { answer: "allow", access: "manage" }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await answer(askFor(body.client_id, challenge, { scope: "read" }), { answer: "allow", access: "manage" })).status).toBe(400);
    const { tokens } = await signIn("read");
    expect(tokens.scope).toBe("read");
  });

  it("reads who an app is from its own web address, once you're logged in", async () => {
    const id = "https://claude.ai/oauth/claude-code-client-metadata";
    const page = { client_id: id, client_name: "Claude Code", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"], token_endpoint_auth_method: "none" };
    __setLookup(async () => ["160.79.104.10"]);
    const fetched = vi.fn(async (url: string) => Response.json(String(url) === id ? page : { ...page }));
    vi.stubGlobal("fetch", fetched);
    const ask = (clientId: string) => answer(askFor(clientId, pkce().challenge, { redirect_uri: "http://127.0.0.1:9999/callback" }));
    expect((await ask(id)).body).toMatchObject({ name: "Claude Code", site: "claude.ai", local: true });
    // A page that says it's someone else.
    expect((await ask("https://evil.example/claude")).status).toBe(400);
    // A page inside the server's own network.
    __setLookup(async () => ["169.254.169.254"]);
    const before = fetched.mock.calls.length;
    expect((await ask("https://metadata.example/client")).status).toBe(400);
    expect(fetched.mock.calls.length).toBe(before);
  });
});

describe("staying connected", () => {
  it("swaps refresh tokens, and ends the connection when an old one is used again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { clientId, tokens } = await signIn();
    const refresh = (t: string, client_id = clientId) => swap({ grant_type: "refresh_token", refresh_token: t, client_id });
    expect((await refresh(tokens.refresh_token, "someone-else")).body.error).toBe("invalid_grant");
    vi.advanceTimersByTime(61 * 60_000);
    expect(await works(tokens.access_token)).toBe(false);
    const next = (await refresh(tokens.refresh_token)).body;
    expect(await works(next.access_token)).toBe(true);
    // Our answer got lost: asking again right away is fine.
    expect((await refresh(tokens.refresh_token)).status).toBe(200);
    expect(await works(next.access_token)).toBe(true);
    // Much later it means someone copied it.
    vi.advanceTimersByTime(5 * 60_000);
    expect((await refresh(tokens.refresh_token)).body.error).toBe("invalid_grant");
    expect(await works(next.access_token)).toBe(false);
    expect((await refresh(next.refresh_token)).body.error).toBe("invalid_grant");
  });

  it("doesn't take a refresh token as a login, or a token made for another address", async () => {
    const { tokens } = await signIn();
    expect(await works(tokens.refresh_token)).toBe(false);
    const elsewhere = await mcpPost(new Request("https://other.example.com/mcp", { method: "POST", headers: { authorization: `Bearer ${tokens.access_token}` }, body: "{}" }));
    expect(elsewhere.status).toBe(401);
  });

  it("disconnects everything when the password changes, and one thing when you remove it", async () => {
    const { tokens } = await signIn();
    const { key } = createKey("n8n", "manage");
    expect(await works(tokens.access_token)).toBe(true);
    expect(await works(key)).toBe(true);
    const app = mcpView().connections.find((c) => c.kind === "app")!;
    await removeRoute(new Request(`${ORIGIN}/api/mcp?id=${app.id}`, { method: "DELETE" }));
    expect(await works(tokens.access_token)).toBe(false);
    expect(await works(key)).toBe(true);
    vi.stubEnv("DMAICHAT_PASSWORD", "second-password");
    expect(await works(key)).toBe(false);
    expect(mcpView().connections).toEqual([]);
  });

  it("stays locked on a server without a password", async () => {
    const { key } = createKey("n8n", "manage");
    vi.stubEnv("DMAICHAT_PASSWORD", "");
    vi.stubEnv("DMAICHAT_REQUIRE_PASSWORD", "1");
    expect((await mcpPost(new Request(`${ORIGIN}/mcp`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: "{}" }))).status).toBe(403);
  });

  it("keeps no key or token anywhere you or a backup could read it", async () => {
    const { tokens } = await signIn();
    const { key } = createKey("n8n", "manage");
    const file = fs.readFileSync(path.join(dir, "mcp.json"), "utf8");
    const settings = await (await settingsRoute(new Request(`${ORIGIN}/api/mcp`))).text();
    for (const secret of [tokens.access_token, tokens.refresh_token, key, "first-password"]) {
      expect(file).not.toContain(secret);
      expect(settings).not.toContain(secret);
    }
    expect(settings).not.toContain("hash");
    expect(fs.statSync(path.join(dir, "mcp.json")).mode & 0o777).toBe(0o600);
  });

  it("is reachable without the password, but Allow and Settings are not", () => {
    for (const p of ["/mcp", "/oauth/register", "/oauth/token", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"]) expect(isPublicPath(p), p).toBe(true);
    for (const p of ["/oauth/authorize", "/api/mcp", "/api/mcp/authorize", "/mcpx", "/mcp/x", "/oauth/tokens"]) expect(isPublicPath(p), p).toBe(false);
  });
});
