import crypto from "node:crypto";
import type { Attachment, InboundEvent, MetaChannel } from "../types";
import { explainCode } from "./graph";

// Reads what Meta sends to /api/webhooks/meta: checks it's really from Meta, and turns the three channels'
// different shapes into one list of InboundEvents. Pure: no storage, no network.

/** Is this body signed with one of our app secrets? Uses the exact bytes Meta sent: re-encoded JSON would never match. */
export function verifySignature(raw: Buffer, header: string | null, secrets: string[]) {
  const given = Buffer.from(header?.match(/^sha256=([0-9a-f]{64})$/i)?.[1] ?? "", "hex");
  if (given.length !== 32) return false;
  return secrets.some((s) => crypto.timingSafeEqual(given, crypto.createHmac("sha256", s).update(raw).digest()));
}

/** What WhatsApp tells us about a message we sent. */
export interface Receipt {
  messageId: string;
  status: "delivered" | "read" | "failed";
  error?: string;
}

// Meta's JSON comes from outside, so every field may be missing.
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown, max = 4096) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "");

/** Timestamps come in seconds or milliseconds, as text or numbers. Never later than now. */
function when(v: unknown, now: number) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return new Date(now).toISOString();
  return new Date(Math.min(n < 1e12 ? n * 1000 : n, now)).toISOString();
}

const KIND: Record<string, Attachment["kind"]> = {
  image: "photo",
  video: "video",
  audio: "audio",
  voice: "audio",
  file: "file",
  document: "file",
  sticker: "sticker",
  location: "location",
  share: "post",
  ig_post: "post",
  post: "post",
  ig_reel: "post",
  reel: "post",
  story_mention: "story",
  story: "story",
  ig_story: "story",
};
const WORDS: Record<Attachment["kind"], string> = {
  photo: "Photo",
  video: "Video",
  audio: "Voice message",
  file: "File",
  sticker: "Sticker",
  location: "Location",
  post: "Shared post",
  story: "Story",
};
/** Text for a message without any, so the chat and the agent know something arrived. */
export const attachmentText = (a: Attachment[]) => a.map((x) => `[${WORDS[x.kind]}]`).join(" ");

export function parseWebhook(payload: unknown, now = Date.now()): { events: InboundEvent[]; receipts: Receipt[] } {
  const body = obj(payload);
  const events: InboundEvent[] = [];
  const receipts: Receipt[] = [];
  for (const entry of list(body.entry)) {
    if (body.object === "whatsapp_business_account") readWhatsApp(entry, now, events, receipts);
    else if (body.object === "instagram" || body.object === "page") {
      const channel = body.object === "instagram" ? "instagram" : "messenger";
      for (const m of list(entry.messaging)) {
        const e = readDirect(channel, str(entry.id), m, now);
        if (e) events.push(e);
      }
      // Comments come in `changes`. Instagram's docs also show the field directly on the entry.
      for (const c of [...list(entry.changes), ...(entry.field ? [entry] : [])]) {
        const e = readComment(channel, str(entry.id), str(c.field), obj(c.value), entry.time, now);
        if (e) events.push(e);
      }
    }
  }
  return { events, receipts };
}

