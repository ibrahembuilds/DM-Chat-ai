import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { Provider, ProviderKind, PublicProvider } from "../types";
import { planAccount, planState } from "./chatgpt";
import { planModel } from "./chatgpt-model";

/**
 * Everything the UI needs to know about each provider type.
 * To add a provider: add a kind in types.ts, a preset here, a case in languageModel(), and how to list
 * its models in lib/ai/connect.ts. `models` are suggestions: the live list from your own key wins.
 */
export const PROVIDER_PRESETS: Record<
  ProviderKind,
  { label: string; keyUrl: string; envVar: string; models: string[]; needsBaseURL?: boolean; baseURL?: string }
> = {
  chatgpt: {
    label: "ChatGPT plan",
    keyUrl: "",
    envVar: "",
    models: [],
  },
  openai: {
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    envVar: "OPENAI_API_KEY",
    models: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-5.4-mini"],
  },
  anthropic: {
    label: "Anthropic",
    keyUrl: "https://console.anthropic.com/settings/keys",
    envVar: "ANTHROPIC_API_KEY",
    models: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
  },
  openrouter: {
    label: "OpenRouter",
    keyUrl: "https://openrouter.ai/keys",
    envVar: "OPENROUTER_API_KEY",
    baseURL: "https://openrouter.ai/api/v1",
    models: ["anthropic/claude-sonnet-5.5", "openai/gpt-6.2-sol", "google/gemini-3.8-flash", "deepseek/deepseek-v4-flash"],
  },
  deepseek: {
    label: "DeepSeek",
    keyUrl: "https://platform.deepseek.com/api_keys",
    envVar: "DEEPSEEK_API_KEY",
    models: ["deepseek-v4-flash", "deepseek-v4-pro"],
  },
  compatible: {
    label: "OpenAI-compatible (Ollama, Groq, LM Studio…)",
    keyUrl: "",
    envVar: "",
    needsBaseURL: true,
    models: [],
  },
  webhook: {
    label: "My own agent (n8n, Make, your code)",
    keyUrl: "",
    envVar: "",
    needsBaseURL: true,
    models: [],
  },
};

export { OWN_AGENT_MODEL } from "../types";

/** A key saved in the app wins; otherwise fall back to the environment variable. */
export function keyFor(p: Provider) {
  const env = PROVIDER_PRESETS[p.kind].envVar;
  return p.apiKey || (env ? process.env[env] : "") || "";
}

// supportsStructuredOutputs: send the JSON schema along. Without it the model only hears "answer in JSON", not which
// fields. generateJson() (lib/ai/json.ts) handles models that refuse it.
export function languageModel(p: Provider, modelId: string): LanguageModel {
  const apiKey = keyFor(p);
  switch (p.kind) {
    case "chatgpt":
      return planModel(p.id, modelId);
    case "openai":
      return createOpenAI({ apiKey })(modelId);
    case "anthropic":
      return createAnthropic({ apiKey })(modelId);
    case "deepseek":
      return createDeepSeek({ apiKey })(modelId);
    case "openrouter":
      return createOpenAICompatible({ name: "openrouter", apiKey, baseURL: PROVIDER_PRESETS.openrouter.baseURL!, supportsStructuredOutputs: true })(modelId);
    case "compatible":
      return createOpenAICompatible({ name: "compatible", apiKey, baseURL: p.baseURL ?? "", supportsStructuredOutputs: true })(modelId);
    case "webhook":
      throw new Error("Your own agent only answers chats. Pick an AI model for this.");
  }
}

export function toPublic(p: Provider): PublicProvider {
  const { apiKey, ...rest } = p;
  if (p.kind === "chatgpt") {
    const state = planState(p.id);
    return { ...rest, hasKey: state !== "signed-out", keyHint: "", plan: { email: planAccount(p.id)?.email ?? "", state } };
  }
  const key = keyFor(p);
  return {
    ...rest,
    hasKey: Boolean(key) || p.kind === "compatible" || p.kind === "webhook",
    keyHint: apiKey ? `••••${apiKey.slice(-4)}` : key ? "from environment" : "",
  };
}
