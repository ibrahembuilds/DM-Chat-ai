import { z } from "zod";
import { autoLayout, CONDITION_LABEL, graphFromSteps, newStep, STEP_META, STEP_ORDER } from "../flows";
import type { Agent, Automation, ConditionCheck, Db, FlowEdge, Stage, Step, Trigger } from "../types";
import { STAGES, TRIGGER_LABEL } from "../types";
import { generateJson } from "./json";
import { languageModel } from "./providers";

// "Build with AI": the user describes an automation in plain words and gets back ready-to-save flows.
// With an AI model it is a real conversation. Without one, a small rule-based parser handles common requests.

export type DraftAutomation = Omit<Automation, "id" | "fired">;
export interface BuilderTurn {
  role: "user" | "assistant";
  text: string;
}
export interface BuilderResult {
  reply: string;
  automations: DraftAutomation[];
  demo: boolean;
}

const TRIGGERS = Object.keys(TRIGGER_LABEL) as Trigger[];

const CHECKS = Object.keys(CONDITION_LABEL) as ConditionCheck[];

// The AI describes a graph as a flat list of nodes that point to each other by id.
// Every field is required-but-nullable so strict structured-output modes (e.g. OpenAI) accept the schema.
const NodeSchema = z.object({
  id: z.string().describe("Short unique id, e.g. n1"),
  type: z.enum(STEP_ORDER as [Step["type"], ...Step["type"][]]),
  next: z.string().nullable().describe("Id of the node that runs after this one (message, ask, tag, stage). null = stop"),
  text: z.string().nullable().describe("message: the DM text"),
  link: z.string().nullable().describe("message: optional link"),
  question: z.string().nullable().describe("ask/choice: the question to send"),
  field: z.string().nullable().describe("ask/choice: contact field to save the answer to: email, phone, name, a short custom name, or null"),
  options: z
    .array(z.object({ label: z.string(), next: z.string().nullable() }))
    .nullable()
    .describe("choice: 2-4 button labels, each with the id of the node its path leads to"),
  otherNext: z.string().nullable().describe("choice: node for answers that match no option"),
  check: z.enum(CHECKS as [ConditionCheck, ...ConditionCheck[]]).nullable().describe("condition: what to check"),
  value: z.string().nullable().describe("condition: the tag, word, channel or stage to compare with"),
  yes: z.string().nullable().describe("condition: node id when true"),
  no: z.string().nullable().describe("condition: node id when false"),
  tag: z.string().nullable().describe("tag: a short lowercase tag"),
  stage: z.enum(STAGES as [Stage, ...Stage[]]).nullable().describe("stage: the lead stage"),
  agentName: z.string().nullable().describe("agent: exact name of an existing agent, or null for the channel's default"),
  amount: z.number().nullable().describe("wait: how long, e.g. 1"),
  unit: z.enum(["minutes", "hours", "days"]).nullable().describe("wait: unit of time"),
  cancelOnReply: z.boolean().nullable().describe("wait: true = follow-up that only continues if the customer doesn't reply"),
  url: z.string().nullable().describe("webhook: URL to send the contact to (only if the user gave one)"),
  replyNow: z.boolean().nullable().describe("agent: true if the agent should send a message right away"),
  to: z.enum(["contact", "me"]).nullable().describe("gmail: who gets the email"),
  subject: z.string().nullable().describe("gmail: subject; may use {name}, {email}, {goal}…"),
  body: z.string().nullable().describe("gmail: the email text; may use {name}, {email}, {goal}…"),
  title: z.string().nullable().describe("sheet: name of the Google Sheet; event: event title, may use {name}"),
  bookedNext: z.string().nullable().describe("book: node id after the call is booked (use otherNext for anything else)"),
  lengthMin: z.number().nullable().describe("event: length in minutes"),
});

const AutomationSchema = z.object({
  name: z.string(),
  trigger: z.enum(TRIGGERS as [Trigger, ...Trigger[]]),
  keywords: z.array(z.string()).describe("Words that start it. Empty = any message."),
  start: z.string().describe("Id of the first node after the trigger"),
  nodes: z.array(NodeSchema),
});

const BuilderSchema = z.object({
  reply: z.string().describe("Short, friendly message to the user: what you built, or one clarifying question"),
  automations: z.array(AutomationSchema).describe("Complete automations to propose. Empty if you need to ask something first."),
});

type AiNode = z.infer<typeof NodeSchema>;

