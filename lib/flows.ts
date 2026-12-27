import type { Automation, Channel, ConditionCheck, FlowEdge, Step, StepType, Trigger } from "./types";
import { CONTACT_FIELDS, STAGE_LABEL } from "./types";

// Everything about automation nodes that both the server and the canvas need:
// names, colors, which outputs ("paths") each node has, and helpers to wire and lay out a flow.
// Icons live in components/automations/node-icons.tsx so this file stays server-safe.

export const STEP_META: Record<StepType, { label: string; blurb: string; color: string; ends?: boolean; group: "Send" | "Ask" | "Logic" | "Update" | "Google" | "Hand off" }> = {
  message: { label: "Send message", blurb: "Send a DM, with an optional link.", color: "#3b82f6", group: "Send" },
  ask: { label: "Ask & save", blurb: "Ask a question and save the answer to the contact.", color: "#8b5cf6", group: "Ask" },
  choice: { label: "Choice", blurb: "Ask a question with buttons. Each answer takes its own path.", color: "#d946ef", group: "Ask" },
  condition: { label: "If / else", blurb: "Check something and go down the Yes or No path.", color: "#f59e0b", group: "Logic" },
  tag: { label: "Add tag", blurb: "Label the contact, e.g. “lead” or “vip”.", color: "#10b981", group: "Update" },
  stage: { label: "Set lead stage", blurb: "Move the lead to a stage.", color: "#14b8a6", group: "Update" },
  wait: { label: "Wait / follow up", blurb: "Pause, then continue. Great for nudging leads who go quiet.", color: "#64748b", group: "Logic" },
  webhook: { label: "Send to app", blurb: "Send the contact to Zapier, Make, n8n or your CRM.", color: "#0ea5e9", group: "Update" },
  agent: { label: "Agent takes over", blurb: "An AI agent continues the chat.", color: "#6366f1", ends: true, group: "Hand off" },
  human: { label: "Send to me", blurb: "The chat goes to your inbox as “Needs you”.", color: "#ef4444", ends: true, group: "Hand off" },
  gmail: { label: "Send email", blurb: "Email the contact or yourself, written here or from a template.", color: "#ea4335", group: "Google" },
  book: { label: "Offer booking", blurb: "Offer free times from your calendar as buttons and book the call.", color: "#4285f4", group: "Google" },
  sheet: { label: "Add to Sheet", blurb: "Log the contact in a Google Sheet.", color: "#0f9d58", group: "Google" },
  sequence: { label: "Email sequence", blurb: "Start a series of emails for them (Email → Sequences).", color: "#a855f7", group: "Send" },
  event: { label: "Calendar event", blurb: "Put a reminder for you on your Google Calendar.", color: "#fbbc04", group: "Google" },
};

export const STEP_ORDER: StepType[] = ["message", "sequence", "ask", "choice", "condition", "wait", "tag", "stage", "webhook", "gmail", "book", "sheet", "event", "agent", "human"];

/** Steps that stop and wait for the customer's answer. */
const ASKS: StepType[] = ["ask", "choice", "book"];

/** Which chats each trigger can come from. */
export const TRIGGER_CHANNELS: Record<Trigger, Channel[]> = {
  comment: ["instagram", "messenger"],
  dm: ["instagram", "messenger", "whatsapp", "website", "email"],
  story_reply: ["instagram"],
  mention: ["instagram"],
};

/** A copy with fresh ids everywhere, wired the same way. Starts switched off so it can't fire twice. */
export function duplicateAutomation(a: Automation): Omit<Automation, "id"> {
  const ids = new Map(a.steps.map((s) => [s.id, rid()]));
  const map = (id: string) => ids.get(id) ?? id;
  return {
    name: `Copy of ${a.name}`,
    enabled: false,
    trigger: a.trigger,
    ...(a.channels ? { channels: [...a.channels] } : {}),
    keywords: [...a.keywords],
    steps: a.steps.map((s) => ({
      ...structuredClone(s),
      id: map(s.id),
      ...(s.type === "choice" ? { options: s.options.map((o) => ({ ...o })) } : {}),
    })),
    edges: a.edges.map((e) => ({ id: rid(), from: map(e.from), handle: e.handle, to: map(e.to) })),
    layout: Object.fromEntries(Object.entries(a.layout).map(([k, v]) => [map(k), { ...v }])),
    fired: 0,
  };
}

export const WAIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const;

