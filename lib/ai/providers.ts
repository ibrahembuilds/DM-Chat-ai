import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { Provider, ProviderKind, PublicProvider } from "../types";

/**
 * Everything the UI needs to know about each provider type.
 * To add a provider: add a kind in types.ts, a preset here, and a case in languageModel().
 */
export const PROVIDER_PRESETS: Record<
  ProviderKind,
  { label: string; keyUrl: string; envVar: string; models: string[]; needsBaseURL?: boolean; baseURL?: string }
> = {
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
};

/** A key saved in the app wins; otherwise fall back to the environment variable. */
function keyFor(p: Provider) {
  const env = PROVIDER_PRESETS[p.kind].envVar;
  return p.apiKey || (env ? process.env[env] : "") || "";
}

export function languageModel(p: Provider, modelId: string): LanguageModel {
  const apiKey = keyFor(p);
  switch (p.kind) {
    case "openai":
      return createOpenAI({ apiKey })(modelId);
    case "anthropic":
      return createAnthropic({ apiKey })(modelId);
    case "deepseek":
      return createDeepSeek({ apiKey })(modelId);
    case "openrouter":
      return createOpenAICompatible({ name: "openrouter", apiKey, baseURL: PROVIDER_PRESETS.openrouter.baseURL! })(modelId);
    case "compatible":
      return createOpenAICompatible({ name: "compatible", apiKey, baseURL: p.baseURL ?? "" })(modelId);
  }
}

export function toPublic(p: Provider): PublicProvider {
  const { apiKey, ...rest } = p;
  const key = keyFor(p);
  return {
    ...rest,
    hasKey: Boolean(key) || p.kind === "compatible",
    keyHint: apiKey ? `••••${apiKey.slice(-4)}` : key ? "from environment" : "",
  };
}
