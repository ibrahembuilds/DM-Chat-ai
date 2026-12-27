import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list, DELETE as remove } from "@/app/api/providers/route";
import { GET as status, POST as signIn } from "@/app/api/providers/chatgpt/route";
import { GET as models } from "@/app/api/providers/models/route";
import { POST as putToWork } from "@/app/api/providers/use/route";
import { GET as callback } from "@/app/auth/callback/route";
import { isPublicPath } from "@/lib/auth";
import { planAccount, planToken } from "@/lib/ai/chatgpt";
import { readStream } from "@/lib/ai/chatgpt-model";
import { generateJson } from "@/lib/ai/json";
import { languageModel } from "@/lib/ai/providers";
import { runAgent } from "@/lib/ai/run-agent";
import { readDb } from "@/lib/store";
import type { Conversation } from "@/lib/types";
import { z } from "zod";
import { useTempDataDir } from "../knowledge/helpers";
import { events, fakeOpenAi } from "./fake-openai";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));

const SERVER = "https://chat.example.com";
const HOME = "http://localhost:3000";
const post = (json: object, origin = SERVER) => signIn(new Request(`${origin}/api/providers/chatgpt`, { method: "POST", body: JSON.stringify(json) }));
const start = async (json: object = {}, origin = SERVER) => (await (await post(json, origin)).json()) as { url: string; state: string; comesBack: boolean };
const switchTo = (providerId: string) => putToWork(new Request(`${SERVER}/x`, { method: "POST", body: JSON.stringify({ providerId, model: "gpt-6.2-sol" }) }));
const seen = async () => ((await (await list()).json()) as { providers: { id: string; hasKey: boolean; plan: { email: string; state: string } }[] }).providers;

