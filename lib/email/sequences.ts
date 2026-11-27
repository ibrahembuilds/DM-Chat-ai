import { WAIT_MS } from "../flows";
import type { Db, Enrollment, Sequence } from "../types";
import { unsubscribeUrl } from "./links";
import { renderTemplate } from "./render";
import { canEmail, EmailError, emailReady, sendEmail, sentToday } from "./send";

// Email sequences: a series of emails with waits in between. People join when they get a tag,
// or from an automation step. Each run of the scheduler sends what's due and stops people who replied, booked or bought.

const rid = () => Math.random().toString(36).slice(2, 10);

export const newSequence = (templateId: string, since = Date.now()): Sequence => ({
  id: rid(),
  name: "New sequence",
  enabled: false,
  startTag: "",
  activeSince: new Date(since).toISOString(),
  stopOn: { reply: true, booked: true, won: true },
  steps: [{ id: rid(), amount: 0, unit: "minutes", templateId }],
  enrollments: [],
  createdAt: new Date(since).toISOString(),
});

const delay = (s: Sequence, i: number) => (s.steps[i] ? Math.max(0, s.steps[i].amount) * WAIT_MS[s.steps[i].unit] : 0);

/** Adds someone. False if they can't get bulk email or are already (or were) in it. */
export function enroll(db: Db, s: Sequence, contactId: string, now = Date.now()): boolean {
  const c = db.contacts.find((x) => x.id === contactId);
  if (!c || !canEmail(c, true) || s.steps.length === 0) return false;
  if (s.enrollments.some((e) => e.contactId === contactId)) return false;
  s.enrollments.push({ contactId, step: 0, nextAt: new Date(now + delay(s, 0)).toISOString(), status: "active", startedAt: new Date(now).toISOString() });
  return true;
}

/** Why this person should stop getting the sequence, if they should. */
function stopReason(db: Db, s: Sequence, e: Enrollment): string | null {
  const c = db.contacts.find((x) => x.id === e.contactId);
  if (!c || !canEmail(c, true)) return "Unsubscribed";
  const chats = db.conversations.filter((x) => x.contactId === e.contactId);
  const since = Date.parse(e.startedAt);
  if (s.stopOn.reply && chats.some((x) => x.messages.some((m) => m.author === "customer" && Date.parse(m.at) > since))) return "Replied";
  if (s.stopOn.won && chats.some((x) => x.stage === "won")) return "Bought";
  if (s.stopOn.booked && (chats.some((x) => x.stage === "booked") || db.bookings.some((b) => b.contactId === e.contactId && b.status === "confirmed" && Date.parse(b.createdAt) > since)))
    return "Booked a call";
  return null;
}

/** People who got a sequence's start tag after it was switched on, and aren't in it yet. */
function newByTag(db: Db, s: Sequence) {
  if (!s.enabled || !s.startTag) return [];
  const since = Date.parse(s.activeSince);
  return db.contacts.filter((c) => {
    const at = c.tagsAddedAt?.[s.startTag];
    return at && Date.parse(at) >= since && !s.enrollments.some((e) => e.contactId === c.id);
  });
}

/** Anything for the scheduler to do? (Read-only, so idle ticks never write.) */
export function sequencesDue(db: Db, now = Date.now()) {
  if (!emailReady(db) || sentToday(db, now) >= db.email.dailyLimit) return false;
  return db.sequences.some((s) => s.enabled && (newByTag(db, s).length > 0 || s.enrollments.some((e) => e.status === "active" && Date.parse(e.nextAt) <= now)));
}

/** Adds people by tag, stops those who replied/booked/bought, and sends the emails that are due. Returns emails sent. */
export async function runSequences(db: Db, now = Date.now()): Promise<number> {
  if (!emailReady(db)) return 0;
  let sent = 0;
  for (const s of db.sequences) {
    if (!s.enabled) continue;
    for (const c of newByTag(db, s)) enroll(db, s, c.id, now);
    for (const e of s.enrollments) {
      if (e.status !== "active" || Date.parse(e.nextAt) > now) continue;
      const why = stopReason(db, s, e);
      if (why) {
        Object.assign(e, { status: "stopped", reason: why });
        continue;
      }
      const step = s.steps[e.step];
      const tpl = db.templates.find((t) => t.id === step?.templateId);
      const contact = db.contacts.find((x) => x.id === e.contactId)!;
      if (!step || !tpl) {
        Object.assign(e, { status: "stopped", reason: "Its email template was deleted" });
        continue;
      }
      const unsub = unsubscribeUrl(db, contact.id);
      const mail = renderTemplate(tpl, { contact, business: db.settings.businessName, footer: { address: db.email.address, unsubscribeUrl: unsub } });
      try {
        await sendEmail(db, { to: contact.email, ...mail, unsubscribeUrl: unsub }, { bulk: true });
      } catch (err) {
        if (err instanceof EmailError && /daily limit/.test(err.message)) return sent;
        // Try again in an hour rather than losing the email.
        e.nextAt = new Date(now + WAIT_MS.hours).toISOString();
        e.reason = err instanceof Error ? err.message : String(err);
        continue;
      }
      sent++;
      e.step++;
      e.reason = undefined;
      if (e.step >= s.steps.length) e.status = "done";
      else e.nextAt = new Date(now + delay(s, e.step)).toISOString();
    }
  }
  return sent;
}
