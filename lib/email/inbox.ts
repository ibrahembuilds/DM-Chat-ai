import { canReadMail, GoogleError, gmailGet } from "../booking/google";
import { googleReady } from "../booking/calendar";
import { textToHtml } from "../booking/email";
import { processIncoming } from "../engine";
import { withLock } from "../lock";
import type { Conversation, Db } from "../types";
import { sendEmail } from "./send";

// The email inbox: customers' emails become Inbox chats, and replies go back by email in the same Gmail thread.
// Reads Gmail's "history" (what's new since last time), so each email is handled once.

type GmailPart = { mimeType?: string; body?: { data?: string }; parts?: GmailPart[]; headers?: { name: string; value: string }[] };
type GmailMessage = { id: string; threadId: string; labelIds?: string[]; payload?: GmailPart };

export type ParsedEmail = {
  id: string;
  threadId: string;
  fromEmail: string;
  fromName: string;
  subject: string;
  messageId: string;
  references: string;
  headers: Record<string, string>;
  labels: string[];
  text: string;
};

const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");

function findPart(p: GmailPart | undefined, type: string): string {
  if (!p) return "";
  if (p.mimeType === type && p.body?.data) return decode(p.body.data);
  for (const c of p.parts ?? []) {
    const found = findPart(c, type);
    if (found) return found;
  }
  return "";
}

const htmlToText = (html: string) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();

/** Keeps only what the person just wrote: drops quoted earlier messages and the signature line. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    const nextLine = (lines[i + 1] ?? "").trim();
    if (l.startsWith(">")) break;
    if (/^-{2,}\s*original message\s*-{2,}$/i.test(l)) break;
    // "On Tue, 1 Dec 2026, Jess <jess@x.com> wrote:" (sometimes wrapped onto two lines)
    if (/^on\b.*wrote:$/i.test(l) || (/^on\b/i.test(l) && /wrote:$/i.test(nextLine))) break;
    // Outlook: "From: … / Sent: …"
    if (/^(from|de|von):\s/i.test(l) && /^(sent|envoyé|gesendet|date):/i.test(nextLine)) break;
    if (/كتب:$/.test(l)) break;
    if (l === "--") break;
    out.push(lines[i]);
  }
  return out.join("\n").trim();
}

export function parseGmailMessage(m: GmailMessage): ParsedEmail {
  const headers = Object.fromEntries((m.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
  const from = headers.from ?? "";
  const fromEmail = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
  const fromName = from.includes("<") ? from.split("<")[0].replace(/"/g, "").trim() : "";
  const plain = findPart(m.payload, "text/plain") || (m.payload?.mimeType === "text/plain" ? decode(m.payload.body?.data) : "");
  const raw = plain || htmlToText(findPart(m.payload, "text/html"));
  return {
    id: m.id,
    threadId: m.threadId,
    fromEmail,
    fromName,
    subject: headers.subject ?? "",
    messageId: headers["message-id"] ?? "",
    references: headers.references ?? "",
    headers,
    labels: m.labelIds ?? [],
    text: stripQuoted(raw),
  };
}

/** Emails that shouldn't become chats: your own, automatic ones, newsletters, promotions. */
export function shouldSkip(e: ParsedEmail, ownerEmail: string | null) {
  if (!e.fromEmail || e.fromEmail === ownerEmail?.toLowerCase()) return true;
  if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|bounce)/i.test(e.fromEmail)) return true;
  if (e.headers["list-unsubscribe"] || e.headers["list-id"]) return true;
  if (e.headers["auto-submitted"] && e.headers["auto-submitted"].toLowerCase() !== "no") return true;
  if (/bulk|list|junk/i.test(e.headers.precedence ?? "")) return true;
  if (e.labels.some((l) => ["SENT", "SPAM", "TRASH", "CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL"].includes(l))) return true;
  return !e.text.trim() && !e.subject.trim();
}

