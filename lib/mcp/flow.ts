import { z } from "zod";
import { autoLayout, CONDITION_LABEL, newStep, STEP_META, STEP_ORDER } from "../flows";
import type { Automation, ConditionCheck, Db, FlowEdge, Stage, Step } from "../types";
import { STAGES } from "../types";
import { ToolError } from "./tools/kit";

// Automations as an AI reads and writes them: a flat list of steps that point to the next one by id.
// The canvas keeps steps, connections and positions apart; this turns one into the other and back without losing anything.

const CHECKS = Object.keys(CONDITION_LABEL) as [ConditionCheck, ...ConditionCheck[]];
const UNITS = ["minutes", "hours", "days"] as const;

export const FlowStep = z.strictObject({
  id: z.string().min(1).max(40).describe("Any short name, e.g. ask_email. Keep the ids get_automation gave you when you change an existing step"),
  type: z.enum(STEP_ORDER as [Step["type"], ...Step["type"][]]),
  next: z.string().nullish().describe("Id of the step after this one. Leave out to stop here. Not for choice, condition, book, agent and human"),
  text: z.string().optional().describe("message: what to send"),
  link: z.string().optional().describe("message: a link added below the text"),
  question: z.string().optional().describe("ask, choice, book: what to ask"),
  field: z.string().optional().describe("ask, choice: where to save the answer on the contact: email, phone, name or your own short word"),
  options: z.array(z.strictObject({ label: z.string().min(1), next: z.string().nullish() })).max(13).optional().describe("choice: the buttons (at most 20 characters each) and the step each one leads to"),
  other_next: z.string().nullish().describe("choice, book: step for any other answer"),
  booked_next: z.string().nullish().describe("book: step once a call is booked"),
  check: z.enum(CHECKS).optional().describe("condition: what to look at"),
  value: z.string().optional().describe("condition: the tag, word, channel or stage to compare with"),
  yes_next: z.string().nullish().describe("condition: step when true"),
  no_next: z.string().nullish().describe("condition: step when false"),
  tag: z.string().optional().describe("tag: the tag to add"),
  stage: z.enum(STAGES as [Stage, ...Stage[]]).optional().describe("stage: the lead stage"),
  agent_id: z.string().nullish().describe("agent: who takes over. Leave out for the channel's usual agent"),
  reply_now: z.boolean().optional().describe("agent: true to send a message right away, false to wait for the customer's next one"),
  amount: z.number().positive().max(10_000).optional().describe("wait, event: how long"),
  unit: z.enum(UNITS).optional().describe("wait, event"),
  only_if_no_reply: z.boolean().optional().describe("wait: true (usual) stops the follow-up when the customer writes in the meantime"),
  url: z.string().optional().describe("webhook: the address to send the contact to"),
  to: z.enum(["contact", "me"]).optional().describe("gmail: who gets the email"),
  subject: z.string().optional().describe("gmail"),
  body: z.string().optional().describe("gmail: the email's text"),
  template_id: z.string().optional().describe("gmail: use this email template instead of subject and body"),
  title: z.string().optional().describe("sheet: the sheet's name. event: the event's title"),
  sheet_id: z.string().optional().describe("sheet: from create_google_sheet"),
  sheet_url: z.string().optional().describe("sheet: from create_google_sheet"),
  length_minutes: z.number().positive().max(1440).optional().describe("event: how long it takes"),
  sequence_id: z.string().optional().describe("sequence: from list_email_sequences"),
});
export type FlowStep = z.infer<typeof FlowStep>;

/** The fields each type of step uses, besides id and type. Anything else is refused, so a mix-up is noticed. */
const FIELDS: Record<Step["type"], (keyof FlowStep)[]> = {
  message: ["text", "link", "next"],
  ask: ["question", "field", "next"],
  choice: ["question", "field", "options", "other_next"],
  condition: ["check", "value", "yes_next", "no_next"],
  tag: ["tag", "next"],
  stage: ["stage", "next"],
  wait: ["amount", "unit", "only_if_no_reply", "next"],
  webhook: ["url", "next"],
  agent: ["agent_id", "reply_now"],
  human: [],
  gmail: ["to", "subject", "body", "template_id", "next"],
  book: ["question", "booked_next", "other_next"],
  sheet: ["title", "sheet_id", "sheet_url", "next"],
  event: ["title", "amount", "unit", "length_minutes", "next"],
  sequence: ["sequence_id", "next"],
};

