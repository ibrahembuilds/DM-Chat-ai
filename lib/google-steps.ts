import { BookingError, createBooking } from "./booking/book";
import { calendarFor, googleReady } from "./booking/calendar";
import { label, offerTimes, resolveTime, type BookingMode } from "./booking/chat";
import { emailIn } from "./contacts";
import { textToHtml } from "./booking/email";
import { GoogleError, appendRow, canUseSheets, insertOwnerEvent } from "./booking/google";
import { renderTemplate } from "./email/render";
import { emailReady, sendEmail } from "./email/send";
import type { TraceKind } from "./engine";
import { WAIT_MS } from "./flows";
import { fillTemplate } from "./template";
import type { Automation, Contact, Conversation, Db, FlowState, Message, Step } from "./types";
import { CHANNEL_LABEL, STAGE_LABEL } from "./types";

// The Google steps on the automation canvas: Send Gmail email, Add row to Google Sheet, Add Calendar event,
// and Offer booking times. Test runs (calendar "dry") only say what they would do; nothing reaches Google.

export type StepCtx = {
  db: Db;
  convo: Conversation;
  contact: Contact;
  booking: BookingMode;
  log: (kind: TraceKind, text: string) => void;
  say: (author: Message["author"], text: string, extra?: Partial<Message>) => void;
};

type Action = Extract<Step, { type: "gmail" | "sheet" | "event" }>;

/** The columns of every sheet the app creates. `sheetRow()` fills them in the same order. */
export const SHEET_HEADERS = ["Date", "Name", "Email", "Phone", "Channel", "Handle", "Tags", "Stage", "Other answers"];

export function sheetRow(contact: Contact, convo: Conversation, at = new Date()) {
  return [
    at.toISOString().slice(0, 16).replace("T", " "),
    contact.name,
    contact.email,
    contact.phone,
    CHANNEL_LABEL[convo.channel],
    convo.customer,
    contact.tags.join(", "),
    STAGE_LABEL[convo.stage],
    Object.entries(contact.fields)
      .map(([k, v]) => `${k}: ${v}`)
      .join("; "),
  ];
}

const NOT_CONNECTED = {
  gmail: "Email not sent: connect Google in Settings.",
  email: "Email not sent: finish setting up email in Settings → Email.",
  sheet: "Row not added: connect Google in Settings.",
  event: "Calendar event not added: connect Google in Settings.",
};

