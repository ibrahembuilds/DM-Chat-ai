import { agentIsLive, runAgent } from "./ai/run-agent";
import type { BookingMode } from "./booking/chat";
import { sendDueEmails } from "./booking/email";
import { enroll } from "./email/sequences";
import { continueBooking, offerBooking, runGoogleAction, type StepCtx } from "./google-steps";
import { addTag, answerFor, emailIn, emptyContact, findOrCreateContact, saveField } from "./contacts";
import { CONDITION_LABEL, describeStep, fieldLabel, WAIT_MS } from "./flows";
import { now, transact, uid } from "./store";
import { fillTemplate } from "./template";
import type { Attachment, Automation, Channel, Contact, Conversation, Db, Message, Step, Trigger } from "./types";
import { CHANNEL_LABEL, isMeta, STAGE_LABEL } from "./types";

// The heart of the app: what happens when a customer sends something.
//
//   1. Find (or create) the contact and the conversation.
//   2. If a human owns the chat ("needs_you"), stop. You'll answer.
//   3. If an automation is waiting for an answer (Ask or Choice node), use it and carry on down the right path.
//   4. Otherwise, the first automation whose trigger matches walks its graph from the trigger node.
//   5. Otherwise, the chat's agent replies. If it hands off, the chat moves to "Needs you".
//      Comments and story mentions are the exception: with no automation for them, nobody gets a message.
//
// processIncoming() only changes the `db` object it is given. handleIncoming() loads and saves it,
// and the test panel runs processIncoming() on a throwaway copy, so tests never touch real data.

export interface Incoming {
  channel: Channel;
  trigger: Trigger;
  customer: string;
  text: string;
  visitorId?: string;
  /** Real Instagram, Messenger and WhatsApp messages (lib/channels/inbound.ts). Finds the chat by Meta's id, not by name. */
  external?: { userId: string; messageId: string; at: string; phone?: string; commentId?: string; name?: string; handle?: string };
  attachments?: Attachment[];
  /** You already answered this one in the Instagram or Messenger app: keep it in the chat, send nothing. */
  answered?: boolean;
  /** Email chats: thread details and the sender's name. */
  email?: { threadId: string; messageId: string; subject: string; references: string; name: string };
}

export type TraceKind = "match" | "message" | "ask" | "branch" | "wait" | "webhook" | "google" | "saved" | "tag" | "stage" | "agent" | "reply" | "human" | "info" | "error";
export interface TraceLine {
  kind: TraceKind;
  text: string;
  /** The automation step this line is about ("trigger" for the match), so the canvas can light it up. */
  node?: string;
}
export interface RunResult {
  convo: Conversation;
  contact: Contact;
  trace: TraceLine[];
}