/** For the guide: "message: text, link, next. Send a DM, with an optional link." */
export const STEP_GUIDE = STEP_ORDER.map((t) => `${t} (${FIELDS[t].join(", ") || "no fields"}): ${STEP_META[t].blurb}${STEP_META[t].ends ? " Ends the automation." : ""}`);

export function toFlow(a: Pick<Automation, "steps" | "edges">): { start: string | null; steps: FlowStep[] } {
  const next = (from: string, handle = "out") => a.edges.find((e) => e.from === from && e.handle === handle)?.to ?? null;
  const steps = a.steps.map((s): FlowStep => {
    const { id, type } = s;
    switch (s.type) {
      case "message":
        return { id, type, text: s.text, ...(s.link ? { link: s.link } : {}), next: next(id) };
      case "ask":
        return { id, type, question: s.question, field: s.field, next: next(id) };
      case "choice":
        return { id, type, question: s.question, ...(s.field ? { field: s.field } : {}), options: s.options.map((o) => ({ label: o.label, next: next(id, o.id) })), other_next: next(id, "other") };
      case "condition":
        return { id, type, check: s.check, ...(s.value ? { value: s.value } : {}), yes_next: next(id, "yes"), no_next: next(id, "no") };
      case "tag":
        return { id, type, tag: s.tag, next: next(id) };
      case "stage":
        return { id, type, stage: s.stage, next: next(id) };
      case "wait":
        return { id, type, amount: s.amount, unit: s.unit, only_if_no_reply: s.cancelOnReply, next: next(id) };
      case "webhook":
        return { id, type, url: s.url, next: next(id) };
      case "agent":
        return { id, type, agent_id: s.agentId, reply_now: s.replyNow };
      case "human":
        return { id, type };
      case "gmail":
        return { id, type, to: s.to, subject: s.subject, body: s.body, ...(s.templateId ? { template_id: s.templateId } : {}), next: next(id) };
      case "book":
        return { id, type, question: s.question, booked_next: next(id, "booked"), other_next: next(id, "other") };
      case "sheet":
        return { id, type, title: s.title, ...(s.sheetId ? { sheet_id: s.sheetId, sheet_url: s.sheetUrl } : {}), next: next(id) };
      case "event":
        return { id, type, title: s.title, amount: s.amount, unit: s.unit, length_minutes: s.lengthMin, next: next(id) };
      case "sequence":
        return { id, type, sequence_id: s.sequenceId, next: next(id) };
    }
  });
  return { start: next("trigger"), steps };
}

