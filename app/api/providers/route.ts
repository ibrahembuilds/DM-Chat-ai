import { connection } from "next/server";
import { signOut } from "@/lib/ai/chatgpt";
import { checkProvider } from "@/lib/ai/connect";
import { PROVIDER_PRESETS, toPublic } from "@/lib/ai/providers";
import { invalidJson, readJson } from "@/lib/http";
import { readDb, uid, updateDb } from "@/lib/store";
import type { Provider, ProviderKind } from "@/lib/types";

// API keys are only ever written here and read on the server. GET returns a masked hint.

export async function GET() {
  await connection();
  return Response.json({ providers: readDb().providers.map(toPublic), presets: PROVIDER_PRESETS });
}

/**
 * Adds or changes a provider. The key is checked with the provider first, so a typo is caught here and not in front
 * of a customer. Answers with the models this key can use. `force` saves it anyway when the provider can't be reached.
 */
export async function POST(req: Request) {
  const input = await readJson<Partial<Provider> & { force?: boolean }>(req);
  if (!input) return invalidJson();
  const existing = input.id ? readDb().providers.find((p) => p.id === input.id) : undefined;
  const kind = existing?.kind ?? input.kind;
  if (!kind || !(kind in PROVIDER_PRESETS)) return Response.json({ error: "Pick a provider type." }, { status: 400 });
  if (kind === "chatgpt") return Response.json({ error: "Use “Continue with ChatGPT” to sign in." }, { status: 400 });
  const preset = PROVIDER_PRESETS[kind];
  const baseURL = (input.baseURL ?? existing?.baseURL)?.trim();
  if (preset.needsBaseURL && !isHttpUrl(baseURL)) {
    return Response.json({ error: kind === "webhook" ? "Add your agent's web address, for example https://n8n.mysite.com/webhook/agent." : "Add the base URL, for example http://localhost:11434/v1 for Ollama." }, { status: 400 });
  }
  const next: Provider = {
    id: existing?.id ?? uid(),
    kind,
    name: input.name?.trim() || (existing && existing.name !== defaultName(existing.kind, existing.baseURL) ? existing.name : defaultName(kind, baseURL)),
    // An empty key field means "keep the key I already saved".
    apiKey: input.apiKey?.trim() || existing?.apiKey || "",
    ...(preset.needsBaseURL ? { baseURL } : {}),
  };
  const check = await checkProvider(next);
  if (!check.ok && (check.rejected || !input.force)) return Response.json({ error: check.error, canForce: !check.rejected }, { status: 400 });
  updateDb((db) => {
    const at = db.providers.findIndex((p) => p.id === next.id);
    if (at < 0) db.providers.push(next);
    else db.providers[at] = next;
  });
  return Response.json({ ...toPublic(next), models: check.ok ? check.models : [] });
}

/** "api.groq.com" says more than "OpenAI-compatible" when you have a few of them. */
const defaultName = (kind: ProviderKind, baseURL?: string) => (kind === "webhook" ? "My own agent" : kind === "compatible" && isHttpUrl(baseURL) ? new URL(baseURL!).host : PROVIDER_PRESETS[kind].label);

function isHttpUrl(url: string | undefined) {
  try {
    return /^https?:$/.test(new URL(url ?? "").protocol);
  } catch {
    return false;
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  const signedOut = readDb().providers.find((p) => p.id === id)?.kind === "chatgpt" ? await signOut(id!) : true;
  updateDb((db) => {
    db.providers = db.providers.filter((p) => p.id !== id);
    // Agents that used it fall back to demo mode instead of breaking.
    for (const a of db.agents) if (a.providerId === id) Object.assign(a, { providerId: null, model: "" });
    if (db.settings.assistant.providerId === id) db.settings.assistant = { providerId: null, model: "" };
  });
  return Response.json({ ok: true, signedOut });
}
