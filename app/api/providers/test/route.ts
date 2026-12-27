import { testModel } from "@/lib/ai/connect";
import { OWN_AGENT_MODEL } from "@/lib/ai/providers";
import { invalidJson, readJson } from "@/lib/http";
import { readDb } from "@/lib/store";

/** Sends a tiny request so the user knows the key and model ID work before an agent uses them. */
export async function POST(req: Request) {
  const body = await readJson<{ providerId: string; model: string }>(req);
  if (!body) return invalidJson();
  const provider = readDb().providers.find((p) => p.id === body.providerId);
  if (!provider) return Response.json({ ok: false, error: "Provider not found." }, { status: 404 });
  const model = provider.kind === "webhook" ? OWN_AGENT_MODEL : body.model?.trim();
  if (!model) return Response.json({ ok: false, error: "Type a model ID to test." }, { status: 400 });
  return Response.json(await testModel(provider, model));
}