function toStep(f: FlowStep, was: Step | undefined, db: Db): Step {
  const allowed = new Set<string>(["id", "type", ...FIELDS[f.type]]);
  const odd = Object.entries(f).filter(([k, v]) => v !== undefined && v !== null && !allowed.has(k));
  if (odd.length) throw new ToolError(`Step "${f.id}" is a ${f.type} step, which has no ${odd.map(([k]) => k).join(" or ")}. It uses: ${FIELDS[f.type].join(", ") || "no fields"}.`);
  const exists = (list: { id: string }[], id: string | null | undefined, what: string, tool: string) => {
    if (id && !list.some((x) => x.id === id)) throw new ToolError(`Step "${f.id}": there's no ${what} with id "${id}". Use ${tool} to see them.`);
  };
  // What isn't mentioned keeps its old value on a step that already exists, or gets the usual one on a new step.
  const base = { ...newStep(f.type), ...(was?.type === f.type ? was : {}), id: f.id };
  switch (base.type) {
    case "message":
      return { ...base, text: f.text ?? base.text, link: f.link ?? base.link };
    case "ask":
      return { ...base, question: f.question ?? base.question, field: (f.field ?? base.field).trim().toLowerCase() };
    case "choice": {
      const old = was?.type === "choice" ? was.options : [];
      const options = f.options?.map((o, i) => ({ id: old.find((x) => x.label === o.label)?.id ?? old[i]?.id ?? `${f.id}-${i + 1}`, label: o.label }));
      if (!options?.length) throw new ToolError(`Step "${f.id}": a choice needs options, each with a label and the step it leads to.`);
      // Two options can end up with one old id when labels moved around: start over with new ones then.
      const unique = new Set(options.map((o) => o.id)).size === options.length;
      return { ...base, question: f.question ?? base.question, field: (f.field ?? base.field).trim().toLowerCase(), options: unique ? options : options.map((o, i) => ({ ...o, id: `${f.id}-${i + 1}` })) };
    }
    case "condition":
      return { ...base, check: f.check ?? base.check, value: f.value ?? base.value };
    case "tag":
      return { ...base, tag: (f.tag ?? base.tag).trim().toLowerCase() };
    case "stage":
      return { ...base, stage: f.stage ?? base.stage };
    case "wait":
      return { ...base, amount: f.amount ?? base.amount, unit: f.unit ?? base.unit, cancelOnReply: f.only_if_no_reply ?? base.cancelOnReply };
    case "webhook":
      return { ...base, url: f.url ?? base.url };
    case "agent":
      exists(db.agents, f.agent_id, "agent", "list_agents");
      return { ...base, agentId: f.agent_id === undefined ? base.agentId : f.agent_id, replyNow: f.reply_now ?? base.replyNow };
    case "human":
      return base;
    case "gmail": {
      exists(db.templates, f.template_id, "email template", "list_email_templates");
      const { templateId, ...rest } = base;
      const template = f.template_id ?? (f.subject === undefined && f.body === undefined ? templateId : undefined);
      return { ...rest, to: f.to ?? base.to, subject: f.subject ?? base.subject, body: f.body ?? base.body, ...(template ? { templateId: template } : {}) };
    }
    case "book":
      return { ...base, question: f.question ?? base.question };
    case "sheet":
      return { ...base, title: f.title ?? base.title, sheetId: f.sheet_id ?? base.sheetId, sheetUrl: f.sheet_url ?? base.sheetUrl };
    case "event":
      return { ...base, title: f.title ?? base.title, amount: f.amount ?? base.amount, unit: f.unit ?? base.unit, lengthMin: f.length_minutes ?? base.lengthMin };
    case "sequence":
      exists(db.sequences, f.sequence_id, "email sequence", "list_email_sequences");
      return { ...base, sequenceId: f.sequence_id ?? base.sequenceId };
  }
}

export function fromFlow(flow: { start?: string; steps: FlowStep[] }, was: Automation | undefined, db: Db): Pick<Automation, "steps" | "edges" | "layout"> {
  const ids = new Set(flow.steps.map((s) => s.id));
  if (ids.size < flow.steps.length) throw new ToolError("Two steps have the same id. Give each step its own.");
  if (ids.has("trigger")) throw new ToolError(`"trigger" is taken. Give that step another id.`);
  const steps = flow.steps.map((f) => toStep(f, was?.steps.find((s) => s.id === f.id), db));
  const edges: FlowEdge[] = [];
  const link = (from: string, handle: string, to: string | null | undefined) => {
    if (!to) return;
    if (!ids.has(to)) throw new ToolError(`${from === "trigger" ? "start" : `Step "${from}"`} leads to "${to}", but there's no step with that id.`);
    edges.push({ id: `${from}-${handle}`, from, handle, to });
  };
  link("trigger", "out", flow.start ?? flow.steps[0]?.id);
  flow.steps.forEach((f, i) => {
    const s = steps[i];
    if (s.type === "choice") {
      f.options!.forEach((o, j) => link(s.id, s.options[j].id, o.next));
      link(s.id, "other", f.other_next);
    } else if (s.type === "book") {
      link(s.id, "booked", f.booked_next);
      link(s.id, "other", f.other_next);
    } else if (s.type === "condition") {
      link(s.id, "yes", f.yes_next);
      link(s.id, "no", f.no_next);
    } else if (!STEP_META[s.type].ends) link(s.id, "out", f.next);
  });
  // Keep where the owner put things on the canvas, unless there's something new to place.
  const placed = was && ["trigger", ...ids].every((id) => was.layout[id]);
  return { steps, edges, layout: placed ? Object.fromEntries(["trigger", ...ids].map((id) => [id, was.layout[id]])) : autoLayout({ steps, edges }) };
}
