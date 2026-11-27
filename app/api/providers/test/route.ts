import { generateText } from "ai";
import { languageModel } from "@/lib/ai/providers";
import { readDb } from "@/lib/store";
import { invalidJson, readJson } from "@/lib/http";

/** Sends a tiny request so the user knows the key and model ID work before an agent uses them. */
export async function POST(req: Request) {
  const body = await readJson<{ providerId: string; model: string }>(req);
  if (!body) return invalidJson();
  const { providerId, model } = body;
  const provider = readDb().providers.find((p) => p.id === providerId);
  if (!provider) return Response.json({ ok: false, error: "Provider not found." }, { status: 404 });
  if (!model?.trim()) return Response.json({ ok: false, error: "Type a model ID to test." }, { status: 400 });
  const started = Date.now();
  try {
    const { text } = await generateText({
      model: languageModel(provider, model.trim()),
      prompt: "Reply with the single word: ready",
      maxOutputTokens: 16,
      maxRetries: 0,
      timeout: 20_000,
    });
    return Response.json({ ok: true, ms: Date.now() - started, reply: text.trim().slice(0, 40) });
  } catch (err) {
    return Response.json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}
