import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { runAgent } from "@/lib/ai/run-agent";
import { replyWindow } from "@/lib/channels/deliver";
import { deliverReplies } from "@/lib/deliver";
import { msg, takeOver } from "@/lib/engine";
import { now, readDb, transact, updateDb } from "@/lib/store";
import type { Conversation, Db, Stage, Status } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  const { id } = await ctx.params;
  const db = readDb();
  const convo = db.conversations.find((c) => c.id === id);
  if (!convo) return Response.json({ error: "Chat not found" }, { status: 404 });
  return cachedJson(req, () => chatView(db, convo));
}

/** A chat as the Inbox shows it, with whether Meta lets you reply right now. */
const chatView = (db: Db, convo: Conversation) => ({ ...convo, contact: db.contacts.find((c) => c.id === convo.contactId) ?? null, window: replyWindow(convo) });

type Body =
  | { action: "send"; text: string }
  | { action: "retry"; messageId: string }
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
        if (!body.text?.trim()) break;
        // Replying yourself takes the chat over, so the agent stops answering it.
        takeOver(c, "You took over this chat.");
        c.messages.push(msg("you", body.text.trim()));
        c.unread = 0;
        c.updatedAt = now();
        break;
      case "retry": {
        const m = c.messages.find((x) => x.id === body.messageId);
        // Only what failed. WhatsApp sometimes accepts a message and fails later, so it can already have an id.
        if (m?.deliveryError) m.deliveryError = m.externalId = m.receipt = undefined;
        if (m?.emailError) m.emailError = undefined;
        break;
      }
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
  // Email, Instagram, Messenger and WhatsApp: your reply goes out now, and the answer says whether it arrived.
  if ((body.action === "send" || body.action === "retry") && (convo.email || convo.external)) {
    // Its own lane: your message never waits for an agent that's still thinking.
    await transact(async (db) => {
      const c = db.conversations.find((x) => x.id === id);
      if (c) await deliverReplies(db, c);
    }, `send:${id}`);
  }
  const db = readDb();
  return Response.json(chatView(db, db.conversations.find((c) => c.id === id) ?? convo));
}
