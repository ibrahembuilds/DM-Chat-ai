import nodemailer from "nodemailer";
import { googleReady } from "../booking/calendar";
import { GoogleError, sendMail } from "../booking/google";
import { addressOf, validFor } from "../contacts";
import type { Contact, Db } from "../types";

// One way to send email, whichever service the owner picked in Settings → Email:
// Gmail (the connected Google account), Resend, Brevo, or any SMTP server.

export class EmailError extends Error {}

export type OutMail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Bulk email: adds List-Unsubscribe headers (Gmail and Yahoo require them). */
  unsubscribeUrl?: string;
  /** Replies: keep the email in the same conversation. */
  threadId?: string;
  inReplyTo?: string;
  references?: string;
};

const DAY = 24 * 60 * 60_000;

/** Is the chosen email service set up enough to send? */
export function emailReady(db: Db) {
  const e = db.email;
  switch (e.provider) {
    case "gmail":
      return googleReady(db);
    case "resend":
      return Boolean(e.resendKey && e.fromEmail);
    case "brevo":
      return Boolean(e.brevoKey && e.fromEmail);
    case "smtp":
      return Boolean(e.smtp.host && e.fromEmail);
  }
}

const NOT_READY: Record<Db["email"]["provider"], string> = {
  gmail: "Connect Google in Settings, or choose another email service.",
  resend: "Add your Resend API key and a sender address in Settings → Email.",
  brevo: "Add your Brevo API key and a sender address in Settings → Email.",
  smtp: "Add your SMTP server and a sender address in Settings → Email.",
};

/** Can we email this person? Bulk email also needs them not to have unsubscribed or bounced. */
export function canEmail(c: Contact, bulk: boolean) {
  if (!c.email || !validFor("email", c.email)) return false;
  return !bulk || (c.emailStatus !== "unsubscribed" && c.emailStatus !== "bounced");
}

/** Addresses that unsubscribed or bounced. The same person can be saved twice (Instagram and email), and either one counts. */
const blockedAddresses = (db: Db) => new Set(db.contacts.filter((c) => c.email && !canEmail(c, true)).map(addressOf));

/** Can this person get a campaign or sequence? Checks their address, not just this contact. */
export const canBulkEmail = (db: Db, c: Contact) => canEmail(c, true) && !blockedAddresses(db).has(addressOf(c));

/** The people in a list who can get bulk email, each address once. */
export function bulkRecipients(db: Db, contacts: Contact[]): Contact[] {
  const seen = blockedAddresses(db);
  return contacts.filter((c) => canEmail(c, true) && !seen.has(addressOf(c)) && seen.add(addressOf(c)));
}

/** Bulk emails sent in the last 24 hours. */
export const sentToday = (db: Db, now = Date.now()) => db.emailLog.filter((t) => Date.parse(t) > now - DAY).length;

/**
 * Sends one email. Bulk email (campaigns, sequences) counts toward the daily limit and gets unsubscribe headers.
 * Returns the provider's message id when it gives one.
 */
export async function sendEmail(db: Db, mail: OutMail, opts: { bulk?: boolean } = {}): Promise<{ id?: string; threadId?: string }> {
  const e = db.email;
  if (!emailReady(db)) throw new EmailError(NOT_READY[e.provider]);
  if (opts.bulk) {
    db.emailLog = db.emailLog.filter((t) => Date.parse(t) > Date.now() - DAY);
    if (db.emailLog.length >= e.dailyLimit) throw new EmailError(`Reached today's daily limit of ${e.dailyLimit} emails. The rest go out tomorrow.`);
  }

  const headers: Record<string, string> = {};
  if (mail.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${mail.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  if (mail.inReplyTo) headers["In-Reply-To"] = mail.inReplyTo;
  if (mail.references) headers["References"] = mail.references;
  const fromName = e.fromName || db.settings.businessName;
  const replyTo = e.replyTo || undefined;

  let result: { id?: string; threadId?: string } = {};
  try {
    if (e.provider === "gmail") {
      const r = await sendMail(db.google, { to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, from: { name: fromName, email: db.google.email! }, replyTo, headers }, mail.threadId);
      result = { id: r?.id, threadId: r?.threadId };
    } else if (e.provider === "resend") {
      const r = await post("https://api.resend.com/emails", { authorization: `Bearer ${e.resendKey}` }, {
        from: `${fromName} <${e.fromEmail}>`,
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        ...(replyTo ? { reply_to: replyTo } : {}),
        headers,
      });
      result = { id: r.id };
    } else if (e.provider === "brevo") {
      const r = await post("https://api.brevo.com/v3/smtp/email", { "api-key": e.brevoKey }, {
        sender: { name: fromName, email: e.fromEmail },
        to: [{ email: mail.to }],
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
        ...(replyTo ? { replyTo: { email: replyTo } } : {}),
        headers,
      });
      result = { id: r.messageId };
    } else {
      const t = nodemailer.createTransport({ host: e.smtp.host, port: e.smtp.port, secure: e.smtp.secure, auth: e.smtp.user ? { user: e.smtp.user, pass: e.smtp.pass } : undefined });
      const r = await t.sendMail({ from: `"${fromName.replace(/"/g, "")}" <${e.fromEmail}>`, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text, replyTo, headers });
      result = { id: r.messageId };
    }
  } catch (err) {
    if (err instanceof GoogleError && err.revoked) db.google.error = err.message;
    throw err instanceof EmailError || err instanceof GoogleError ? err : new EmailError(`Couldn't send: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (opts.bulk) db.emailLog.push(new Date().toISOString());
  return result;
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string; message?: string };
  if (!res.ok) throw new EmailError(`The email service said no (${res.status}${data.message ? `: ${data.message}` : ""}).`);
  return data;
}
