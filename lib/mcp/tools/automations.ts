import { z } from "zod";
import { DELETE as deleteAutomation, POST as postAutomation } from "@/app/api/automations/route";
import { POST as testRoute } from "@/app/api/automations/test/route";
import { CONDITION_LABEL, describeStep, problemsOf, shadowedBy, TRIGGER_CHANNELS } from "../../flows";
import { readDb } from "../../store";
import type { Automation, Channel, Contact, Conversation, Trigger } from "../../types";
import { CHANNELS, STAGES, TRIGGER_LABEL } from "../../types";
import { FlowStep, fromFlow, STEP_GUIDE, toFlow } from "../flow";
import { call, find, tool, ToolError, type Tool } from "./kit";

const TRIGGERS = Object.keys(TRIGGER_LABEL) as [Trigger, ...Trigger[]];
const id = z.string().min(1).describe("From list_automations");

/** What's wrong with it, as the editor would show. */
function check(a: Automation) {
  const db = readDb();
  const first = shadowedBy({ ...a, enabled: true }, db.automations.map((x) => (x.id === a.id ? { ...a, enabled: true } : x)));
  const problems = problemsOf(a, db.agents);
  const text = (level: "fix" | "note") => problems.filter((p) => p.level === level).map((p) => (p.node === "trigger" ? p.text : `Step "${p.node}": ${p.text}`));
  return { mustFix: text("fix"), goodToKnow: [...text("note"), ...(first ? [`"${first.name}" is on and answers the same messages first, so this one won't run. Give one of them different keywords or channels.`] : [])] };
}

const brief = (a: Automation) => ({ id: a.id, name: a.name, enabled: a.enabled, trigger: a.trigger, channels: a.channels?.length ? a.channels : TRIGGER_CHANNELS[a.trigger], keywords: a.keywords, timesRun: a.fired });
const full = (a: Automation) => ({ ...brief(a), ...toFlow(a), ...check(a) });
const automation = (key: string) => find(readDb().automations, key, "automation", "list_automations");

const GUIDE = () => {
  const db = readDb();
  return {
    how: [
      "An automation starts when a customer does something (the trigger), then follows its steps. Each step names the next one by id.",
      "Write it with save_automation, try it with test_automation, then switch it on with set_automation_enabled. New ones start switched off.",
      "The first automation that matches a message runs, so two with the same trigger and keywords get in each other's way.",
      "Someone in the middle of an automation finishes it before another one starts.",
    ],
    triggers: TRIGGERS.map((t) => `${t}: someone ${TRIGGER_LABEL[t]} (${TRIGGER_CHANNELS[t].join(", ")})`),
    keywords: "Runs when the message contains one of them. An empty list means any message.",
    steps: STEP_GUIDE,
    condition_checks: Object.entries(CONDITION_LABEL).map(([k, v]) => `${k}: ${v}`),
    rules: [
      "ask, choice and book wait for the customer's answer.",
      "After a comment, Instagram and Messenger allow one private message until the person answers. Start with one message that ends in a question (ask or choice), never with a wait.",
      "Instagram, Messenger and WhatsApp only deliver messages within 24 hours of the customer's last one. Keep waits before a message under 24 hours in total. For longer, ask for the email and use a sequence.",
      "Button labels have at most 20 characters.",
      "Texts may use {name}, {first name}, {email} and any saved answer, like {goal}.",
      "End every path with an agent, a human or a last message. Up to about 12 steps stays easy to follow.",
      "Only use links and prices the owner gave you or that are in the business info.",
      "Ask for the email before a gmail step to the contact, and before a sequence.",
    ],
    agents: db.agents.map((a) => ({ id: a.id, name: a.name, role: a.role })),
    stages: STAGES,
    example: {
      name: "Comment GUIDE: send the guide",
      trigger: "comment",
      keywords: ["guide"],
      start: "ask_email",
      steps: [
        { id: "ask_email", type: "ask", question: "Hey {first name}! Where should I send the guide? Your email is enough 😊", field: "email", next: "tag_lead" },
        { id: "tag_lead", type: "tag", tag: "guide", next: "what_next" },
        { id: "what_next", type: "choice", question: "On its way! Want to talk it through?", options: [{ label: "Yes, book a call", next: "book" }, { label: "Just the guide", next: "bye" }], other_next: "to_agent" },
        { id: "book", type: "book", question: "Pick a time that suits you:", booked_next: "bye", other_next: "to_agent" },
        { id: "bye", type: "message", text: "Perfect. Message me here any time." },
        { id: "to_agent", type: "agent", reply_now: true },
      ],
    },
  };
};

