import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { agentFromTemplate } from "@/lib/agents/templates";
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

/** Create (no id) or update (with id) one agent. */
export async function POST(req: Request) {
  const input = await readJson<Partial<Agent>>(req);
  if (!input) return invalidJson();
  const saved = updateDb((db) => {
    const existing = input.id ? db.agents.find((a) => a.id === input.id) : undefined;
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