function toStep(n: AiNode, agents: Agent[]): Step {
  const base = newStep(n.type);
  switch (base.type) {
    case "message":
      return { ...base, text: n.text ?? "", link: n.link ?? "" };
    case "ask":
      return { ...base, question: n.question ?? base.question, field: (n.field ?? "email").toLowerCase().trim() };
    case "choice":
      return {
        ...base,
        question: n.question ?? base.question,
        field: (n.field ?? "").toLowerCase().trim(),
        options: (n.options ?? []).map((o, i) => ({ id: base.options[i]?.id ?? Math.random().toString(36).slice(2, 10), label: o.label })),
      };
    case "condition":
      return { ...base, check: n.check ?? "has_email", value: n.value ?? "" };
    case "tag":
      return { ...base, tag: (n.tag ?? "").toLowerCase() };
    case "stage":
      return { ...base, stage: n.stage ?? "qualified" };
    case "agent":
      return { ...base, agentId: agents.find((a) => a.name.toLowerCase() === n.agentName?.toLowerCase())?.id ?? null, replyNow: n.replyNow ?? false };
    case "wait":
      return { ...base, amount: n.amount ?? base.amount, unit: n.unit ?? (n.amount ? "days" : base.unit), cancelOnReply: n.cancelOnReply ?? true };
    case "webhook":
      return { ...base, url: n.url ?? "" };
    case "human":
      return base;
    case "gmail":
      return { ...base, to: n.to ?? "contact", subject: n.subject ?? base.subject, body: n.body ?? base.body };
    case "book":
      return { ...base, question: n.question ?? base.question };
    case "sheet":
      return { ...base, title: n.title ?? "" };
    case "event":
      return { ...base, title: n.title ?? base.title, amount: n.amount ?? 1, unit: n.unit ?? "days", lengthMin: n.lengthMin ?? 15 };
    case "sequence":
      return base;
  }
}

/** Turns the AI's id-linked node list into steps + edges + a tidy layout. */
function toGraph(a: z.infer<typeof AutomationSchema>, agents: Agent[]): DraftAutomation {
  const ids = new Map<string, string>();
  const steps = a.nodes.map((n) => {
    const st = toStep(n, agents);
    ids.set(n.id, st.id);
    return st;
  });
  const edges: FlowEdge[] = [];
  const link = (from: string, handle: string, aiTo: string | null) => {
    const to = aiTo ? ids.get(aiTo) : undefined;
    if (to) edges.push({ id: Math.random().toString(36).slice(2, 10), from, handle, to });
  };
  link("trigger", "out", a.start);
  a.nodes.forEach((n, i) => {
    const st = steps[i];
    if (st.type === "choice") {
      (n.options ?? []).forEach((o, j) => st.options[j] && link(st.id, st.options[j].id, o.next));
      link(st.id, "other", n.otherNext);
    } else if (st.type === "book") {
      link(st.id, "booked", n.bookedNext ?? n.next);
      link(st.id, "other", n.otherNext);
    } else if (st.type === "condition") {
      link(st.id, "yes", n.yes);
      link(st.id, "no", n.no);
    } else if (!STEP_META[st.type].ends) {
      link(st.id, "out", n.next);
    }
  });
  return {
    name: a.name,
    enabled: true,
    trigger: a.trigger,
    keywords: a.keywords.map((k) => k.trim()).filter(Boolean),
    steps,
    edges,
    layout: autoLayout({ steps, edges }),
  };
}

function pickModel(db: Db) {
  const { providerId, model } = db.settings.assistant;
  // "My own agent" answers chats only; building needs a real model.
  const models = db.providers.filter((x) => x.kind !== "webhook");
  const p = models.find((x) => x.id === providerId);
  if (p && model) return languageModel(p, model);
  // Fall back to the first agent that is connected to a real model.
  for (const a of db.agents) {
    const ap = models.find((x) => x.id === a.providerId);
    if (ap && a.model) return languageModel(ap, a.model);
  }
  return null;
}