/** Runs a Google call; a failure is logged and the automation carries on. */
async function attempt(ctx: StepCtx, what: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    if (err instanceof GoogleError && err.revoked) ctx.db.google.error = err.message;
    ctx.log("error", `${what}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function runGoogleAction(ctx: StepCtx, step: Action) {
  const { db, convo, contact, log } = ctx;
  // Test runs and the Channels test console only say what they would do.
  const dry = ctx.booking.calendar === "dry" || Boolean(ctx.booking.test);
  const fill = (t: string) => fillTemplate(t, contact, convo.channel);
  const connected = googleReady(db);
  const site = (db.settings.booking.siteUrl || process.env.DMAICHAT_URL || "").replace(/\/+$/, "");

  if (step.type === "gmail") {
    const to = step.to === "me" ? (db.google.email ?? "you") : contact.email;
    if (!to) return log("info", "No email for this contact yet, so the email was skipped");
    // A saved template, or the subject and text written in the step.
    const tpl = step.templateId ? db.templates.find((t) => t.id === step.templateId) : undefined;
    const rendered = tpl ? renderTemplate(tpl, { contact, business: db.settings.businessName }) : null;
    const subject = rendered?.subject || fill(step.subject) || "(no subject)";
    if (dry) return log("google", `Test: would email ${to} “${subject}”`);
    if (!emailReady(db)) return notConnected(ctx, db.email.provider === "gmail" ? "gmail" : "email");
    const text = rendered?.text ?? fill(step.body);
    return attempt(ctx, "Couldn't send the email", async () => {
      await sendEmail(db, { to, subject, text, html: rendered?.html ?? textToHtml(text) });
      log("google", `Emailed ${to} “${subject}”`);
    });
  }

  if (step.type === "sheet") {
    if (!step.sheetId) return log("info", "No sheet yet, so no row was added. Create one in the step");
    if (dry) return log("google", `Test: would add a row to “${step.title || "your sheet"}”`);
    if (!connected) return notConnected(ctx, "sheet");
    if (!canUseSheets(db.google)) return log("error", "Reconnect Google in Settings to allow Google Sheets");
    return attempt(ctx, "Couldn't add the row", async () => {
      await appendRow(db.google, step.sheetId, sheetRow(contact, convo));
      log("google", `Added a row to “${step.title || "your sheet"}”`);
    });
  }

  const title = fill(step.title) || "Follow up";
  if (dry) return log("google", `Test: would add “${title}” to your calendar`);
  if (!connected) return notConnected(ctx, "event");
  const start = Date.now() + Math.max(0, step.amount) * WAIT_MS[step.unit];
  return attempt(ctx, "Couldn't add the calendar event", async () => {
    await insertOwnerEvent(db.google, {
      summary: title,
      description: [`From a chat with ${contact.name || convo.customer} on ${CHANNEL_LABEL[convo.channel]}.`, site && `Open the chat: ${site}/?chat=${convo.id}`].filter(Boolean).join("\n"),
      start: new Date(start).toISOString(),
      end: new Date(start + Math.max(5, step.lengthMin) * 60_000).toISOString(),
    });
    log("google", `Added “${title}” to your calendar`);
  });
}

function notConnected(ctx: StepCtx, kind: keyof typeof NOT_CONNECTED) {
  ctx.say("system", NOT_CONNECTED[kind]);
  ctx.log("info", NOT_CONNECTED[kind]);
}

/** Offer booking times: posts free times as buttons and waits. "none" when nothing is free. */
export async function offerBooking(ctx: StepCtx, rule: Automation, step: Extract<Step, { type: "book" }>): Promise<"paused" | "none"> {
  const { db, convo, log } = ctx;
  let times: string[] = [];
  try {
    times = await offerTimes(db, calendarFor(db, ctx.booking.calendar));
  } catch (err) {
    log("error", `Couldn't read your calendar: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (times.length === 0) {
    log("info", "No free times to offer, so it took the Anything else path");
    return "none";
  }
  const labels = times.map((t) => label(db, t));
  ctx.say("automation", fillTemplate(step.question, ctx.contact, ctx.convo.channel, { business: ctx.db.settings.businessName }), { options: labels });
  convo.flow = { automationId: rule.id, nodeId: step.id, waitingFor: "" };
  log("ask", `Offered times: ${labels.join(" · ")}`);
  return "paused";
}

/** The customer answered an Offer booking times step. */
export async function continueBooking(ctx: StepCtx, rule: Automation, step: Extract<Step, { type: "book" }>, answer: string, flow: FlowState): Promise<"booked" | "other" | "paused"> {
  const { db, convo, contact, log } = ctx;
  const port = calendarFor(db, ctx.booking.calendar);
  const start = flow.pick ?? (await resolveTime(db, port, answer));
  if (!start) return "other";

  const email = contact.email || emailIn(answer);
  if (!email) {
    const again = Boolean(flow.pick);
    ctx.say("automation", again ? "Hmm, that doesn't look like an email. Could you send it again?" : `Great, ${label(db, start)} it is! What's the best email to send the invite to?`);
    convo.flow = { ...flow, pick: start };
    log("ask", again ? "That wasn't an email, so it asked again" : "Asked for an email to send the invite to");
    return "paused";
  }

  try {
    const b = await createBooking(db, port, { start, email, name: contact.name || convo.customer, contactId: contact.id, conversationId: convo.id, source: "chat", test: ctx.booking.test });
    ctx.say("automation", `You're booked for ${label(db, start)} (${db.settings.booking.timeZone}) 🎉 The details are on their way to ${b.email}.`, {
      booking: { id: b.id, start: b.start, end: b.end, status: b.status, ...(b.meetUrl ? { meetUrl: b.meetUrl } : {}) },
    });
    log("stage", `Booked a call for ${label(db, start)}${ctx.booking.calendar === "dry" ? " (test run: nothing was booked)" : ""}`);
    return "booked";
  } catch (err) {
    if (err instanceof BookingError) {
      ctx.say("system", err.message);
      log("info", err.message);
      return (await offerBooking(ctx, rule, step)) === "paused" ? "paused" : "other";
    }
    log("error", `Couldn't book: ${err instanceof Error ? err.message : String(err)}`);
    return "other";
  }
}