/** Is the email inbox ready to read? */
export const inboxReady = (db: Db) => googleReady(db) && canReadMail(db.google);

/**
 * Reads new emails, runs each through the engine (automations, then the agent), and emails the replies.
 * The first run only remembers where the inbox is now, so old emails are never answered. Returns how many emails came in.
 */
export async function syncInbox(db: Db): Promise<number> {
  if (!inboxReady(db)) return 0;
  const g = db.google;
  if (!g.historyId) {
    g.historyId = (await gmailGet<{ historyId: string }>(g, "profile")).historyId;
    return 0;
  }

  let history: { historyId?: string; history?: { messagesAdded?: { message: { id: string } }[] }[] };
  try {
    history = await gmailGet(g, `history?startHistoryId=${encodeURIComponent(g.historyId)}&historyTypes=messageAdded&labelId=INBOX`);
  } catch (err) {
    // Gmail forgets old history after a while: start again from now.
    if (err instanceof GoogleError && /\(404/.test(err.message)) {
      g.historyId = (await gmailGet<{ historyId: string }>(g, "profile")).historyId;
      return 0;
    }
    throw err;
  }
  const ids = [...new Set((history.history ?? []).flatMap((h) => (h.messagesAdded ?? []).map((a) => a.message.id)))];

  let count = 0;
  for (const id of ids) {
    // Never handle the same email twice: after a problem halfway, the ones already done come by again.
    if (db.conversations.some((c) => c.channel === "email" && c.messages.some((m) => m.author === "customer" && m.emailId === id))) continue;
    const full = await gmailGet<GmailMessage>(g, `messages/${encodeURIComponent(id)}?format=full`).catch((err) => {
      if (err instanceof GoogleError && /\(404/.test(err.message)) return null; // deleted before we read it
      throw err;
    });
    if (!full) continue;
    const e = parseGmailMessage(full);
    if (shouldSkip(e, g.email)) continue;
    // An email that can't be handled is skipped, not tried again every minute.
    const r = await processIncoming(
      db,
      {
        channel: "email",
        trigger: "dm",
        customer: e.fromEmail,
        text: e.text || e.subject,
        email: { threadId: e.threadId, messageId: e.messageId, subject: e.subject, references: e.references, name: e.fromName },
      },
      { booking: { calendar: "live" } },
    ).catch((err) => (console.error("[email inbox]", err), null));
    if (!r) continue;
    const mine = r.convo.messages.findLast((m) => m.author === "customer");
    if (mine) mine.emailId = e.id;
    await deliverEmailReplies(db, r.convo);
    count++;
  }
  // Only now: if anything above failed, the next run starts from the same place and no email is lost.
  if (history.historyId) g.historyId = history.historyId;
  return count;
}

/** Emails every reply in this chat that hasn't gone out yet (agent, automation or you), in the same thread. */
export async function deliverEmailReplies(db: Db, convo: Conversation) {
  if (convo.channel !== "email" || !convo.email) return;
  await withLock(`deliver:${convo.id}`, () => deliver(db, convo, convo.email!));
}

async function deliver(db: Db, convo: Conversation, t: NonNullable<Conversation["email"]>) {
  for (const m of convo.messages) {
    if (m.emailId || m.emailError || !["agent", "automation", "you"].includes(m.author)) continue;
    const text = [m.text, m.options?.length ? `Reply with one of these:\n${m.options.map((o) => `• ${o}`).join("\n")}` : ""].filter(Boolean).join("\n\n");
    try {
      const r = await sendEmail(db, {
        to: convo.customer,
        subject: /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject || "your message"}`,
        text,
        html: textToHtml(text),
        threadId: t.threadId,
        inReplyTo: t.lastMessageId,
        references: [t.references, t.lastMessageId].filter(Boolean).join(" "),
      });
      m.emailId = r.id ?? "sent";
    } catch (err) {
      m.emailError = err instanceof Error ? err.message : String(err);
    }
  }
}