export async function buildAutomations(db: Db, turns: BuilderTurn[]): Promise<BuilderResult> {
  const model = pickModel(db);
  if (!model) return demoBuild(db, turns);

  const steps = STEP_ORDER.map((t) => `- ${t}: ${STEP_META[t].blurb}${STEP_META[t].ends ? " Ends the automation." : ""}`).join("\n");
  const output = await generateJson({
    model,
    schema: BuilderSchema,
    instructions: [
      `You build DM automations for ${db.settings.businessName || "a business"} in a tool similar to ManyChat.`,
      "An automation is a graph: a trigger, optional keywords, and nodes connected by paths. Use 'choice' to let the customer pick a path with buttons, and 'condition' to branch on what we know.",
      `Triggers: ${TRIGGERS.map((t) => `${t} (${TRIGGER_LABEL[t]})`).join(", ")}.`,
      `Node types:\n${steps}`,
      `Condition checks: ${CHECKS.map((c) => `${c} (${CONDITION_LABEL[c]})`).join(", ")}.`,
      "Use 'wait' with cancelOnReply=true for follow-ups (e.g. nudge after 20 hours if no reply). Instagram, Messenger and WhatsApp only deliver messages within 24 hours of the customer's last one, so keep waits before a message under 24 hours in total; if the user wants a longer wait there, tell them and use 20 hours, or an 'ask' for the email plus a 'sequence'.",
      "After a comment, only one private message can be sent until the person answers. So start comment automations with ONE message that ends in a question ('ask' or 'choice'), and never put a 'wait' before the first answer.",
      "Button labels are at most 20 characters. Messages may use {name}, {first name} and any saved answer like {goal}.",
      "Use 'webhook' only for Zapier, Make, n8n or a CRM.",
      "Google steps (the owner's own Google account): 'gmail' emails the contact or the owner; 'sheet' logs the contact in a Google Sheet (set only its title; the owner creates the sheet with one click); 'book' offers free calendar times as buttons and books the call (paths: bookedNext and otherNext); 'event' puts a reminder on the owner's calendar after amount+unit. Ask for the email before a 'gmail' to the contact.",
      "Rules: 'ask' and 'choice' pause until the customer answers. 'agent' and 'human' end a path. Every path should end in an agent, a human, or a final message. Keep it to 12 nodes or fewer.",
      "Write messages in a warm DM style with an emoji at most. Use links only if the user gave them or they appear in the business info.",
      `Agents you can hand to: ${db.agents.map((a) => `${a.name} (${a.role})`).join(", ") || "none"}.`,
      `Lead stages: ${STAGES.join(", ")}.`,
      "If the request is clear, propose complete automations right away. If something essential is missing, ask ONE short question and return no automations.",
      "When the user asks for changes, return the full updated automation.",
      `\nBusiness info:\n${db.settings.businessInfo}`,
    ].join("\n"),
    messages: turns.map((t) => ({ role: t.role, content: t.text })),
  });
  return {
    reply: output.reply,
    automations: output.automations.map((a) => toGraph(a, db.agents)),
    demo: false,
  };
}

// ---------- Demo builder (no AI key) ----------

