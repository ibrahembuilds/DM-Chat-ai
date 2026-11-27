import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { runAgent } from "@/lib/ai/run-agent";
import { msg } from "@/lib/engine";
import { deliverEmailReplies } from "@/lib/email/inbox";
import { now, readDb, transact, updateDb } from "@/lib/store";
import type { Stage, Status } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  const { id } = await ctx.params;
  const db = readDb();
  const convo = db.conversations.find((c) => c.id === id);
  if (!convo) return Response.json({ error: "Chat not found" }, { status: 404 });
  return cachedJson(req, () => ({ ...convo, contact: db.contacts.find((c) => c.id === convo.contactId) ?? null }));
}

type Body =
  | { action: "send"; text: string }
  | { action: "status"; status: Status }
  | { action: "assign"; agentId: string | null }
  | { action: "stage"; stage: Stage }
  | { action: "notes"; notes: string }
  | { action: "read" }
  | { action: "draft" };

export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await readJson<Body>(req);
  if (!body) return invalidJson();

  if (body.action === "draft") {
    const db = readDb();
    const convo = db.conversations.find((c) => c.id === id);
    const agent = db.agents.find((a) => a.id === convo?.agentId) ?? db.agents[0];
    if (!convo || !agent) return Response.json({ error: "Assign an agent to this chat first." }, { status: 400 });
    const draft = await runAgent(db, agent, convo, "draft", db.contacts.find((c) => c.id === convo.contactId));
    if (draft.error) return Response.json({ error: `${agent.name} couldn't write a draft: ${draft.error}` }, { status: 502 });
    return Response.json({ text: draft.text });
  }

  const convo = updateDb((db) => {
    const c = db.conversations.find((x) => x.id === id);
    if (!c) return null;
    const agentName = () => db.agents.find((a) => a.id === c.agentId)?.name ?? "the agent";
    switch (body.action) {
      case "send":
        if (!body.text.trim()) break;
        if (c.status !== "needs_you") {
          // Replying yourself takes the chat over, so the agent stops answering it.
          c.status = "needs_you";
          c.messages.push(msg("system", "You took over this chat."));
        }
        c.messages.push(msg("you", body.text.trim()));
        c.unread = 0;
        c.updatedAt = now();
        break;
      case "status":
        c.status = body.status;
        c.unread = 0;
        if (body.status === "agent") c.messages.push(msg("system", `You handed this chat back to ${agentName()}.`));
        break;
      case "assign":
        c.agentId = body.agentId;
        c.messages.push(msg("system", body.agentId ? `${agentName()} is now handling this chat.` : "No agent on this chat."));
        break;
      case "stage":
        c.stage = body.stage;
        break;
      case "notes":
        c.notes = body.notes;
        break;
      case "read":
        c.unread = 0;
        break;
    }
    return c;
  });
  if (!convo) return Response.json({ error: "Chat not found" }, { status: 404 });
  // Email chats: your reply goes out by email, in the same thread.
  if (body.action === "send" && convo.channel === "email") {
    const sent = await transact(async (db) => {
      const c = db.conversations.find((x) => x.id === id)!;
      await deliverEmailReplies(db, c);
      return c;
    });
    return Response.json(sent);
  }
  return Response.json(convo);
}
