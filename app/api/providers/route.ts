import { connection } from "next/server";
import { PROVIDER_PRESETS, toPublic } from "@/lib/ai/providers";
import { readDb, uid, updateDb } from "@/lib/store";
import type { Provider } from "@/lib/types";
import { invalidJson, readJson } from "@/lib/http";

// API keys are only ever written here and read on the server. GET returns a masked hint.

export async function GET() {
  await connection();
  return Response.json({ providers: readDb().providers.map(toPublic), presets: PROVIDER_PRESETS });
}

export async function POST(req: Request) {
  const input = await readJson<Partial<Provider> & { apiKey?: string }>(req);
  if (!input) return invalidJson();
  if (!input.kind || !(input.kind in PROVIDER_PRESETS)) return Response.json({ error: "Pick a provider type." }, { status: 400 });
  if (input.kind === "compatible" && !input.baseURL?.startsWith("http")) {
    return Response.json({ error: "Add the base URL, for example http://localhost:11434/v1 for Ollama." }, { status: 400 });
  }
  const saved = updateDb((db) => {
    const existing = input.id ? db.providers.find((p) => p.id === input.id) : undefined;
    if (existing) {
      existing.name = input.name?.trim() || existing.name;
      existing.baseURL = input.baseURL ?? existing.baseURL;
      // An empty key field means "keep the key I already saved".
      if (input.apiKey) existing.apiKey = input.apiKey.trim();
      return existing;
    }
    const created: Provider = {
      id: uid(),
      kind: input.kind!,
      name: input.name?.trim() || PROVIDER_PRESETS[input.kind!].label,
      apiKey: input.apiKey?.trim() ?? "",
      ...(input.baseURL ? { baseURL: input.baseURL.trim() } : {}),
    };
    db.providers.push(created);
    return created;
  });
  return Response.json(toPublic(saved));
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  updateDb((db) => {
    db.providers = db.providers.filter((p) => p.id !== id);
    // Agents that used it fall back to demo mode instead of breaking.
    for (const a of db.agents) if (a.providerId === id) a.providerId = null;
  });
  return Response.json({ ok: true });
}