function demoBuild(db: Db, turns: BuilderTurn[]): BuilderResult {
  const userTexts = turns.filter((t) => t.role === "user").map((t) => t.text);
  const all = userTexts.join("\n");
  const lower = all.toLowerCase();

  const trigger: Trigger = /story repl|reply to (my )?story/.test(lower) ? "story_reply" : /mention/.test(lower) ? "mention" : /comment/.test(lower) ? "comment" : "dm";

  // Keyword: the latest quoted word, or an ALL-CAPS word like LINK.
  let keywords: string[] = [];
  for (const t of userTexts) {
    const quoted = [...t.matchAll(/["“'‘]([^"”'’]{1,30})["”'’]/g)].map((m) => m[1].trim());
    const caps = [...t.matchAll(/\b([A-Z]{2,20})\b/g)].map((m) => m[1]).filter((w) => !["DM", "AI", "I", "OK", "URL"].includes(w));
    const found = quoted.length ? quoted : caps;
    if (found.length) keywords = [...new Set(found.map((k) => k.toLowerCase()))];
  }

  const link = all.match(/https?:\/\/\S+/)?.[0]?.replace(/[).,]+$/, "") ?? "";
  const steps: Step[] = [];
  steps.push({ ...(newStep("message") as Extract<Step, { type: "message" }>), text: link ? "Here's the link you asked for! ✨" : "Hey! Thanks for reaching out 🙌", link });

  const asks: [RegExp, string, string][] = [
    [/\bemail\b/, "email", "What's the best email to send it to? 📩"],
    [/\bphone|number\b/, "phone", "What's the best number to reach you on?"],
    [/\b(their|the) name\b|\bask.{0,10}name\b/, "name", "What's your name?"],
  ];
  for (const [re, field, question] of asks) {
    if (re.test(lower)) steps.push({ ...(newStep("ask") as Extract<Step, { type: "ask" }>), field, question });
  }
  if (steps.some((s) => s.type === "ask")) steps.push({ ...(newStep("message") as Extract<Step, { type: "message" }>), text: "Got it, thank you! 🙏" });

  const tag = lower.match(/tag(?:ged)?(?: them)?(?: as)? ["“']?([a-z0-9-]{2,24})/)?.[1];
  if (tag) steps.push({ ...(newStep("tag") as Extract<Step, { type: "tag" }>), tag });
  const stage = STAGES.find((s) => lower.includes(s === "booked" ? "booked" : s));
  if (stage && stage !== "new") steps.push({ ...(newStep("stage") as Extract<Step, { type: "stage" }>), stage });

  // Google steps: log them in a sheet, email them, offer a call, remind me.
  if (/sheet/.test(lower) && !/zapier|webhook|make\.com|n8n/.test(lower)) {
    steps.push({ ...(newStep("sheet") as Extract<Step, { type: "sheet" }>), title: `${db.settings.businessName} leads` });
  }
  if (/\bemail (them|it|the)\b|send (them )?an email|gmail/.test(lower)) {
    steps.push({ ...(newStep("gmail") as Extract<Step, { type: "gmail" }>), subject: "Here's what you asked for, {name}" });
  }
  if (/offer (them )?(a )?call|book(ing)? (a )?call|offer times|let them book/.test(lower)) steps.push(newStep("book"));
  if (/remind me|calendar (event|reminder)|add (it )?to my calendar/.test(lower)) {
    const days = /tomorrow/.test(lower) ? 1 : Number(lower.match(/in (\d+) days?/)?.[1] ?? 1);
    steps.push({ ...(newStep("event") as Extract<Step, { type: "event" }>), amount: days, unit: "days" });
  }

  // "send to zapier / make / my crm / webhook"
  if (/zapier|make\.com|\bmake\b|webhook|crm|n8n/.test(lower)) {
    const hook = all.match(/https?:\/\/\S*(hook|zapier|make\.com|script\.google)\S*/i)?.[0] ?? "";
    steps.push({ ...(newStep("webhook") as Extract<Step, { type: "webhook" }>), url: hook });
  }
  // "follow up after 2 days if they don't reply"
  if (/follow[- ]?up|(don'?t|do not|doesn'?t|no) reply|go(es)? quiet|nudge/.test(lower)) {
    const m = lower.match(/(\d+)\s*(minute|hour|day)s?/);
    const unit = m ? (`${m[2]}s` as "minutes" | "hours" | "days") : "hours";
    steps.push({ ...(newStep("wait") as Extract<Step, { type: "wait" }>), amount: m ? Number(m[1]) : 20, unit, cancelOnReply: true });
    steps.push({ ...(newStep("message") as Extract<Step, { type: "message" }>), text: "Hey! Just checking in. Any questions I can help with? 😊" });
  }

  const agent =
    db.agents.find((a) => lower.includes(a.name.toLowerCase())) ??
    db.agents.find((a) => (a.role === "setter" && /setter|book|call/.test(lower)) || (a.role === "sales" && /sales|sell|buy/.test(lower)) || (a.role === "support" && /support|help/.test(lower)));
  if (/(send|hand|pass|forward).{0,20}\b(me|human|team|person)\b/.test(lower)) steps.push(newStep("human"));
  else if (agent) steps.push({ ...(newStep("agent") as Extract<Step, { type: "agent" }>), agentId: agent.id, replyNow: trigger === "comment" });

  const kw = keywords.length ? `“${keywords.join("”, “")}”` : "any message";
  const name = `${trigger === "comment" ? "Comment" : trigger === "mention" ? "Story mention" : trigger === "story_reply" ? "Story reply" : "DM"}: ${keywords[0] ?? "any"}`;
  return {
    reply: `Here's a first version: when someone ${TRIGGER_LABEL[trigger]} with ${kw}, it runs ${steps.length} steps. Open it in the editor to fine-tune the messages, or tell me what to change. (Demo builder: connect an AI model in Settings for a smarter builder.)`,
    automations: [{ name, enabled: true, trigger, keywords, ...graphFromSteps(steps) }],
    demo: true,
  };
}