export const CONDITION_LABEL: Record<ConditionCheck, string> = {
  has_email: "Contact has an email",
  has_phone: "Contact has a phone",
  has_tag: "Contact has tag",
  message_contains: "Last message contains",
  channel_is: "Channel is",
  stage_is: "Lead stage is",
};
export const CONDITION_NEEDS_VALUE: Record<ConditionCheck, boolean> = {
  has_email: false,
  has_phone: false,
  has_tag: true,
  message_contains: true,
  channel_is: true,
  stage_is: true,
};

const rid = () => Math.random().toString(36).slice(2, 10);

export function newStep(type: StepType): Step {
  const id = rid();
  switch (type) {
    case "message":
      return { id, type, text: "", link: "" };
    case "ask":
      return { id, type, question: "What's the best email to send it to?", field: "email" };
    case "choice":
      return {
        id,
        type,
        question: "What are you most interested in?",
        options: [
          { id: rid(), label: "Option A" },
          { id: rid(), label: "Option B" },
        ],
        field: "",
      };
    case "condition":
      return { id, type, check: "has_email", value: "" };
    case "tag":
      return { id, type, tag: "" };
    case "stage":
      return { id, type, stage: "qualified" };
    case "wait":
      // Under 24 hours: Instagram, Messenger and WhatsApp don't deliver later follow-ups (see problemsOf).
      return { id, type, amount: 20, unit: "hours", cancelOnReply: true };
    case "webhook":
      return { id, type, url: "" };
    case "agent":
      return { id, type, agentId: null, replyNow: false };
    case "human":
      return { id, type };
    case "gmail":
      return { id, type, to: "contact", subject: "Thanks for reaching out!", body: "Hi {name},\n\nThanks for your message. Here's what we talked about…\n\nSee you soon!" };
    case "book":
      return { id, type, question: "Want to hop on a quick call? Pick a time that works for you:" };
    case "sheet":
      return { id, type, title: "", sheetId: "", sheetUrl: "" };
    case "event":
      return { id, type, title: "Follow up with {name}", amount: 1, unit: "days", lengthMin: 15 };
    case "sequence":
      return { id, type, sequenceId: "" };
  }
}

/** The paths that leave a node. Single-path nodes use "out"; ending nodes have none. */
export function outputsOf(step: Step): { id: string; label: string }[] {
  switch (step.type) {
    case "choice":
      return [...step.options.map((o) => ({ id: o.id, label: o.label || "Option" })), { id: "other", label: "Anything else" }];
    case "condition":
      return [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ];
    case "book":
      return [
        { id: "booked", label: "Booked" },
        { id: "other", label: "Anything else" },
      ];
    case "agent":
    case "human":
      return [];
    default:
      return [{ id: "out", label: "" }];
  }
}

export function fieldLabel(field: string) {
  return CONTACT_FIELDS.find((f) => f.id === field)?.label ?? field;
}

/** One-line summary of a node, used on cards, in lists and in test traces. */
export function describeStep(step: Step, agentName: (id: string | null) => string): string {
  const clip = (s: string) => (s.length > 70 ? `${s.slice(0, 67)}…` : s);
  switch (step.type) {
    case "message":
      return step.text ? clip(step.text) : "Empty message";
    case "ask":
      return `${clip(step.question)} → saves ${fieldLabel(step.field).toLowerCase() || "nothing"}`;
    case "choice":
      return clip(step.question);
    case "condition":
      return `${CONDITION_LABEL[step.check]}${CONDITION_NEEDS_VALUE[step.check] ? ` “${step.value || "…"}”` : ""}?`;
    case "tag":
      return step.tag ? `#${step.tag}` : "No tag set";
    case "stage":
      return STAGE_LABEL[step.stage];
    case "wait": {
      const unit = step.amount === 1 ? step.unit.slice(0, -1) : step.unit;
      return `Wait ${step.amount} ${unit}${step.cancelOnReply ? ", only if they don't reply" : ""}`;
    }
    case "webhook":
      return step.url ? clip(step.url.replace(/^https?:\/\//, "")) : "No URL set";
    case "agent":
      return `${agentName(step.agentId)} continues the chat${step.replyNow ? " and replies now" : ""}`;
    case "human":
      return "Shows up in your inbox under “Needs you”";
    case "gmail":
      return `Email ${step.to === "me" ? "you" : "the contact"}: “${clip(step.subject || "No subject")}”`;
    case "book":
      return clip(step.question);
    case "sheet":
      return step.sheetId ? `Add a row to “${clip(step.title || "Sheet")}”` : "No sheet yet. Create one in the panel.";
    case "event": {
      const unit = step.amount === 1 ? step.unit.slice(0, -1) : step.unit;
      return `“${clip(step.title || "Event")}” in ${step.amount} ${unit}`;
    }
    case "sequence":
      return step.sequenceId ? "Starts an email sequence for them" : "No sequence picked yet";
  }
}

/** Wires a simple list of steps one after another, starting from the trigger. */
export function chain(steps: Step[]): FlowEdge[] {
  const edges: FlowEdge[] = [];
  let from = "trigger";
  let handle = "out";
  for (const s of steps) {
    edges.push({ id: rid(), from, handle, to: s.id });
    if (STEP_META[s.type].ends) break;
    from = s.id;
    // A booking step goes on along its "Booked" path.
    handle = s.type === "book" ? "booked" : "out";
  }
  return edges;
}

/** Node ids that can be reached from the trigger. Others never run. */
export function reachable(edges: FlowEdge[]): Set<string> {
  const seen = new Set<string>(["trigger"]);
  const queue = ["trigger"];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges) {
      if (e.from === id && !seen.has(e.to)) {
        seen.add(e.to);
        queue.push(e.to);
      }
    }
  }
  return seen;
}