/** A direct message, a story reply or mention, a tapped button, or your own reply from the app ("echo"). */
function readDirect(channel: MetaChannel, accountId: string, m: Obj, now: number): InboundEvent | null {
  const message = obj(m.message);
  const postback = obj(m.postback);
  const id = str(message.mid || postback.mid, 500);
  if (!id || message.is_deleted || message.is_self) return null;
  const echo = message.is_echo === true;
  const userId = str(obj(echo ? m.recipient : m.sender).id, 100);
  if (!userId || userId === accountId) return null;

  const attachments = list(message.attachments)
    .map((a): Attachment | null => {
      const kind = KIND[str(a.type)];
      const url = str(obj(a.payload).url, 2000);
      return kind ? { kind, ...(/^https:\/\//.test(url) ? { url } : {}) } : null;
    })
    .filter((a): a is Attachment => a !== null);
  const mention = list(message.attachments).some((a) => a.type === "story_mention");
  const storyReply = Boolean(obj(message.reply_to).story);
  // Our buttons carry their full label as payload, because Meta cuts titles at 20 characters.
  const text = str(obj(message.quick_reply).payload || message.text || postback.title) || attachmentText(attachments) || (message.is_unsupported ? "[Something Meta can't show here]" : "");
  if (!text) return null;
  return {
    id,
    channel,
    accountId,
    kind: echo ? "echo" : "message",
    trigger: mention ? "mention" : storyReply ? "story_reply" : "dm",
    userId,
    text,
    ...(attachments.length ? { attachments } : {}),
    at: when(m.timestamp, now),
  };
}

function readComment(channel: MetaChannel, accountId: string, field: string, v: Obj, time: unknown, now: number): InboundEvent | null {
  const ig = channel === "instagram" && (field === "comments" || field === "live_comments");
  const fb = channel === "messenger" && field === "feed" && v.item === "comment" && v.verb === "add";
  if (!ig && !fb) return null;
  const from = obj(v.from);
  const commentId = str(ig ? v.id : v.comment_id, 200);
  const userId = str(from.id, 100);
  const text = str(ig ? v.text : v.message);
  // Skip your own comments and empty ones (e.g. just a sticker).
  if (!commentId || !userId || userId === accountId || !text) return null;
  const username = str(from.username, 100);
  const name = str(from.name, 100);
  return {
    id: commentId,
    channel,
    accountId,
    kind: "message",
    trigger: "comment",
    userId,
    ...(username ? { username } : {}),
    ...(name ? { name } : {}),
    text,
    commentId,
    at: when(v.created_time ?? time, now),
  };
}

function readWhatsApp(entry: Obj, now: number, events: InboundEvent[], receipts: Receipt[]) {
  for (const change of list(entry.changes)) {
    if (change.field !== "messages") continue;
    const v = obj(change.value);
    const contacts = list(v.contacts);
    for (const m of list(v.messages)) {
      const type = str(m.type);
      const id = str(m.id, 500);
      // People can hide their number behind a username. Then only their business-scoped id is sent.
      const phone = str(m.from, 30);
      const userId = str(m.from_user_id, 200) || phone;
      if (!id || !userId || type === "reaction" || type === "system") continue;
      const contact = contacts.find((c) => (phone && c.wa_id === phone) || (c.user_id && c.user_id === m.from_user_id)) ?? {};
      const profile = obj(contact.profile);
      const interactive = obj(m.interactive);
      const tapped = obj(interactive.button_reply ?? interactive.list_reply);
      const media = obj(m[type]);
      const kind = KIND[type];
      const text = str(obj(m.text).body || tapped.id || tapped.title || obj(m.button).text || media.caption) || (kind ? attachmentText([{ kind }]) : "[Something WhatsApp can't show here]");
      const name = str(profile.name, 100);
      const username = str(profile.username, 100);
      events.push({
        id,
        channel: "whatsapp",
        accountId: str(obj(v.metadata).phone_number_id, 100),
        kind: "message",
        trigger: "dm",
        userId,
        ...(phone ? { phone } : {}),
        ...(name ? { name } : {}),
        ...(username ? { username } : {}),
        text,
        ...(kind ? { attachments: [{ kind }] } : {}),
        at: when(m.timestamp, now),
      });
    }
    for (const s of list(v.statuses)) {
      const messageId = str(s.id, 500);
      const status = str(s.status);
      if (!messageId || (status !== "delivered" && status !== "read" && status !== "failed")) continue;
      const err = list(s.errors)[0] ?? {};
      const said = str(obj(err.error_data).details || err.message || err.title, 300) || "WhatsApp couldn't deliver this message.";
      receipts.push({ messageId, status, ...(status === "failed" ? { error: explainCode(Number(err.code), said) } : {}) });
    }
  }
}
