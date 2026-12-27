import { generateText, tool } from "ai";
import { z } from "zod";
import type { Agent, Db, Provider } from "../types";
import { updateDb } from "../store";
import { ChatGptError, resumePlan, type PlanAccount } from "./chatgpt";
import { planModels } from "./chatgpt-model";
import { aiErrorText } from "./errors";
import { callExternalAgent } from "./external";
import { keyFor, languageModel, OWN_AGENT_MODEL, PROVIDER_PRESETS } from "./providers";

// Connecting an AI account: checks the key with the provider, reads which models it can use, and puts the
// chosen one to work. Nothing here guesses: every "connected" the owner sees comes from a real answer.

export interface ModelInfo {
  id: string;
  name: string;
}
export type ProviderCheck =
  | { ok: true; models: ModelInfo[] }
  /** `rejected`: the provider said no to the key. Otherwise we couldn't tell (offline, server not running). */
  | { ok: false; rejected: boolean; error: string };

type Listed = { id: string; display_name?: string; name?: string; created?: number; created_at?: string; supported_parameters?: string[] };

async function getJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  const body = (await res.json().catch(() => null)) as { data?: Listed[]; error?: { message?: string } | string } | null;
  const said = typeof body?.error === "string" ? body.error : body?.error?.message;
  return { status: res.status, ok: res.ok, data: Array.isArray(body?.data) ? body.data : null, said };
}

/** Models that can't hold a chat: speech, images, embeddings, moderation… */
const NOT_CHAT = /embed|whisper|tts|audio|realtime|image|dall-e|moderation|transcri|sora|instruct|davinci|babbage|codex|computer-use|deep-research|rerank|guard|speech|ocr/i;

/** Suggested models first (the ones this key really has), then newest first. */
function tidy(kind: Provider["kind"], list: Listed[]): ModelInfo[] {
  const time = (m: Listed) => m.created ?? (m.created_at ? Date.parse(m.created_at) / 1000 : 0);
  const suggested = PROVIDER_PRESETS[kind].models;
  const rank = (id: string) => (suggested.includes(id) ? suggested.indexOf(id) : suggested.length);
  return list
    .filter((m) => typeof m.id === "string" && !NOT_CHAT.test(m.id))
    // Agents need tools (book a call, hand over to you). OpenRouter says which models have them.
    .filter((m) => kind !== "openrouter" || (m.supported_parameters?.includes("tools") && !m.id.includes(":")))
    // OpenAI also lists every dated copy of each model.
    .filter((m) => kind !== "openai" || (/^(gpt|o\d|chatgpt)/.test(m.id) && !/-\d{4}-\d{2}-\d{2}$/.test(m.id)))
    .sort((a, b) => rank(a.id) - rank(b.id) || time(b) - time(a) || a.id.localeCompare(b.id))
    .map((m) => ({ id: m.id, name: m.display_name ?? m.name ?? m.id }));
}