export const COL = 340;
export const ROW = 190;

/** Left-to-right layout: each column is one step further from the trigger. Used by "Tidy up" and AI-built flows. */
export function autoLayout(a: Pick<Automation, "steps" | "edges">): Automation["layout"] {
  const depth = new Map<string, number>([["trigger", 0]]);
  const queue = ["trigger"];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of a.edges) {
      if (e.from === id && !depth.has(e.to)) {
        depth.set(e.to, depth.get(id)! + 1);
        queue.push(e.to);
      }
    }
  }
  const maxDepth = Math.max(0, ...depth.values());
  for (const s of a.steps) if (!depth.has(s.id)) depth.set(s.id, maxDepth + 1); // unconnected nodes go at the end
  const columns = new Map<number, string[]>();
  for (const id of ["trigger", ...a.steps.map((s) => s.id)]) {
    const d = depth.get(id)!;
    columns.set(d, [...(columns.get(d) ?? []), id]);
  }
  const layout: Automation["layout"] = {};
  for (const [d, ids] of columns) {
    ids.forEach((id, i) => {
      layout[id] = { x: d * COL, y: (i - (ids.length - 1) / 2) * ROW };
    });
  }
  return layout;
}

/** A complete automation graph from a plain list of steps. */
export function graphFromSteps(steps: Step[]): Pick<Automation, "steps" | "edges" | "layout"> {
  const edges = chain(steps);
  return { steps, edges, layout: autoLayout({ steps, edges }) };
}

// ---------- Checking an automation before it goes live ----------

export interface Problem {
  /** The node it's about, or "trigger". */
  node: string;
  text: string;
  /** "fix": this part won't work. "note": it works, but there's something to know. */
  level: "fix" | "note";
}

/** Meta cuts button labels at 20 characters. */
const BUTTON_MAX = 20;
const HOURS = { minutes: 1 / 60, hours: 1, days: 24 } as const;
const isUrl = (s: string) => /^https?:\/\/[^\s/]+/.test(s.trim());

