import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { agentFromTemplate, ROLE_TEMPLATES } from "@/lib/agents/templates";
import { agentIsLive } from "@/lib/ai/run-agent";
import { readDb, uid, updateDb } from "@/lib/store";
import type { Agent } from "@/lib/types";

export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => agentRows());
}

function agentRows() {
  const db = readDb();
  return db.agents.map((a) => {
    const chats = db.conversations.filter((c) => c.agentId === a.id);
    return {
      ...a,
      live: agentIsLive(db, a),
      stats: {
        chats: chats.length,
        handedOff: chats.filter((c) => c.status === "needs_you").length,
        wins: chats.filter((c) => c.stage === "booked" || c.stage === "won").length,
      },
    };
  });
}

const TEXT = ["name", "goal", "instructions", "knowledge", "link", "model"] as const;

/** Only the fields an agent has, with the right types. Anything else in the request is ignored. */
function clean(input: Partial<Agent>): Partial<Agent> {
  const out: Partial<Agent> = {};
  for (const k of TEXT) if (typeof input[k] === "string") out[k] = input[k];
  if (typeof input.enabled === "boolean") out.enabled = input.enabled;
  if (input.providerId === null || typeof input.providerId === "string") out.providerId = input.providerId || null;
  if (input.role && input.role in ROLE_TEMPLATES) out.role = input.role;
  if (input.tone && ["friendly", "professional", "playful"].includes(input.tone)) out.tone = input.tone;
  if (input.color && ["violet", "sky", "amber", "rose", "emerald", "slate"].includes(input.color)) out.color = input.color;
  return out;
}

/** Create (no id) or update (with id) one agent. */
export async function POST(req: Request) {
  const body = await readJson<Partial<Agent>>(req);
  if (!body) return invalidJson();
  const input = clean(body);
  if (input.name !== undefined && !input.name.trim()) return Response.json({ error: "Give the agent a name." }, { status: 400 });
  const saved = updateDb((db) => {
    const existing = body.id ? db.agents.find((a) => a.id === body.id) : undefined;
    if (existing) return Object.assign(existing, input);
    const created: Agent = { ...agentFromTemplate(input.role ?? "custom"), ...input, id: uid() };
    db.agents.push(created);
    return created;
  });
  return Response.json(saved);
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  updateDb((db) => {
    db.agents = db.agents.filter((a) => a.id !== id);
    for (const c of db.conversations) if (c.agentId === id) c.agentId = null;
    for (const ch of Object.keys(db.settings.channelAgents) as (keyof typeof db.settings.channelAgents)[]) {
      if (db.settings.channelAgents[ch] === id) db.settings.channelAgents[ch] = null;
    }
    for (const a of db.automations) for (const s of a.steps) if (s.type === "agent" && s.agentId === id) s.agentId = null;
  });
  return Response.json({ ok: true });
}
