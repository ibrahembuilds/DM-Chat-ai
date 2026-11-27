import { invalidJson, readJson } from "@/lib/http";
import { processIncoming, type Incoming } from "@/lib/engine";
import { readDb } from "@/lib/store";
import type { Automation, Contact, Conversation } from "@/lib/types";

/**
 * Test an automation without touching real data. Runs the engine on a throwaway copy that contains
 * only this (possibly unsaved) automation. The browser keeps the test chat ("sandbox") and sends it
 * back each turn, so multi-step flows like "ask for email" can be tested end to end.
 */
export async function POST(req: Request) {
  const body = await readJson<{
    automation: Automation;
    sandbox: { conversation: Conversation; contact: Contact } | null;
    input: Incoming;
  }>(req);
  if (!body) return invalidJson();
  const { automation, sandbox, input } = body;
  if (!input?.text?.trim()) return Response.json({ error: "Type a message to test with." }, { status: 400 });
  if (!automation?.steps || !automation.edges) return Response.json({ error: "Open an automation to test it." }, { status: 400 });

  const db = structuredClone(readDb());
  db.automations = [{ ...automation, enabled: true }];
  db.conversations = sandbox ? [sandbox.conversation] : [];
  db.contacts = sandbox ? [sandbox.contact] : [];

  const r = await processIncoming(db, { ...input, text: input.text.trim(), customer: input.customer || "test.customer" }, { fastForward: true });
  return Response.json({ sandbox: { conversation: r.convo, contact: r.contact }, trace: r.trace });
}