/** What would go wrong with this automation in real chats. The editor shows these on the nodes and above the canvas. */
export function problemsOf(a: Pick<Automation, "trigger" | "channels" | "steps" | "edges">, agents?: { id: string; name: string; enabled: boolean }[]): Problem[] {
  const out: Problem[] = [];
  const live = reachable(a.edges);
  const byId = new Map(a.steps.map((s) => [s.id, s]));
  const meta = (a.channels?.length ? a.channels : TRIGGER_CHANNELS[a.trigger]).filter((c) => c === "instagram" || c === "messenger" || c === "whatsapp");
  if (live.size === 1) out.push({ node: "trigger", level: "fix", text: "Nothing happens yet. Connect the trigger to a step." });

  for (const s of a.steps) {
    if (!live.has(s.id)) continue; // the canvas already says it never runs
    const fix = (text: string) => out.push({ node: s.id, level: "fix", text });
    const note = (text: string) => out.push({ node: s.id, level: "note", text });
    switch (s.type) {
      case "message":
        if (!s.text.trim() && !s.link.trim()) fix("This message is empty, so nothing is sent.");
        if (/___|example\.com/i.test(s.text + s.link)) fix("This still has sample text in it. Replace it with your own.");
        else if (s.link.trim() && !isUrl(s.link)) note("The link should start with https:// so people can tap it.");
        break;
      case "ask":
        if (!s.question.trim()) fix("Write the question to ask.");
        break;
      case "choice": {
        const labels = s.options.map((o) => o.label.trim().toLowerCase());
        if (!s.question.trim()) fix("Write the question to ask.");
        if (labels.some((l) => !l)) fix("A button has no text.");
        else if (new Set(labels).size < labels.length) fix("Two buttons have the same text, so only the first one works.");
        if (meta.length && s.options.some((o) => [...o.label.trim()].length > BUTTON_MAX)) note(`Buttons longer than ${BUTTON_MAX} characters are cut off on Instagram, Messenger and WhatsApp.`);
        break;
      }
      case "condition":
        if (CONDITION_NEEDS_VALUE[s.check] && !s.value.trim()) fix("Say what to compare with. Right now it always goes down “No”.");
        break;
      case "tag":
        if (!s.tag.trim()) fix("Write the tag to add.");
        break;
      case "webhook":
        if (!isUrl(s.url)) fix("Paste the web address to send the contact to.");
        break;
      case "sheet":
        if (!s.sheetId) fix("Create the Google Sheet first.");
        break;
      case "sequence":
        if (!s.sequenceId) fix("Pick which email sequence to start.");
        break;
      case "agent": {
        const agent = agents?.find((x) => x.id === s.agentId);
        if (agents && s.agentId && !agent) fix("This agent was deleted. Pick another one.");
        else if (agent && !agent.enabled) fix(`${agent.name} is turned off, so the chat would go to you.`);
        break;
      }
    }
  }

  // Walk every path once more to see what the customer actually gets.
  const flagged = new Set<string>();
  const flag = (p: Problem) => {
    if (!flagged.has(p.node + p.text)) out.push(p);
    flagged.add(p.node + p.text);
  };
  /** `hours`: time since they last wrote. `comment`: they only commented so far. `waited`: a Wait since then. */
  type State = { hours: number; comment: boolean; waited: boolean };
  const seen = new Map<string, number>();
  const visit = (id: string, st: State, since: Set<string>) => {
    const s = byId.get(id);
    if (!s) return;
    if (since.has(id)) return flag({ node: id, level: "fix", text: "The path comes back here without waiting for an answer, so it stops. Remove the connection that goes back." });
    const key = `${id}:${st.comment}:${st.waited}`;
    if ((seen.get(key) ?? -1) >= st.hours) return;
    seen.set(key, st.hours);
    const sends = s.type === "message" || ASKS.includes(s.type) || (s.type === "agent" && s.replyNow);
    if (sends && meta.length) {
      if (st.comment && st.waited) {
        flag({ node: id, level: "fix", text: "After a comment, Instagram and Messenger allow one private message until the person answers. This one comes after a wait, so it won't be delivered unless they wrote back." });
      } else if (st.hours >= 24) {
        const only = meta.length === (a.channels?.length || TRIGGER_CHANNELS[a.trigger].length);
        flag({ node: id, level: only ? "fix" : "note", text: "Instagram, Messenger and WhatsApp only deliver messages within 24 hours of the person's last one. Keep the waits before this step under 24 hours in total." });
      }
    }
    const answered = ASKS.includes(s.type);
    const next: State = answered
      ? { hours: 0, comment: false, waited: false }
      : s.type === "wait"
        ? { hours: st.hours + Math.max(1, s.amount) * HOURS[s.unit], comment: st.comment, waited: true }
        : st;
    const path = answered ? new Set<string>() : new Set(since).add(id);
    for (const e of a.edges) if (e.from === id) visit(e.to, next, path);
  };
  for (const e of a.edges) if (e.from === "trigger") visit(e.to, { hours: 0, comment: a.trigger === "comment", waited: false }, new Set());
  return out;
}

/** The automation that always answers first, so `a` never gets a chance. Mirrors findRule() in lib/engine.ts. */
export function shadowedBy(a: Automation, all: Automation[]): Automation | undefined {
  const channels = (x: Automation) => (x.channels?.length ? x.channels : TRIGGER_CHANNELS[x.trigger]);
  const words = (x: Automation) => x.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (!a.enabled) return undefined;
  const mine = words(a);
  return all.slice(0, Math.max(0, all.findIndex((x) => x.id === a.id))).find((b) => {
    if (!b.enabled || b.trigger !== a.trigger || !channels(a).every((c) => channels(b).includes(c))) return false;
    const theirs = words(b);
    return mine.length ? mine.every((k) => theirs.includes(k)) : theirs.length === 0;
  });
}