let dir: string;
let ai: ReturnType<typeof fakeOpenAi>;
beforeEach(() => {
  dir = useTempDataDir();
  ai = fakeOpenAi();
  vi.stubGlobal("fetch", ai.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function connect() {
  const { url } = await start();
  const res = await post({ address: ai.allow(url) });
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}
const planOf = (id: string) => readDb().providers.find((p) => p.id === id)!;
const chat = (text: string): Conversation => ({ ...structuredClone(readDb().conversations[0]), id: "c-test", messages: [{ id: "m1", author: "customer", text, at: new Date().toISOString() }] }) as Conversation;

describe("signing in on a server", () => {
  it("asks OpenAI for exactly what its documentation says", async () => {
    const { url, comesBack } = await start();
    const u = new URL(url);
    const q = Object.fromEntries(u.searchParams);
    expect(u.origin + u.pathname).toBe("https://auth.openai.com/api/accounts/authorize");
    expect(q).toMatchObject({
      client_id: "dynamic_agent_client",
      agent_name_hint: "DM AI CHAT",
      response_type: "code",
      redirect_uri: "http://127.0.0.1:1455/auth/callback",
      scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
      resource: "https://api.openai.com/v1",
      code_challenge_method: "S256",
    });
    expect(q.ext_agent_host_id).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(comesBack).toBe(false);
    // The same installation keeps its name, every sign-in gets new secrets.
    const again = Object.fromEntries(new URL((await start()).url).searchParams);
    expect(again.ext_agent_host_id).toBe(q.ext_agent_host_id);
    for (const secret of ["state", "nonce", "code_challenge"]) expect(again[secret]).not.toBe(q[secret]);
  });

  it("finishes with the address the owner copied, and lists the models they can use", async () => {
    const { url } = await start();
    const res = await post({ address: `  ${ai.allow(url).replace("http://", "")} ` });
    const { id, models: found } = (await res.json()) as { id: string; models: object[] };
    expect(found).toEqual([
      { id: "gpt-6.2-sol", name: "GPT-6.2 Sol" },
      { id: "gpt-6-luna", name: "GPT-6 Luna" },
    ]);
    expect(await seen()).toMatchObject([{ id, kind: "chatgpt", hasKey: true, plan: { email: "owner@example.com", state: "ready" } }]);
  });

  it("keeps the tokens on the server, readable only by it", async () => {
    await connect();
    const shown = JSON.stringify([await seen(), await (await status(new Request(`${SERVER}/x`))).json()]);
    expect(shown).not.toContain(ai.access);
    expect(shown).not.toContain(ai.refresh);
    expect(fs.readFileSync(path.join(dir, "db.json"), "utf8")).not.toContain(ai.refresh);
    expect(fs.statSync(path.join(dir, "chatgpt.json")).mode & 0o777).toBe(0o600);
  });

  it("explains what went wrong, and connects nothing", async () => {
    const problem = async (address: string) => {
      const res = await post({ address });
      expect(res.status).toBe(400);
      return ((await res.json()) as { error: string }).error;
    };
    const { url, state } = await start();
    expect(await problem("https://chatgpt.com/")).toContain("doesn't have the sign-in code");
    expect(await problem("http://127.0.0.1:1455/auth/callback?code=x&state=made-up")).toContain("too old or was already used");
    expect(await problem(`http://127.0.0.1:1455/auth/callback?error=access_denied&state=${state}`)).toContain("didn't allow it");
    expect(await problem(ai.allow(url))).toContain("already used");
    expect(await problem(ai.allow((await start()).url, { iss: "https://evil.example" }))).toContain("isn't from OpenAI");
    ai.scope = "openid profile email";
    expect(await problem(ai.allow((await start()).url))).toContain("using your plan wasn't allowed");
    expect(readDb().providers).toEqual([]);
  });

  it("refuses a sign-in that OpenAI didn't sign, or that was meant for something else", async () => {
    const tries: Partial<typeof ai>[] = [{ wrongKey: true }, { idToken: { nonce: "other" } }, { idToken: { aud: "oaiapp_other" } }, { idToken: { iss: "https://evil.example" } }, { idToken: { exp: 1 } }];
    for (const t of tries) {
      Object.assign(ai, { wrongKey: false, idToken: {} }, t);
      const res = await post({ address: ai.allow((await start()).url) });
      expect(await res.json()).toMatchObject({ error: expect.stringContaining("couldn't be checked") });
    }
    expect(readDb().providers).toEqual([]);
  });
});

describe("signing in on your own computer", () => {
  it("comes straight back into the app, without a login on 127.0.0.1", async () => {
    const { url, state, comesBack } = await start({}, HOME);
    expect(comesBack).toBe(true);
    const waiting = async () => ((await (await status(new Request(`${HOME}/x?state=${state}`))).json()) as { result: { id: string } | null }).result;
    expect(await waiting()).toBeNull();
    const back = ai.allow(url);
    expect(back).toMatch(/^http:\/\/127\.0\.0\.1:3000\/auth\/callback\?/);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(await (await callback(new Request(back))).text()).toContain("You're signed in");
    expect(await waiting()).toEqual({ id: (await seen())[0].id });
  });

  it("does nothing with a code nobody asked for, and shows no foreign text as a page", async () => {
    const page = await (await callback(new Request("http://127.0.0.1:3000/auth/callback?error=<script>&state=x"))).text();
    expect(page).toContain("That didn't work");
    expect(page).not.toContain("<script>");
    expect(readDb().providers).toEqual([]);
  });
});

describe("signing in again", () => {
  it("reuses the account's own id and refuses another account", async () => {
    const id = await connect();
    const q = new URL((await start({ id })).url).searchParams;
    expect(q.get("client_id")).toBe("oaiapp_1");
    expect(q.get("login_hint")).toBe("owner@example.com");
    expect(q.has("agent_name_hint")).toBe(false);
    const res = await post({ address: ai.allow((await start({ id })).url) });
    expect(await res.json()).toMatchObject({ id });
    expect(readDb().providers.filter((p) => p.kind === "chatgpt")).toHaveLength(1);

    ai.subject = "user-2";
    const wrong = await post({ address: ai.allow((await start({ id })).url) });
    expect(await wrong.json()).toMatchObject({ error: expect.stringContaining("another account") });
    expect(planAccount(id)?.subject).toBe("user-1");
  });

  it("removing it ends the sign-in at OpenAI, and it can come back later", async () => {
    const id = await connect();
    expect(await (await remove(new Request(`${SERVER}/x?id=${id}`))).json()).toEqual({ ok: true, signedOut: true });
    expect(ai.revoked).toBe(true);
    expect(readDb().providers).toEqual([]);
    expect(fs.readFileSync(path.join(dir, "chatgpt.json"), "utf8")).not.toContain(ai.refresh);
    expect(await (await status(new Request(`${SERVER}/x`))).json()).toMatchObject({ saved: [{ id, email: "owner@example.com" }] });
    await post({ address: ai.allow((await start({ id })).url) });
    expect(readDb().providers.map((p) => p.id)).toEqual([id]);
  });
});

describe("staying signed in", () => {
  it("renews the token before it ends, once, even when chats ask at the same time", async () => {
    const id = await connect();
    expect(await planToken(id)).toBe("at-2");
    vi.useFakeTimers({ now: Date.now() + 58 * 60_000 });
    const tokens = await Promise.all([planToken(id), planToken(id), planToken(id)]);
    expect(new Set(tokens)).toEqual(new Set([ai.access]));
    expect(ai.calls.filter((c) => c.form?.get("grant_type") === "refresh_token")).toHaveLength(1);
    expect(planAccount(id)?.tokens?.refresh).toBe(ai.refresh);
  });

  it("keeps the sign-in when OpenAI is down for a moment", async () => {
    const id = await connect();
    vi.useFakeTimers({ now: Date.now() + 2 * 3600_000 });
    ai.refreshes = [() => new Response("oops", { status: 502 })];
    await expect(planToken(id)).rejects.toThrow("Try again in a minute");
    expect(await planToken(id)).toBe(ai.access);
  });

  it("asks the owner to sign in again when OpenAI ended it", async () => {
    const id = await connect();
    vi.useFakeTimers({ now: Date.now() + 2 * 3600_000 });
    ai.refreshes = [() => Response.json({ error: "invalid_grant" }, { status: 400 })];
    await expect(planToken(id)).rejects.toThrow("Sign in again in Settings → AI");
    expect((await seen())[0]).toMatchObject({ hasKey: false, plan: { state: "signed-out" } });
  });

  it("tries once more with a new token when one is refused", async () => {
    const id = await connect();
    ai.access = "something-else";
    expect((await models(new Request(`${SERVER}/x?id=${id}`))).status).toBe(200);
  });
});

describe("answering customers on the plan", () => {
  it("passes the test message and goes to work", async () => {
    const id = await connect();
    const res = await switchTo(id);
    expect(await res.json()).toMatchObject({ ok: true, reply: "ready" });
    expect(readDb().agents.every((a) => a.providerId === id && a.model === "gpt-6.2-sol")).toBe(true);
    // The way OpenAI wants tools: in a group.
    expect(ai.requests[0].tools).toMatchObject([{ type: "namespace", name: "app", tools: [{ type: "function", name: "note" }] }]);
  });

  it("uses the app's tools over several steps", async () => {
    const id = await connect();
    await switchTo(id);
    const db = structuredClone(readDb());
    const agent = db.agents[0];
    ai.turns = [{ tool: "handoff_to_human", args: { reason: "Asks for a refund" } }, "I'm getting a teammate for you."];
    const r = await runAgent(db, agent, chat("I want my money back"));
    expect(r).toMatchObject({ handoff: true, demo: false, text: "I'm getting a teammate for you." });
    expect(r.error).toBeUndefined();
    // The second step carries the first one along in full, because OpenAI stored nothing.
    const second = ai.requests.at(-1)!.input as { type?: string; name?: string; namespace?: string; encrypted_content?: string }[];
    expect(second.find((i) => i.type === "function_call")).toMatchObject({ name: "handoff_to_human", namespace: "app" });
    expect(second.find((i) => i.type === "reasoning")?.encrypted_content).toMatch(/^thought-/);
    expect(second.some((i) => i.type === "function_call_output")).toBe(true);
  });

  it("gives answers in a fixed shape (Build with AI)", async () => {
    const id = await connect();
    ai.turns = ['{"name":"Welcome"}'];
    const r = await generateJson({ model: languageModel(planOf(id), "gpt-6.2-sol"), schema: z.object({ name: z.string() }), instructions: "Name it.", messages: [{ role: "user", content: "A welcome flow" }] });
    expect(r).toEqual({ name: "Welcome" });
    expect(ai.requests[0].text).toMatchObject({ format: { type: "json_schema" } });
  });

  it("hands the chat to a person at the usage limit, and leaves the plan alone for a while", async () => {
    const id = await connect();
    await switchTo(id);
    const db = structuredClone(readDb());
    const limit = { code: "subscription_sharing_usage_limit_exceeded", message: "limit" };
    ai.responses = [() => Response.json({ error: limit }, { status: 429 })];
    const r = await runAgent(db, db.agents[0], chat("Hi"));
    expect(r).toMatchObject({ handoff: true, error: expect.stringContaining("usage limit is reached") });
    expect((await seen())[0].plan.state).toBe("limit");
    const before = ai.calls.length;
    await runAgent(db, db.agents[0], chat("Hello?"));
    expect(ai.calls.length).toBe(before);
    // The owner can always try again right away.
    expect(await (await switchTo(id)).json()).toMatchObject({ ok: true });
    expect((await seen())[0].plan.state).toBe("ready");
    // It can also come up halfway through an answer.
    ai.responses = [() => events([{ type: "response.failed", response: { error: limit } }])];
    expect((await runAgent(db, db.agents[0], chat("Hi"))).error).toContain("usage limit is reached");
  });

  it("says what to do about the other refusals", async () => {
    const id = await connect();
    const error = async (...r: (() => Response)[]) => {
      ai.responses = r;
      return ((await (await switchTo(id)).json()) as { error: string }).error;
    };
    expect(await error(() => Response.json({ error: { code: "subscription_sharing_user_not_eligible" } }, { status: 403 }))).toContain("Go, Plus, Pro or Business");
    expect(await error(() => Response.json({ detail: "Region not supported" }, { status: 403 }))).toContain("Region not supported");
    expect(await error(() => Response.json({ detail: "Direct routing unavailable" }, { status: 503 }))).toContain("having problems right now");
    expect(await error(() => events([{ type: "response.output_text.delta", delta: "Hel" }]))).toContain("stopped halfway");
  });
});

describe("reading the stream", () => {
  const item = { type: "message", id: "m" };
  const text = (list: object[]) => list.map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join("");
  it("only counts an answer that was completed", () => {
    expect(readStream(text([{ type: "response.output_item.done", item }, { type: "response.completed", response: { id: "r", output: [] } }]))).toEqual({ response: { id: "r", output: [item] } });
    expect(readStream(text([{ type: "response.output_item.done", item }]))).toHaveProperty("error");
    expect(readStream(text([{ type: "error", code: "server_error", message: "No" }]))).toEqual({ error: { code: "server_error", message: "No" } });
    expect(readStream("")).toHaveProperty("error");
  });
});
