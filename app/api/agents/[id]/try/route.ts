import { invalidJson, readJson } from "@/lib/http";
import { runAgent } from "@/lib/ai/run-agent";
import { markTested } from "@/lib/setup";
import { now, readDb, uid } from "@/lib/store";
import type { Conversation, Stage } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

/** Test chat on the Agents page. Nothing is saved: it runs on a copy, and booking uses a dry calendar. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await readJson<{
    messages: { from: "customer" | "agent"; text: string }[];
    stage?: Stage;
    notes?: string;
  }>(req);
  if (!body) return invalidJson();
  const { stage = "new", notes = "" } = body;
  const messages = (Array.isArray(body.messages) ? body.messages : []).filter((m) => m && typeof m.text === "string" && (m.from === "customer" || m.from === "agent"));
  if (!messages.some((m) => m.from === "customer" && m.text.trim())) return Response.json({ error: "Type a message to test with." }, { status: 400 });
  const db = structuredClone(readDb());
  const agent = db.agents.find((a) => a.id === id);
  if (!agent) return Response.json({ error: "Agent not found" }, { status: 404 });
  const convo: Conversation = {
    id: "test",
    channel: "instagram",
    customer: "Test customer",
    status: "agent",
    agentId: agent.id,
    contactId: null,
    flow: null,
    stage,
    notes,
    unread: 0,
    createdAt: now(),
    updatedAt: now(),
    messages: messages.map((m) => ({ id: uid(), author: m.from, text: m.text, at: now() })),
  };
  markTested();
  const r = await runAgent(db, agent, convo);
  if (r.error) return Response.json({ error: `${agent.name} couldn't reply: ${r.error}` }, { status: 502 });
  return Response.json(r);
}
