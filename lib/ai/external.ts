import { STAGES } from "../types";
import type { Agent, Contact, Conversation, Provider, Settings, Stage } from "../types";
import type { AgentResult } from "./run-agent";

// "My own agent": an agent you built somewhere else (n8n, Make, Zapier, your own code) answers the chat.
// We POST the chat to its URL and send whatever it replies. The format is documented in the README
// ("Connect an agent you built yourself"), so keep the two in step.

const TIMEOUT_MS = 60_000;

type Reply = Partial<Record<"reply" | "text" | "output" | "message" | "answer" | "handoffReason" | "note", unknown>> & {
  handoff?: unknown;
  stage?: unknown;
  buttons?: unknown;
  contact?: unknown;
};

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** The body we send. Exported so tests and docs can check it. */
export function externalRequest(agent: Agent, settings: Settings, convo: Conversation, mode: "reply" | "draft", contact: Contact | undefined, test: boolean) {
  return {
    event: "dm_ai_chat.message",
    mode,
    test,
    agent: { id: agent.id, name: agent.name, role: agent.role, goal: agent.goal, instructions: agent.instructions, tone: agent.tone, knowledge: agent.knowledge, link: agent.link },
    business: { name: settings.businessName, info: settings.businessInfo },
    conversation: { id: convo.id, channel: convo.channel, customer: convo.customer, stage: convo.stage, notes: convo.notes },
    contact: contact ? { name: contact.name, email: contact.email, phone: contact.phone, tags: contact.tags, fields: contact.fields } : null,
    message: convo.messages.findLast((m) => m.author === "customer")?.text ?? "",
    messages: convo.messages
      .filter((m) => m.author !== "system")
      .slice(-40)
      .map((m) => ({ role: m.author === "customer" ? "user" : "assistant", content: m.text, at: m.at })),
  };
}

/** Understands { reply: "…" } and the shapes common tools send back by default: { output }, [{ output }], plain text. */
export function readExternalReply(body: string): Omit<AgentResult, "demo"> {
  let data: unknown = body;
  try {
    data = JSON.parse(body);
  } catch {
    // Plain text is fine too.
  }
  if (Array.isArray(data)) data = data[0];
  if (typeof data === "string") return { text: str(data), handoff: false };
  const r = (data && typeof data === "object" ? data : {}) as Reply;
  const c = (r.contact && typeof r.contact === "object" ? r.contact : {}) as Record<string, unknown>;
  const contact = { name: str(c.name, 120), email: str(c.email, 200), phone: str(c.phone, 40) };
  const options = Array.isArray(r.buttons) ? r.buttons.map((b) => str(b, 80)).filter(Boolean).slice(0, 10) : [];
  const handoff = r.handoff === true;
  return {
    text: str(r.reply) || str(r.text) || str(r.output) || str(r.message) || str(r.answer),
    handoff,
    ...(handoff ? { handoffReason: str(r.handoffReason, 300) || "your agent asked for a person" } : {}),
    ...(STAGES.includes(r.stage as Stage) ? { stage: r.stage as Stage } : {}),
    ...(str(r.note) ? { note: str(r.note, 1000) } : {}),
    ...(options.length ? { options } : {}),
    ...(contact.name || contact.email || contact.phone ? { contact } : {}),
  };
}

export async function callExternalAgent(p: Provider, body: unknown): Promise<Omit<AgentResult, "demo">> {
  const res = await fetch(p.baseURL ?? "", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...(p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((err: unknown) => {
    const slow = err instanceof Error && err.name === "TimeoutError";
    throw new Error(slow ? "Your agent took longer than a minute to answer." : `Couldn't reach your agent at ${p.baseURL}. Is it running, and is the address right?`);
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Your agent answered with an error (${res.status}). ${text.slice(0, 160)}`.trim());
  const reply = readExternalReply(text);
  // What n8n and Make answer by default, before your agent has even started. Customers must never see that.
  if (/^(workflow was started|accepted)\.?$/i.test(reply.text)) {
    throw new Error("Your workflow answered before your agent was done. In n8n, set the Webhook node to respond “When Last Node Finishes”. In Make, end with a “Webhook response” module.");
  }
  if (!reply.text && !reply.handoff) throw new Error('Your agent answered without a message. Send back JSON like {"reply": "Hi there!"}.');
  return reply;
}
