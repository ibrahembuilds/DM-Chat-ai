import { assignToAgents, testModel } from "@/lib/ai/connect";
import { OWN_AGENT_MODEL } from "@/lib/ai/providers";
import { invalidJson, readJson } from "@/lib/http";
import { readDb, updateDb } from "@/lib/store";

/** "Use this model": sends it one real message, and only if it answers, puts it to work on the chosen agents. */
export async function POST(req: Request) {
  const body = await readJson<{ providerId?: string; model?: string; agentIds?: string[] }>(req);
  if (!body) return invalidJson();
  const db = readDb();
  const provider = db.providers.find((p) => p.id === body.providerId);
  if (!provider) return Response.json({ error: "Provider not found." }, { status: 404 });
  const model = provider.kind === "webhook" ? OWN_AGENT_MODEL : body.model?.trim();
  if (!model) return Response.json({ error: "Pick a model." }, { status: 400 });
  const agentIds = db.agents.map((a) => a.id).filter((id) => !body.agentIds || body.agentIds.includes(id));
  if (!agentIds.length) return Response.json({ error: "Pick at least one agent." }, { status: 400 });

  const test = await testModel(provider, model, db.agents.find((a) => a.id === agentIds[0]));
  if (!test.ok) return Response.json({ error: test.error }, { status: 502 });
  updateDb((d) => assignToAgents(d, provider, model, agentIds));
  return Response.json({ ok: true, ms: test.ms, reply: test.reply, agents: db.agents.filter((a) => agentIds.includes(a.id)).map((a) => a.name) });
}
