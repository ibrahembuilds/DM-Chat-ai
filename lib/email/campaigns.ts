import type { Audience, Campaign, Contact, Db } from "../types";
import { CHANNELS, STAGES } from "../types";
import { sign, siteOf, unsubscribeUrl, verify } from "./links";
import { renderTemplate } from "./render";
import { bulkRecipients, canBulkEmail, EmailError, emailReady, sendEmail, sentToday } from "./send";

// Email campaigns: one email to a group of contacts, sent in small batches by the scheduler,
// with opens and clicks counted through signed links.

const rid = () => Math.random().toString(36).slice(2, 10);

export const newCampaign = (templateId: string): Campaign => ({
  id: rid(),
  name: "New campaign",
  templateId,
  audience: { tags: [], stages: [], channels: [], match: "any" },
  status: "draft",
  createdAt: new Date().toISOString(),
  recipients: [],
});

/** An audience from the browser, with anything unknown dropped. */
export function cleanAudience(v: unknown): Audience {
  const a = (v ?? {}) as Partial<Audience>;
  return {
    tags: Array.isArray(a.tags) ? a.tags.filter((t): t is string => typeof t === "string").slice(0, 20) : [],
    stages: Array.isArray(a.stages) ? a.stages.filter((s) => STAGES.includes(s)) : [],
    channels: Array.isArray(a.channels) ? a.channels.filter((c) => CHANNELS.includes(c)) : [],
    match: a.match === "all" ? "all" : "any",
  };
}

/** Contacts the audience covers: matching the filters and emailable (not unsubscribed), each address once. */
export function audienceContacts(db: Db, a: Audience): Contact[] {
  const chats = (c: Contact) => db.conversations.filter((x) => x.contactId === c.id);
  const tests: ((c: Contact) => boolean)[] = [];
  if (a.tags.length) tests.push((c) => a.tags.some((t) => c.tags.includes(t)));
  if (a.stages.length) tests.push((c) => chats(c).some((x) => a.stages.includes(x.stage)));
  if (a.channels.length) tests.push((c) => a.channels.some((ch) => Boolean(c.handles[ch]) || chats(c).some((x) => x.channel === ch)));
  const matches = (c: Contact) => tests.length === 0 || (a.match === "all" ? tests.every((t) => t(c)) : tests.some((t) => t(c)));
  return bulkRecipients(db, db.contacts.filter(matches));
}

/** Freezes the list of people and starts sending (now, or at `at`). */
export function startCampaign(db: Db, id: string, at?: string) {
  const c = db.campaigns.find((x) => x.id === id);
  if (!c) throw new EmailError("Campaign not found.");
  if (!db.templates.some((t) => t.id === c.templateId)) throw new EmailError("Pick an email template first.");
  if (c.status === "draft") {
    const people = audienceContacts(db, c.audience);
    if (people.length === 0) throw new EmailError("Nobody matches this audience yet.");
    c.recipients = people.map((p) => ({ contactId: p.id, email: p.email, status: "queued" }));
  }
  if (at && Date.parse(at) > Date.now()) {
    c.status = "scheduled";
    c.scheduledAt = new Date(at).toISOString();
  } else {
    c.status = "sending";
    c.scheduledAt = undefined;
  }
  return c;
}

/** Is there a campaign the scheduler can work on right now (email set up, today's limit not reached)? */
export const campaignsDue = (db: Db, now = Date.now()) =>
  emailReady(db) &&
  sentToday(db, now) < db.email.dailyLimit &&
  db.campaigns.some((c) => c.status === "sending" || (c.status === "scheduled" && Date.parse(c.scheduledAt ?? "") <= now));

/** Sends up to `batch` emails from campaigns that are due. Returns how many went out. */
export async function sendCampaignBatch(db: Db, now = Date.now(), batch = 10): Promise<number> {
  // If email stopped working (e.g. Google disconnected), wait instead of marking everyone as failed.
  if (!emailReady(db)) return 0;
  let done = 0;
  for (const c of db.campaigns) {
    if (c.status === "scheduled" && Date.parse(c.scheduledAt ?? "") <= now) c.status = "sending";
    if (c.status !== "sending") continue;
    const tpl = db.templates.find((t) => t.id === c.templateId);
    for (const r of c.recipients) {
      if (done >= batch) return done;
      if (r.status !== "queued") continue;
      const contact = db.contacts.find((x) => x.id === r.contactId);
      if (!tpl || !contact || !canBulkEmail(db, contact)) {
        r.status = "skipped";
        continue;
      }
      const site = siteOf(db);
      const unsub = unsubscribeUrl(db, contact.id);
      const mail = renderTemplate(tpl, {
        contact,
        business: db.settings.businessName,
        footer: { address: db.email.address, unsubscribeUrl: unsub },
        ...(db.email.tracking
          ? {
              track: {
                pixel: `${site}/api/t/o/${sign(db, `o:${c.id}:${contact.id}`)}`,
                link: (url: string) => `${site}/api/t/c/${sign(db, `c:${c.id}:${contact.id}:${url}`)}`,
              },
            }
          : {}),
      });
      try {
        await sendEmail(db, { to: contact.email, ...mail, unsubscribeUrl: unsub }, { bulk: true });
        r.status = "sent";
        r.sentAt = new Date(now).toISOString();
        done++;
      } catch (err) {
        // Out of today's quota: leave the rest queued for tomorrow.
        if (err instanceof EmailError && /daily limit/.test(err.message)) return done;
        r.status = "failed";
        r.error = err instanceof Error ? err.message : String(err);
      }
    }
    if (!c.recipients.some((r) => r.status === "queued")) {
      c.status = "sent";
      c.sentAt = new Date(now).toISOString();
    }
  }
  return done;
}

function recipientFor(db: Db, campaignId: string, contactId: string) {
  return db.campaigns.find((c) => c.id === campaignId)?.recipients.find((r) => r.contactId === contactId);
}

/** The open pixel was loaded. */
export function trackOpen(db: Db, token: string): boolean {
  const p = verify(db, token);
  if (!p?.startsWith("o:")) return false;
  const [, campaignId, contactId] = p.split(":");
  const r = recipientFor(db, campaignId, contactId);
  if (!r) return false;
  r.openedAt ??= new Date().toISOString();
  return true;
}

/** A link was clicked: returns where to send them (only links that were in the email), or null. */
export function trackClick(db: Db, token: string): string | null {
  const p = verify(db, token);
  if (!p?.startsWith("c:")) return null;
  const [, campaignId, contactId, ...rest] = p.split(":");
  const url = rest.join(":");
  const r = recipientFor(db, campaignId, contactId);
  if (r) {
    const at = new Date().toISOString();
    r.clickedAt ??= at;
    r.openedAt ??= at; // a click means they opened it, even if images were blocked
  }
  return /^https?:\/\//i.test(url) ? url : null;
}

export function campaignStats(db: Db, c: Campaign) {
  const rs = c.recipients;
  const unsubscribed = rs.filter((r) => db.contacts.find((x) => x.id === r.contactId)?.emailStatus === "unsubscribed").length;
  return {
    total: rs.length,
    sent: rs.filter((r) => r.status === "sent").length,
    failed: rs.filter((r) => r.status === "failed").length,
    queued: rs.filter((r) => r.status === "queued").length,
    opened: rs.filter((r) => r.openedAt).length,
    clicked: rs.filter((r) => r.clickedAt).length,
    unsubscribed,
  };
}