/** Asks the provider whether this key works and which models it can use. */
export async function checkProvider(p: Provider): Promise<ProviderCheck> {
  const label = PROVIDER_PRESETS[p.kind].label;
  const key = keyFor(p);
  const bearer: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};
  if (p.kind === "webhook") return { ok: true, models: [{ id: OWN_AGENT_MODEL, name: "Your agent" }] };
  if (p.kind === "chatgpt") {
    try {
      return { ok: true, models: await planModels(p.id) };
    } catch (err) {
      return { ok: false, rejected: err instanceof ChatGptError, error: err instanceof ChatGptError ? err.message : "Couldn't get ChatGPT's list of models. Try again in a minute." };
    }
  }
  if (!key && p.kind !== "compatible") return { ok: false, rejected: true, error: `Paste your ${label} API key first.` };
  try {
    // OpenRouter shows its model list to anyone, so the key needs its own check.
    if (p.kind === "openrouter") {
      const k = await getJson("https://openrouter.ai/api/v1/key", bearer);
      if (!k.ok) return refused(label, k.status, k.said);
    }
    const r = await {
      openai: () => getJson("https://api.openai.com/v1/models", bearer),
      anthropic: () => getJson("https://api.anthropic.com/v1/models?limit=100", { "x-api-key": key, "anthropic-version": "2023-06-01" }),
      deepseek: () => getJson("https://api.deepseek.com/models", bearer),
      openrouter: () => getJson("https://openrouter.ai/api/v1/models", bearer),
      compatible: () => getJson(`${(p.baseURL ?? "").replace(/\/+$/, "")}/models`, bearer),
    }[p.kind]();
    // Some self-hosted servers don't list their models. The key can still be fine: you type the model's name.
    if (p.kind === "compatible" && r.status === 404) return { ok: true, models: [] };
    if (!r.ok) return refused(label, r.status, r.said);
    return { ok: true, models: tidy(p.kind, r.data ?? []) };
  } catch {
    return {
      ok: false,
      rejected: false,
      error: p.kind === "compatible" ? `Couldn't reach ${p.baseURL}. Is the server running, and is the address right?` : `Couldn't reach ${label}. Check this computer's internet connection.`,
    };
  }
}

function refused(label: string, status: number, said?: string): ProviderCheck {
  const more = said ? ` (${said.slice(0, 160)})` : "";
  if (status === 401 || status === 403) return { ok: false, rejected: true, error: `${label} didn't accept this key. Copy it again and make sure it's still active.${more}` };
  return { ok: false, rejected: false, error: `${label} answered with an error (${status}).${more}` };
}

export type ModelTest = { ok: true; ms: number; reply: string } | { ok: false; error: string };

/** Sends one small message the way an agent does (tools included), so what passes here also works in real chats. */
export async function testModel(p: Provider, model: string, agent?: Agent): Promise<ModelTest> {
  const started = Date.now();
  try {
    if (p.kind === "webhook") {
      const text = "Hi! This is a connection test. Please answer with a short hello.";
      const r = await callExternalAgent(p, {
        event: "dm_ai_chat.message",
        mode: "reply",
        test: true,
        agent: { name: agent?.name ?? "Test" },
        message: text,
        messages: [{ role: "user", content: text }],
      });
      return { ok: true, ms: Date.now() - started, reply: r.text.slice(0, 80) };
    }
    // The owner is asking right now, so try even if the plan's limit was reached a moment ago.
    if (p.kind === "chatgpt") resumePlan(p.id);
    const { text } = await generateText({
      model: languageModel(p, model),
      prompt: "Reply with the single word: ready",
      tools: { note: tool({ description: "Not needed for this message.", inputSchema: z.object({ text: z.string() }) }) },
      maxOutputTokens: 512,
      maxRetries: 0,
      timeout: 30_000,
    });
    return { ok: true, ms: Date.now() - started, reply: text.trim().slice(0, 80) };
  } catch (err) {
    return { ok: false, error: aiErrorText(err) };
  }
}

/** Puts a provider and model to work on these agents, and on "Build with AI" if that has no model yet. */
export function assignToAgents(db: Db, provider: Provider, model: string, agentIds: string[]) {
  for (const a of db.agents) {
    if (agentIds.includes(a.id)) Object.assign(a, { providerId: provider.id, model });
  }
  const current = db.settings.assistant;
  const works = current.model && db.providers.some((p) => p.id === current.providerId);
  if (!works && provider.kind !== "webhook") db.settings.assistant = { providerId: provider.id, model };
}

/** Puts a ChatGPT account that just signed in on the list in Settings → AI. */
export function connectPlan(account: PlanAccount): Provider {
  return updateDb((db) => {
    const had = db.providers.find((p) => p.id === account.id);
    if (had) return had;
    const added: Provider = { id: account.id, kind: "chatgpt", name: PROVIDER_PRESETS.chatgpt.label, apiKey: "" };
    db.providers.push(added);
    return added;
  });
}
