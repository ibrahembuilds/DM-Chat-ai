import type { Booking, BookingEmail, Db } from "../types";
import { emailReady, sendEmail } from "../email/send";
import { withLock } from "../lock";
import { GoogleError } from "./google";
import type { Mail } from "./mime";
import { slotLabel } from "./time";

// Booking emails: what is due, what it says, and sending it once.
// Called right after a booking changes and on every scheduler tick (lib/scheduler.ts).

const H = 60 * 60_000;
const MAX_TRIES = 5;

export type Due = { booking: Booking; kind: BookingEmail };

/** Emails that should go out now. Pure: looks at the bookings and the clock. */
export function dueEmails(db: Db, now: string): Due[] {
  const t = Date.parse(now);
  const { reminders, notifyMe } = db.settings.booking;
  const out: Due[] = [];
  for (const b of db.bookings) {
    const start = Date.parse(b.start);
    const created = Date.parse(b.createdAt);
    const want: BookingEmail[] = [];
    if (b.status === "confirmed") {
      want.push("confirm");
      if (notifyMe) want.push("owner");
      // Each reminder only in its own window, and only if the call was booked before that window opened.
      if (reminders && t >= start - 24 * H && t < start - H && created <= start - 24 * H) want.push("remind24");
      if (reminders && t >= start - H && t < start && created <= start - H) want.push("remind1");
    } else if (!b.movedTo && b.sent.includes("confirm")) {
      want.push("cancelled");
      if (notifyMe) want.push("owner-cancelled");
    }
    for (const kind of want) {
      if (!b.sent.includes(kind) && (b.tries?.[kind] ?? 0) < MAX_TRIES) out.push({ booking: b, kind });
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Plain text to simple HTML: paragraphs, and links you can click. */
export function textToHtml(text: string) {
  return text
    .split("\n\n")
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>").replace(/https?:\/\/\S+/g, (u) => `<a href="${u}">${u}</a>`)}</p>`)
    .join("");
}

/** The email for one booking event. */
export function compose(db: Db, b: Booking, kind: BookingEmail): Mail {
  const s = db.settings.booking;
  const site = (s.siteUrl || process.env.DMAICHAT_URL || "http://localhost:3000").replace(/\/+$/, "");
  const business = db.settings.businessName;
  const theirZone = b.timeZone ?? s.timeZone;
  const theirTime = `${slotLabel(b.start, theirZone)} (${theirZone})`;
  const ownerTime = `${slotLabel(b.start, s.timeZone)} (${s.timeZone})`;
  const manage = `${site}/book/manage/${b.manageToken}`;
  const join = b.meetUrl ? `Join on Google Meet: ${b.meetUrl}` : "";
  const answers = s.questions.filter((q) => b.answers[q.id]).map((q) => `${q.label}\n${b.answers[q.id]}`);
  const owner = db.google.email ?? "you";

  const mails: Record<BookingEmail, Omit<Mail, "html">> = {
    confirm: {
      to: b.email,
      subject: `Booked: ${s.title}, ${theirTime}`,
      text: [`Hi ${b.name},`, `Your ${s.title} with ${business} is booked for ${theirTime}.`, join, `Need another time, or can't make it? ${manage}`, `See you then,\n${business}`].filter(Boolean).join("\n\n"),
    },
    remind24: {
      to: b.email,
      subject: `Tomorrow: ${s.title} at ${theirTime}`,
      text: [`Hi ${b.name},`, `A reminder that your ${s.title} with ${business} is tomorrow, ${theirTime}.`, join, `Need to change it? ${manage}`].filter(Boolean).join("\n\n"),
    },
    remind1: {
      to: b.email,
      subject: `In 1 hour: ${s.title}`,
      text: [`Hi ${b.name},`, `Your ${s.title} with ${business} starts in about an hour (${theirTime}).`, join].filter(Boolean).join("\n\n"),
    },
    owner: {
      to: owner,
      subject: `New booking: ${b.name}, ${ownerTime}`,
      text: [
        `${b.name} (${b.email}) booked your ${s.title} for ${ownerTime}, ${b.source === "chat" ? "in a chat" : "on your booking page"}.`,
        ...answers,
        b.meetUrl ? `Google Meet: ${b.meetUrl}` : "",
        b.conversationId ? `Open the chat: ${site}/?chat=${b.conversationId}` : "",
        `All bookings: ${site}/bookings`,
      ].filter(Boolean).join("\n\n"),
    },
    cancelled: {
      to: b.email,
      subject: `Cancelled: ${s.title}, ${theirTime}`,
      text: [`Hi ${b.name},`, `Your ${s.title} with ${business} on ${theirTime} is cancelled.`, `Want to pick a new time? ${site}/book/${s.slug}`].join("\n\n"),
    },
    "owner-cancelled": {
      to: owner,
      subject: `Cancelled: ${b.name}, ${ownerTime}`,
      text: [`${b.name} (${b.email}) no longer has a call with you at ${ownerTime}.`, `All bookings: ${site}/bookings`].join("\n\n"),
    },
  };
  const m = mails[kind];
  return { ...m, html: textToHtml(m.text), from: db.google.email ? { name: business, email: db.google.email } : undefined };
}

/**
 * Sends every due email once. Without Google (demo mode) and for test bookings it saves a preview instead.
 * A failed email is retried on the next run, up to five times. Returns how many went out (or were previewed).
 */
export async function sendDueEmails(
  db: Db,
  now: string,
  send: (m: Mail) => Promise<unknown> = (m) => sendEmail(db, { to: m.to, subject: m.subject, html: m.html ?? textToHtml(m.text), text: m.text }),
): Promise<number> {
  // One run at a time: chats and the scheduler both call this, and nobody should get the same email twice.
  return withLock("booking-emails", () => sendDue(db, now, send));
}

async function sendDue(db: Db, now: string, send: (m: Mail) => Promise<unknown>): Promise<number> {
  let done = 0;
  for (const { booking: b, kind } of dueEmails(db, now)) {
    const mail = compose(db, b, kind);
    if (!emailReady(db) || b.test) {
      (b.previews ??= []).push({ kind, to: mail.to, subject: mail.subject, text: mail.text, at: now });
    } else {
      try {
        await send(mail);
      } catch (err) {
        if (err instanceof GoogleError && err.revoked) db.google.error = err.message;
        b.tries = { ...b.tries, [kind]: (b.tries?.[kind] ?? 0) + 1 };
        continue;
      }
    }
    b.sent.push(kind);
    done++;
  }
  return done;
}