const CONTEXT: Record<Trigger, string | undefined> = {
  comment: "Commented on your post",
  story_reply: "Replied to your story",
  mention: "Mentioned you in their story",
  dm: undefined,
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Is `word` in `text` as a whole word, in any alphabet? ("link" is in "Link please!", but not in "blinking".) */
export function hasWord(text: string, word: string) {
  const w = word.trim().normalize("NFC");
  return Boolean(w) && new RegExp(`(?<![\\p{L}\\p{N}\\p{M}_])${escapeRe(w)}(?![\\p{L}\\p{N}\\p{M}_])`, "iu").test(text.normalize("NFC"));
}

export function matches(a: Automation, trigger: Trigger, text: string, channel?: Channel) {
  if (!a.enabled || a.trigger !== trigger) return false;
  if (channel && a.channels?.length && !a.channels.includes(channel)) return false;
  const words = a.keywords.filter((k) => k.trim());
  return words.length === 0 || words.some((k) => hasWord(text, k));
}

export function msg(author: Message["author"], text: string, extra: Partial<Message> = {}): Message {
  return { id: uid(), author, text, at: now(), ...extra };
}

/**
 * Load, process and save. Used by real channels, the website widget and the test console (`test: true`).
 * Agents book on the real calendar here, and booking emails go out right away.
 */
export function handleIncoming(input: Incoming, opts: { test?: boolean } = {}): Promise<RunResult> {
  return transact(async (db) => {
    const result = await processIncoming(db, input, { booking: { calendar: "live", test: opts.test } });
    await sendDueEmails(db, now()).catch((err) => console.error("[booking emails]", err));
    return result;
  }, chatLane(input));
}

/**
 * The automation that answers this message. Ones that listen for a word it contains go first; ones that run on any
 * message only get what's left, whatever order they're in.
 */
export function findRule(db: Db, input: Pick<Incoming, "trigger" | "text" | "channel">) {
  const fitting = db.automations.filter((a) => matches(a, input.trigger, input.text, input.channel));
  return fitting.find((a) => a.keywords.some((k) => k.trim())) ?? fitting[0];
}

/** Messages in one chat are handled one after another; different chats side by side (see transact). */
export const chatLane = (c: { channel: Channel; customer: string; visitorId?: string; external?: { userId: string } }) =>
  `chat:${c.channel}:${c.external?.userId ?? c.visitorId ?? c.customer}`;

/** The chat this message belongs to. Test messages never land in a real customer's Instagram, Messenger or WhatsApp chat. */
function findConvo(db: Db, input: Incoming) {
  const { external: ext, channel } = input;
  if (ext) return db.conversations.find((c) => c.channel === channel && c.external && (c.external.userId === ext.userId || (ext.phone && c.external.phone === ext.phone)));
  if (input.visitorId) return db.conversations.find((c) => c.visitorId === input.visitorId);
  return db.conversations.find((c) => c.channel === channel && c.customer === input.customer && !c.external);
}

/** The person behind a real Meta message: by Meta's id, then by handle or phone if we knew them before connecting. */
function findOrCreateExternal(db: Db, input: Incoming): Contact {
  const { external: ext, channel, customer } = input;
  if (!ext || !isMeta(channel)) return findOrCreateContact(db, channel, customer);
  const digits = (s = "") => s.replace(/\D/g, "");
  const free = (c: Contact) => !c.externalIds?.[channel];
  const contact =
    db.contacts.find((c) => c.externalIds?.[channel] === ext.userId) ??
    (ext.handle ? db.contacts.find((c) => free(c) && c.handles[channel]?.toLowerCase() === ext.handle!.toLowerCase()) : undefined) ??
    (ext.phone ? db.contacts.find((c) => digits(c.phone) === digits(ext.phone)) : undefined) ??
    (() => {
      const created = emptyContact({ name: ext.name || customer });
      db.contacts.push(created);
      return created;
    })();
  contact.externalIds = { ...contact.externalIds, [channel]: ext.userId };
  contact.handles[channel] = ext.handle ?? contact.handles[channel] ?? customer;
  if (ext.phone && !contact.phone) contact.phone = ext.phone;
  return contact;
}

/**
 * `fastForward` (used by the test panel) skips Wait nodes instead of pausing.
 * `booking` defaults to a dry calendar, so a test can never book a real call.
 */
export async function processIncoming(db: Db, input: Incoming, opts: { fastForward?: boolean; booking?: BookingMode } = {}): Promise<RunResult> {
  const trace: TraceLine[] = [];
  const log = (kind: TraceKind, text: string) => void trace.push({ kind, text, ...(ctx.at ? { node: ctx.at } : {}) });

  const ext = input.external;
  let convo = findConvo(db, input);
  const known = ext && convo ? db.contacts.find((c) => c.id === convo!.contactId) : undefined;
  const contact = known ?? findOrCreateExternal(db, input);
  if (!convo) {
    convo = {
      id: uid(),
      channel: input.channel,
      customer: input.customer,
      ...(input.visitorId ? { visitorId: input.visitorId } : {}),
      status: "agent",
      agentId: db.settings.channelAgents[input.channel] ?? null,
      contactId: contact.id,
      flow: null,
      stage: "new",
      notes: "",
      unread: 0,
      createdAt: now(),
      updatedAt: now(),
      messages: [],
    };
    db.conversations.push(convo);
  }
  convo.contactId ??= contact.id;
  if (input.email) {
    // Email chats: remember the thread so replies land in it, and fill in the sender's details.
    convo.email = { threadId: input.email.threadId, subject: input.email.subject, lastMessageId: input.email.messageId, references: input.email.references };
    if (!contact.email) contact.email = input.customer;
    if (input.email.name && (!contact.name || contact.name === input.customer)) contact.name = input.email.name;
  }
  if (ext) {
    // Who to answer, and until when Meta lets us: a direct message opens 24 hours, a comment allows one private reply.
    const isDm = !ext.commentId;
    convo.external = {
      ...convo.external,
      userId: ext.userId,
      ...(ext.phone ? { phone: ext.phone } : {}),
      ...(isDm ? { lastDmAt: ext.at, commentId: undefined, commentAt: undefined } : { commentId: ext.commentId, commentAt: ext.at }),
    };
  }
  convo.messages.push(
    msg("customer", input.text, {
      ...(CONTEXT[input.trigger] ? { context: CONTEXT[input.trigger] } : {}),
      ...(ext ? { externalId: ext.messageId } : {}),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    }),
  );
  convo.updatedAt = now();
  if (convo.status === "done") convo.status = "agent";

  const chat = convo;
  const done = (): RunResult => {
    chat.updatedAt = now();
    return { convo: chat, contact, trace };
  };
  const ctx: Ctx = { db, convo, contact, log, fastForward: opts.fastForward ?? false, booking: opts.booking ?? { calendar: "dry" } };

  // A follow-up (Wait with "only if they don't reply") is cancelled as soon as the customer writes back.
  if (convo.flow?.resumeAt) {
    const rule = db.automations.find((a) => a.id === convo.flow!.automationId);
    const wait = rule?.steps.find((st) => st.id === convo.flow!.nodeId);
    if (!wait || (wait.type === "wait" && wait.cancelOnReply)) {
      convo.flow = null;
      log("wait", "They replied, so the scheduled follow-up was cancelled");
    }
  }

  if (input.answered) {
    log("info", "You already answered this one, so nothing automatic happened.");
    return done();
  }
  if (convo.status === "needs_you") {
    convo.unread += 1;
    log("info", "A person is handling this chat, so nothing automatic happened.");
    return done();
  }

  const rule = findRule(db, input);
  // A new comment or story reaction with its own automation starts that one; anything else answers the open question.
  const isAnswer = convo.flow && !convo.flow.resumeAt && (input.trigger === "dm" || (input.trigger === "story_reply" && !rule));
  if (isAnswer) {
    await continueFlow(ctx, input.text);
  } else {
    if (rule) {
      rule.fired += 1;
      ctx.at = "trigger";
      log("match", `Automation “${rule.name}” matched`);
      convo.flow = null;
      await walk(ctx, rule, next(rule, "trigger", "out"));
    } else if (input.trigger === "comment" || input.trigger === "mention") {
      log("info", `No automation for this ${input.trigger === "comment" ? "comment" : "story mention"}, so nothing was sent. Agents only answer direct messages.`);
    } else {
      log("info", "No automation matched");
      await agentReply(ctx);
    }
  }
  return done();
}

interface Ctx {
  db: Db;
  convo: Conversation;
  contact: Contact;
  log: (kind: TraceKind, text: string) => void;
  fastForward: boolean;
  booking: BookingMode;
  /** The step that's running now. */
  at?: string;
}

const agentName = (db: Db, id: string | null) => db.agents.find((a) => a.id === id)?.name ?? "No agent";

/** The node an output path leads to, if it's connected. */
const next = (rule: Automation, from: string, handle: string) => rule.edges.find((e) => e.from === from && e.handle === handle)?.to;

function check(ctx: Ctx, step: Extract<Step, { type: "condition" }>): boolean {
  const { convo, contact } = ctx;
  const v = step.value.trim().toLowerCase();
  const lastText = [...convo.messages].reverse().find((m) => m.author === "customer")?.text.toLowerCase() ?? "";
  switch (step.check) {
    case "has_email":
      return Boolean(contact.email);
    case "has_phone":
      return Boolean(contact.phone);
    case "has_tag":
      return contact.tags.includes(v);
    case "message_contains":
      return Boolean(v) && lastText.includes(v);
    case "channel_is":
      return convo.channel === v || CHANNEL_LABEL[convo.channel].toLowerCase() === v;
    case "stage_is":
      return convo.stage === v || STAGE_LABEL[convo.stage].toLowerCase() === v;
  }
}

/** Runs nodes one after another from `start`, following the path each node chooses. */
async function walk(ctx: Ctx, rule: Automation, start: string | undefined, passed: string[] = []) {
  const { db, convo, contact, log } = ctx;
  const fill = (text: string) => fillTemplate(text, contact, convo.channel, { business: db.settings.businessName }).trim();
  const visited = new Set(passed);
  let id = start;
  while (id) {
    const step = rule.steps.find((s) => s.id === id);
    if (!step) break;
    ctx.at = step.id;
    // Two nodes that point at each other would send the same messages over and over. Stop instead.
    if (visited.has(step.id)) {
      log("error", "This path loops back to a step that already ran, so it stopped here. Remove the connection that goes back.");
      break;
    }
    visited.add(step.id);
    switch (step.type) {
      case "message": {
        const text = [fill(step.text), fill(step.link)].filter(Boolean).join("\n");
        if (text) {
          convo.messages.push(msg("automation", text));
          log("message", `Sent: ${text.replace(/\n/g, " ")}`);
        }
        id = next(rule, step.id, "out");
        break;
      }
      case "ask":
        convo.messages.push(msg("automation", fill(step.question)));
        convo.flow = { automationId: rule.id, nodeId: step.id, waitingFor: step.field };
        log("ask", `Asked for ${fieldLabel(step.field).toLowerCase()}. Waiting for the answer…`);
        return;
      case "choice": {
        const options = step.options.map((o) => o.label).filter(Boolean);
        const question = fill(step.question);
        convo.messages.push(msg("automation", question, { options }));
        convo.flow = { automationId: rule.id, nodeId: step.id, waitingFor: step.field };
        log("ask", `Asked “${question}” with buttons: ${options.join(" · ")}`);
        return;
      }
      case "condition": {
        const yes = check(ctx, step);
        log("branch", `If “${CONDITION_LABEL[step.check]}${step.value ? " " + step.value : ""}” → ${yes ? "Yes" : "No"}`);
        id = next(rule, step.id, yes ? "yes" : "no");
        break;
      }
      case "tag":
        if (step.tag.trim()) {
          addTag(contact, step.tag);
          log("tag", `Tagged contact “${step.tag.trim().toLowerCase()}”`);
        }
        id = next(rule, step.id, "out");
        break;
      case "stage":
        convo.stage = step.stage;
        log("stage", `Lead moved to ${STAGE_LABEL[step.stage]}`);
        id = next(rule, step.id, "out");
        break;
      case "wait": {
        const label = describeStep(step, () => "");
        if (ctx.fastForward) {
          log("wait", `${label} (skipped in test)`);
          id = next(rule, step.id, "out");
          break;
        }
        const resumeAt = new Date(Date.now() + Math.max(1, step.amount) * WAIT_MS[step.unit]).toISOString();
        convo.flow = { automationId: rule.id, nodeId: step.id, waitingFor: "", resumeAt, passed: [...visited] };
        log("wait", `${label}. Continues at ${new Date(resumeAt).toLocaleString()}`);
        return;
      }
      case "gmail":
      case "sheet":
      case "event":
        await runGoogleAction(google(ctx), step);
        id = next(rule, step.id, "out");
        break;
      case "sequence": {
        const seq = db.sequences.find((s) => s.id === step.sequenceId);
        if (!seq) log("info", "No sequence picked, so nobody was added");
        else if (ctx.booking.calendar === "dry" || ctx.booking.test) log("google", `Test: would add them to “${seq.name}”`);
        else if (enroll(db, seq, contact.id)) log("tag", `Added to the “${seq.name}” sequence`);
        else log("info", `Not added to “${seq.name}” (no email yet, unsubscribed, or already in it)`);
        id = next(rule, step.id, "out");
        break;
      }
      case "book":
        if ((await offerBooking(google(ctx), rule, step)) === "paused") return;
        id = next(rule, step.id, "other");
        break;
      case "webhook":
        await sendToApp(ctx, rule, step);
        id = next(rule, step.id, "out");
        break;
      case "agent":
        convo.flow = null;
        convo.agentId = step.agentId ?? db.settings.channelAgents[convo.channel] ?? null;
        convo.status = "agent";
        log("agent", `${agentName(db, convo.agentId)} took over the chat`);
        if (step.replyNow) await agentReply(ctx);
        return;
      case "human":
        convo.flow = null;
        convo.status = "needs_you";
        convo.unread += 1;
        convo.messages.push(msg("system", `Automation “${rule.name}” sent this chat to you.`));
        log("human", "Sent the chat to you (Needs you)");
        return;
    }
  }
  convo.flow = null;
  ctx.at = undefined;
  log("info", "Automation finished. The chat's agent answers the next message.");
}

/** Matches an answer to a Choice option: by number ("2"), exact label, or label inside the text. */
function pickOption(step: Extract<Step, { type: "choice" }>, answer: string) {
  const a = answer.trim().toLowerCase();
  const n = Number.parseInt(a, 10);
  if (String(n) === a && step.options[n - 1]) return step.options[n - 1];
  return step.options.find((o) => o.label.toLowerCase() === a) ?? step.options.find((o) => o.label && a.includes(o.label.toLowerCase()));
}

async function continueFlow(ctx: Ctx, answer: string) {
  const { db, convo, contact, log } = ctx;
  const flow = convo.flow!;
  const rule = db.automations.find((a) => a.id === flow.automationId);
  const node = rule?.steps.find((s) => s.id === flow.nodeId);
  if (!rule || !node) {
    convo.flow = null;
    log("info", "The automation changed, so the agent replies instead.");
    return agentReply(ctx);
  }
  convo.flow = null;
  ctx.at = node.id;
  const value = answer.trim();

  if (node.type === "choice") {
    const picked = pickOption(node, value);
    if (picked) {
      log("branch", `Picked “${picked.label}”`);
      if (node.field) {
        saveField(contact, node.field, picked.label);
        log("saved", `Saved ${fieldLabel(node.field).toLowerCase()}: ${picked.label}`);
      }
      return walk(ctx, rule, next(rule, node.id, picked.id));
    }
    const other = next(rule, node.id, "other");
    if (other) {
      log("branch", `“${value}” isn't one of the options → Anything else`);
      return walk(ctx, rule, other);
    }
    convo.messages.push(msg("automation", "Please pick one of the options:", { options: node.options.map((o) => o.label) }));
    convo.flow = flow;
    log("ask", `“${value}” isn't one of the options, so it asked again`);
    return;
  }

  if (node.type === "book") {
    const r = await continueBooking(google(ctx), rule, node, value, flow);
    if (r === "paused") return;
    log("branch", r === "booked" ? "Booked → Booked path" : `“${value}” isn't one of the times → Anything else`);
    const to = next(rule, node.id, r);
    if (to) return walk(ctx, rule, to);
    return r === "other" ? agentReply(ctx) : undefined;
  }

  if (node.type === "ask") {
    const found = answerFor(flow.waitingFor, value);
    if (!found) {
      const what = fieldLabel(flow.waitingFor).toLowerCase();
      convo.messages.push(msg("automation", `Hmm, that doesn't look like a valid ${what}. Could you check it and send it again?`));
      convo.flow = flow;
      log("ask", `“${value}” isn't a valid ${what}, so it asked again`);
      return;
    }
    saveField(contact, flow.waitingFor, found);
    log("saved", `Saved ${fieldLabel(flow.waitingFor).toLowerCase()}: ${found}`);
    return walk(ctx, rule, next(rule, node.id, "out"));
  }
  return walk(ctx, rule, next(rule, node.id, "out"));
}

/** A person takes the chat: agents stop, and an automation waiting for an answer is dropped. */
export function takeOver(convo: Conversation, note: string) {
  if (convo.status === "needs_you") return;
  convo.status = "needs_you";
  convo.flow = null;
  convo.messages.push(msg("system", note));
}

/** What the Google steps need from the engine. */
const google = (ctx: Ctx): StepCtx => ({ ...ctx, say: (author, text, extra) => void ctx.convo.messages.push(msg(author, text, extra)) });

/** "Send to app": posts the contact and chat as JSON. Works with Zapier, Make, n8n, Google Apps Script, CRMs… */
async function sendToApp(ctx: Ctx, rule: Automation, step: Extract<Step, { type: "webhook" }>) {
  const { convo, contact, log } = ctx;
  if (!/^https?:\/\//.test(step.url)) {
    log("error", "Send to app skipped: add an http(s) URL");
    return;
  }
  const payload = {
    event: "dm_ai_chat.automation",
    test: ctx.fastForward,
    automation: { id: rule.id, name: rule.name },
    contact: { id: contact.id, name: contact.name, email: contact.email, phone: contact.phone, tags: contact.tags, fields: contact.fields, handles: contact.handles },
    conversation: { id: convo.id, channel: convo.channel, customer: convo.customer, stage: convo.stage, status: convo.status },
    lastMessage: [...convo.messages].reverse().find((m) => m.author === "customer")?.text ?? "",
    sentAt: now(),
  };
  try {
    const res = await fetch(step.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "DM-AI-CHAT" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    log(res.ok ? "webhook" : "error", `Sent to ${new URL(step.url).host}: ${res.status} ${res.ok ? "OK" : res.statusText}`);
  } catch (err) {
    log("error", `Couldn't reach ${step.url}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Chats whose Wait time is up. Cheap, so the scheduler can ask every few seconds. */
export const dueFlows = (db: Db, at = Date.now()) => db.conversations.filter((c) => c.flow?.resumeAt && Date.parse(c.flow.resumeAt) <= at);

/** Continues one chat's automation after its Wait. Returns false if there was nothing to do any more. */
export async function resumeFlow(db: Db, convo: Conversation, at = Date.now()): Promise<boolean> {
  const flow = convo.flow;
  if (!flow?.resumeAt || Date.parse(flow.resumeAt) > at) return false;
  convo.flow = null;
  const rule = db.automations.find((a) => a.id === flow.automationId);
  const contact = db.contacts.find((c) => c.id === convo.contactId);
  if (!rule || !rule.enabled || !contact || convo.status === "needs_you") return false;
  await walk({ db, convo, contact, log: () => {}, fastForward: false, booking: { calendar: "live" } }, rule, next(rule, flow.nodeId, "out"), flow.passed);
  convo.updatedAt = now();
  return true;
}

async function agentReply(ctx: Ctx) {
  const { db, convo, contact, log } = ctx;
  const agent = db.agents.find((a) => a.id === convo.agentId && a.enabled);
  if (!agent || !db.settings.autopilot) {
    convo.status = "needs_you";
    convo.unread += 1;
    log("human", agent ? "Autopilot is off, so the chat went to you." : "No agent on this chat, so it went to you.");
    return;
  }
  // Demo replies are for trying the app out. A real customer on Instagram, Messenger or WhatsApp gets you instead.
  if (convo.external && !agentIsLive(db, agent)) {
    convo.status = "needs_you";
    convo.unread += 1;
    const why = `${agent.name} has no AI connected, so this chat went to you. Connect one in Settings → Your AI.`;
    convo.messages.push(msg("system", why));
    log("human", why);
    return;
  }
  // Don't count on the model to save an email they typed: booking and follow-ups need it.
  const typed = contact.email ? null : emailIn([...convo.messages].reverse().find((m) => m.author === "customer")?.text ?? "");
  if (typed) {
    saveField(contact, "email", typed);
    log("saved", `Saved email: ${typed}`);
  }
  const r = await runAgent(db, agent, convo, "reply", contact, ctx.booking);
  // You answered while the agent was still thinking: your reply counts, so its reply is dropped.
  if ((convo.status as Conversation["status"]) === "needs_you" && !r.booking) {
    log("human", `You took over while ${agent.name} was writing, so its reply wasn't sent.`);
    return;
  }
  if (r.text) {
    const b = r.booking;
    convo.messages.push(
      msg("agent", r.text, {
        agentId: agent.id,
        ...(r.sources?.length ? { sources: r.sources } : {}),
        ...(r.options?.length ? { options: r.options } : {}),
        ...(b ? { booking: { id: b.id, start: b.start, end: b.end, status: b.status, ...(b.meetUrl ? { meetUrl: b.meetUrl } : {}) } } : {}),
      }),
    );
    log("reply", `${agent.name}: ${r.text}`);
    if (b) log("stage", `${agent.name} booked a call for ${b.start}${ctx.booking.calendar === "dry" ? " (test run: nothing was booked)" : ""}`);
  }
  if (r.stage) {
    convo.stage = r.stage;
    log("stage", `${agent.name} moved the lead to ${STAGE_LABEL[r.stage]}`);
  }
  if (r.note) convo.notes = r.note;
  for (const [field, said] of Object.entries(r.contact ?? {})) {
    // Models sometimes fill in "unknown" or half an address.
    const value = said && answerFor(field, said);
    if (!value || contact[field as "email" | "phone" | "name"] === value) continue;
    saveField(contact, field, value);
    log("saved", `${agent.name} saved ${field}: ${value}`);
  }
  if (r.handoff) {
    convo.status = "needs_you";
    convo.unread += 1;
    const why = r.error ? `${agent.name} couldn't reply (${r.error.slice(0, 140)})` : `${agent.name} handed this chat to you: ${r.handoffReason ?? "needs a human"}`;
    convo.messages.push(msg("system", why));
    log(r.error ? "error" : "human", why);
  }
}