export const automationTools: Tool[] = [
  tool({
    name: "get_automation_guide",
    title: "How automations work",
    kind: "read",
    description: "Read this before writing or changing an automation: every trigger and step type with its fields, the rules Instagram and WhatsApp enforce, the agents you can hand to, and a complete example.",
    input: z.strictObject({}),
    run: async () => GUIDE(),
  }),
  tool({
    name: "list_automations",
    title: "List automations",
    kind: "read",
    description: "All automations in the order they're checked, with what each one does in short, whether it's on, how often it ran, and anything that must be fixed.",
    input: z.strictObject({}),
    async run() {
      const { agents, automations } = readDb();
      const agentName = (key: string | null) => agents.find((x) => x.id === key)?.name ?? "the channel's usual agent";
      return { automations: automations.map((a) => ({ ...brief(a), does: a.steps.slice(0, 8).map((s) => `${s.type}: ${describeStep(s, agentName)}`), mustFix: check(a).mustFix })) };
    },
  }),
  tool({
    name: "get_automation",
    title: "Read an automation",
    kind: "read",
    description: "One automation with all its steps, in the format save_automation takes, and what's wrong with it.",
    input: z.strictObject({ id }),
    run: async (i) => full(automation(i.id)),
  }),
  tool({
    name: "save_automation",
    title: "Create or change an automation",
    kind: "write",
    description:
      "Without an id it creates an automation, switched off. With an id it changes that one: send only what should change, but steps always as the complete list (get them with get_automation first). Read get_automation_guide before writing steps. Answers with the result and what must be fixed before it can work.",
    input: z.strictObject({
      id: z.string().optional(),
      name: z.string().trim().min(1).max(100).optional(),
      trigger: z.enum(TRIGGERS).optional().describe("What starts it"),
      channels: z.array(z.enum(CHANNELS as [Channel, ...Channel[]])).max(5).optional().describe("Only on these channels. Empty = every channel the trigger exists on"),
      keywords: z.array(z.string().trim().min(1).max(60)).max(50).optional().describe("Runs when the message contains one of these. Empty = any message"),
      start: z.string().optional().describe("Id of the first step. Leave out for the first in the list"),
      steps: z.array(FlowStep).min(1).max(60).optional(),
    }),
    async run({ id: key, start, steps, ...rest }, ctx) {
      const was = key ? automation(key) : undefined;
      if (!was && (!steps || !rest.trigger)) throw new ToolError("A new automation needs a trigger and steps. See get_automation_guide.");
      if (start && !steps) throw new ToolError("Send the steps together with start.");
      const trigger = rest.trigger ?? was!.trigger;
      const odd = rest.channels?.filter((c) => !TRIGGER_CHANNELS[trigger].includes(c));
      if (odd?.length) throw new ToolError(`"${trigger}" doesn't exist on ${odd.join(", ")}. It works on: ${TRIGGER_CHANNELS[trigger].join(", ")}.`);
      const before = was && { ...brief(was), ...(steps ? toFlow(was) : {}) };
      const graph = steps ? fromFlow({ start, steps }, was, readDb()) : {};
      const saved = await call<Automation>(ctx, postAutomation, { body: { ...rest, ...graph, ...(was ? { id: was.id } : { name: rest.name ?? "New automation", enabled: false }) } });
      return { ...full(saved), ...(before ? { before } : {}) };
    },
  }),
  tool({
    name: "set_automation_enabled",
    title: "Switch an automation on or off",
    kind: "write",
    description: "On: it answers real customers from now on. It can't be switched on while something in it must be fixed. Off: nobody gets it anymore.",
    input: z.strictObject({ id, enabled: z.boolean() }),
    async run(i, ctx) {
      const a = automation(i.id);
      const c = check(a);
      if (i.enabled && c.mustFix.length) throw new ToolError(`Fix this first, then switch it on:\n- ${c.mustFix.join("\n- ")}`);
      return { ...brief(await call<Automation>(ctx, postAutomation, { body: { id: a.id, enabled: i.enabled } })), goodToKnow: i.enabled ? c.goodToKnow : [] };
    },
  }),
  tool({
    name: "test_automation",
    title: "Try an automation",
    kind: "read",
    description: "Plays a made-up customer through one automation, on or off, and shows every step it took and every message the customer would get. Waits are skipped. Nothing is saved, sent or booked.",
    input: z.strictObject({
      id,
      messages: z.array(z.string().trim().min(1).max(1000)).min(1).max(15).describe("What the customer writes, one after the other. The first one starts it, so it needs a keyword if there are any"),
      channel: z.enum(CHANNELS as [Channel, ...Channel[]]).optional(),
    }),
    async run(i, ctx) {
      const a = automation(i.id);
      const possible = a.channels?.length ? a.channels : TRIGGER_CHANNELS[a.trigger];
      const channel = i.channel ?? possible[0];
      if (!possible.includes(channel)) throw new ToolError(`This automation only runs on ${possible.join(", ")}.`);
      type Sandbox = { conversation: Conversation; contact: Contact };
      let sandbox: Sandbox | null = null;
      const turns: unknown[] = [];
      for (const [n, text] of i.messages.entries()) {
        const seen: number = sandbox?.conversation.messages.length ?? 0;
        const r: { sandbox: Sandbox; trace: { text: string }[] } = await call(ctx, testRoute, { body: { automation: a, sandbox, input: { channel, trigger: n ? "dm" : a.trigger, customer: "test.customer", text } } });
        sandbox = r.sandbox;
        turns.push({
          customer: text,
          answers: sandbox.conversation.messages.slice(seen).filter((m) => m.author !== "customer").map((m) => ({ from: m.author, text: m.text, ...(m.options?.length ? { buttons: m.options } : {}) })),
          whatHappened: r.trace.map((t) => t.text),
        });
      }
      const { contact, conversation } = sandbox!;
      return { channel, turns, inTheEnd: { stage: conversation.stage, waitingForOwner: conversation.status === "needs_you", tags: contact.tags, email: contact.email, phone: contact.phone, fields: contact.fields } };
    },
  }),
  tool({
    name: "delete_automation",
    title: "Delete an automation",
    kind: "delete",
    description: "Deletes an automation for good. To pause it instead, use set_automation_enabled.",
    input: z.strictObject({ id }),
    async run(i, ctx) {
      const a = automation(i.id);
      await call(ctx, deleteAutomation, { method: "DELETE", query: { id: a.id } });
      return { deleted: a.name };
    },
  }),
];
