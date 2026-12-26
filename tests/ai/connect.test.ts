import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/providers/route";
import { POST as USE } from "@/app/api/providers/use/route";
import { checkProvider } from "@/lib/ai/connect";
import { readDb, updateDb } from "@/lib/store";
import type { Provider } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));

const provider = (over: Partial<Provider> = {}): Provider => ({ id: "p1", kind: "openai", name: "OpenAI", apiKey: "sk-test-1234", ...over });
const save = (json: object) => POST(new Request("http://x/api/providers", { method: "POST", body: JSON.stringify(json) }));
const use = (json: object) => USE(new Request("http://x/api/providers/use", { method: "POST", body: JSON.stringify(json) }));
/** Answers by address. Anything else fails, like tests without a stub. */
const web = (routes: Record<string, (init?: RequestInit) => Response>) => {
  const seen: string[] = [];
  vi.stubGlobal("fetch", async (u: URL | string | Request, init?: RequestInit) => {
    const url = u instanceof Request ? u.url : String(u);
    seen.push(url);
    const hit = Object.keys(routes).find((k) => url.startsWith(k));
    if (!hit) throw new Error(`Unexpected call to ${url}`);
    return routes[hit](init);
  });
  return seen;
};
const no = () => Response.json({ error: { message: "Incorrect API key provided" } }, { status: 401 });

beforeEach(() => void useTempDataDir());
afterEach(() => vi.unstubAllGlobals());

describe("adding a key", () => {
  it("isn't saved when the provider refuses it, even with force", async () => {
    web({ "https://api.openai.com/v1/models": no });
    const res = await save({ kind: "openai", apiKey: "sk-wrong", force: true });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: expect.stringContaining("didn't accept this key"), canForce: false });
    expect(readDb().providers).toEqual([]);
  });

  it("can be saved anyway when the provider can't be reached", async () => {
    web({});
    const first = await save({ kind: "anthropic", apiKey: "sk-ant-1" });
    expect(await first.json()).toMatchObject({ canForce: true });
    expect(readDb().providers).toEqual([]);
    expect((await save({ kind: "anthropic", apiKey: "sk-ant-1", force: true })).status).toBe(200);
    expect(readDb().providers).toHaveLength(1);
  });

  it("answers with the models, never with the key", async () => {
    web({ "https://api.openai.com/v1/models": () => Response.json({ data: [{ id: "gpt-9", created: 9 }, { id: "gpt-9-2026-01-01", created: 9 }, { id: "text-embedding-3-small" }, { id: "gpt-9-mini", created: 10 }] }) });
    const text = await (await save({ kind: "openai", apiKey: "sk-secret-abcd" })).text();
    expect(text).not.toContain("sk-secret");
    expect(JSON.parse(text).models.map((m: { id: string }) => m.id)).toEqual(["gpt-9-mini", "gpt-9"]);
    expect(await (await GET()).text()).not.toContain("sk-secret");
  });

  it("checks OpenRouter's key itself, because its model list is public, and keeps models that can use tools", async () => {
    const list = () => Response.json({ data: [{ id: "a/tools", supported_parameters: ["tools"] }, { id: "b/plain", supported_parameters: [] }] });
    web({ "https://openrouter.ai/api/v1/key": no, "https://openrouter.ai/api/v1/models": list });
    expect(await checkProvider(provider({ kind: "openrouter" }))).toMatchObject({ ok: false, rejected: true });
    web({ "https://openrouter.ai/api/v1/key": () => Response.json({ data: {} }), "https://openrouter.ai/api/v1/models": list });
    expect(await checkProvider(provider({ kind: "openrouter" }))).toMatchObject({ ok: true, models: [{ id: "a/tools" }] });
  });

  it("accepts your own server without a key or a model list", async () => {
    web({ "http://localhost:11434/v1/models": () => new Response("not found", { status: 404 }) });
    expect(await checkProvider(provider({ kind: "compatible", apiKey: "", baseURL: "http://localhost:11434/v1/" }))).toEqual({ ok: true, models: [] });
  });
});

describe("putting a model to work", () => {
  const chat = (text: string) => () =>
    Response.json({ id: "c", object: "chat.completion", created: 1, model: "llama", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });

  it("changes the chosen agents only after the model really answered", async () => {
    updateDb((db) => void db.providers.push(provider({ kind: "compatible", baseURL: "http://localhost:11434/v1" })));
    const [first, second] = readDb().agents;
    const before = second.model;
    web({ "http://localhost:11434/v1/chat/completions": () => Response.json({ error: { message: "model not found" } }, { status: 404 }) });
    const bad = await use({ providerId: "p1", model: "nope", agentIds: [first.id] });
    expect(bad.status).toBe(502);
    expect(readDb().agents[0].model).not.toBe("nope");

    web({ "http://localhost:11434/v1/chat/completions": chat("ready") });
    const good = await use({ providerId: "p1", model: "llama3", agentIds: [first.id] });
    expect(await good.json()).toMatchObject({ ok: true, reply: "ready", agents: [first.name] });
    expect(readDb().agents[0]).toMatchObject({ providerId: "p1", model: "llama3" });
    expect(readDb().agents[1].model).toBe(before);
    expect(readDb().settings.assistant).toEqual({ providerId: "p1", model: "llama3" });
  });
});
