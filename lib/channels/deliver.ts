import { withLock } from "../lock";
import type { Conversation, Db, Message, MetaChannel, MetaConnection } from "../types";
import { CHANNEL_LABEL, isMeta } from "../types";
import { sendThroughComposio } from "./composio";
import { countCalls } from "./composio-pace";
import { graph, MetaError } from "./graph";

// Sends what agents, automations and you wrote to Instagram, Messenger and WhatsApp, within Meta's rules:
//   - A direct message from the customer lets us reply for 24 hours.
//   - Your own replies on Instagram and Messenger may come up to 7 days later (Meta's "human agent" permission).
//   - A comment allows one private message, within 7 days. The chat opens up once they answer it.
// Whatever can't be sent says why, right under the message in the Inbox.

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const OUTGOING: Message["author"][] = ["agent", "automation", "you"];

/** Every piece that went out, so we recognise our own messages when Meta reports them back. */
type Sent = { pieces: { id: string; text: string }[]; userId?: string };

export const isWaiting = (m: Message) => OUTGOING.includes(m.author) && !m.externalId && !m.deliveryError;

/** Cuts at whole characters, so an emoji is never split in half. */
const cut = (s: string, max: number) => ([...s].length <= max ? s : `${[...s].slice(0, max - 1).join("").trimEnd()}…`);

/** Where to break a piece that got cut: after its last paragraph, sentence or word, unless that leaves very little. */
function breakAt(piece: string) {
  for (const re of [/\n/g, /[.!?؟。！？]\s/g, /\s/g]) {
    const last = [...piece.matchAll(re)].at(-1);
    if (last && last.index > piece.length / 3) return last.index + last[0].length;
  }
  return piece.length;
}

/** Splits a long text into pieces that fit, at a paragraph, sentence or word when possible. */
export function splitText(text: string, fits: (s: string) => boolean): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest && !fits(rest)) {
    const chars = [...rest];
    let lo = 1;
    let hi = chars.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(chars.slice(0, mid).join(""))) lo = mid;
      else hi = mid - 1;
    }
    const piece = chars.slice(0, lo).join("");
    const end = breakAt(piece);
    out.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Instagram counts bytes, the others characters. */
export const FITS: Record<MetaChannel, (s: string) => boolean> = {
  instagram: (s) => Buffer.byteLength(s, "utf8") <= 1000,
  messenger: (s) => s.length <= 2000,
  whatsapp: (s) => s.length <= 4096,
};

const asList = (options: string[]) => `Reply with one of these:\n${options.map((o) => `• ${o}`).join("\n")}`;

/** Buttons for Instagram and Messenger. The payload keeps the full label, which comes back when they tap it. */
const quickReplies = (options: string[]) => options.slice(0, 13).map((o) => ({ content_type: "text", title: cut(o, 20), payload: o.slice(0, 1000) }));

/** WhatsApp: up to 3 options are buttons, up to 10 a list, more than that plain text. */
export function whatsAppMessage(text: string, options: string[] = []) {
  const plain = (body: string) => ({ type: "text", text: { preview_url: true, body } });
  if (!options.length) return plain(text);
  const titles = options.map((o) => cut(o, 20));
  if (options.length <= 3 && text.length <= 1024 && new Set(titles).size === titles.length) {
    return {
      type: "interactive",
      interactive: { type: "button", body: { text }, action: { buttons: options.map((o, i) => ({ type: "reply", reply: { id: o.slice(0, 256), title: titles[i] } })) } },
    };
  }
  if (options.length <= 10) {
    const rows = options.map((o) => ({ id: o.slice(0, 200), title: cut(o, 24), ...([...o].length > 24 ? { description: cut(o, 72) } : {}) }));
    return { type: "interactive", interactive: { type: "list", body: { text }, action: { button: "Choose", sections: [{ rows }] } } };
  }
  return plain(`${text}\n\n${asList(options)}`);
}

/** Through Composio, Instagram only takes text, so buttons become a list. */
export const withList = (text: string, options: string[] = []) => (options.length ? `${text}\n\n${asList(options)}` : text);

async function sendWithComposio(conn: MetaConnection, to: { userId: string } | { commentId: string }, text: string, late: boolean): Promise<Sent> {
  if ("commentId" in to) throw new MetaError("Composio can only answer direct messages. To answer comments, connect Instagram with your own Meta app.");
  const sent: Sent = { pieces: [] };
  for (const piece of splitText(text, FITS.instagram)) {
    countCalls(conn.composio!, 1, true);
    sent.pieces.push({ id: await sendThroughComposio(conn, to.userId, piece, late), text: piece });
  }
  return sent;
}

/** Sends one text (in several pieces if it's long). `to` is a person, or a comment to answer privately. */
async function sendText(channel: MetaChannel, conn: MetaConnection, to: { userId: string; phone?: string } | { commentId: string }, text: string, options: string[] = [], late = false): Promise<Sent> {
  if (conn.composio) return sendWithComposio(conn, to, withList(text, options), late);
  const pieces = splitText(text, FITS[channel]);
  const sent: Sent = { pieces: [] };
  for (const [i, piece] of pieces.entries()) {
    const buttons = i === pieces.length - 1 ? options : [];
    if (channel === "whatsapp") {
      const user = to as { userId: string; phone?: string };
      const r = await graph<{ messages?: { id: string }[] }>(channel, `${conn.accountId}/messages`, conn.accessToken, {
        method: "POST",
        body: { messaging_product: "whatsapp", recipient_type: "individual", ...(user.phone ? { to: user.phone } : { recipient: user.userId }), ...whatsAppMessage(piece, buttons) },
      });
      sent.pieces.push({ id: r.messages?.[0]?.id ?? "sent", text: piece });
    } else {
      const r = await graph<{ message_id?: string; recipient_id?: string }>(channel, `${conn.accountId}/messages`, conn.accessToken, {
        method: "POST",
        body: {
          recipient: "commentId" in to ? { comment_id: to.commentId } : { id: to.userId },
          ...(late ? { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" } : channel === "messenger" ? { messaging_type: "RESPONSE" } : {}),
          message: { text: piece, ...(buttons.length ? { quick_replies: quickReplies(buttons) } : {}) },
        },
      });
      sent.pieces.push({ id: r.message_id ?? "sent", text: piece });
      sent.userId = r.recipient_id;
    }
  }
  return sent;
}

/** What Meta allows in this chat right now. The Inbox shows it above the reply box. */
export function replyWindow(convo: Conversation, now = Date.now()): { open: boolean; until?: string; comment?: boolean; late?: boolean; why?: string } {
  const x = convo.external;
  if (!x) return { open: true };
  const label = CHANNEL_LABEL[convo.channel];
  const age = x.lastDmAt ? now - Date.parse(x.lastDmAt) : Infinity;
  if (age < DAY) return { open: true, until: new Date(Date.parse(x.lastDmAt!) + DAY).toISOString() };
  if (x.commentId && x.commentAt && now - Date.parse(x.commentAt) < 7 * DAY) return { open: true, comment: true };
  if (!x.lastDmAt) return { open: false, why: `${label} allows one private message per comment. You can write again once they answer it.` };
  if (convo.channel === "whatsapp") return { open: false, why: "More than 24 hours since they last wrote. WhatsApp only allows approved templates now, until they write again." };
  if (age < 7 * DAY) return { open: false, late: true, why: `More than 24 hours since they last wrote. ${label} may still accept a reply written by you, not by an agent.` };
  return { open: false, why: `More than 7 days since they last wrote. ${label} doesn't allow messages now, until they write again.` };
}

/** Sends everything in this chat that hasn't gone out yet. Safe to call at any time: chats that aren't Meta's are skipped. */
export async function deliverToMeta(db: Db, convo: Conversation, now = () => Date.now()): Promise<void> {
  const { channel, external: x } = convo;
  if (!x || !isMeta(channel) || !convo.messages.some(isWaiting)) return;
  await withLock(`deliver:${convo.id}`, async () => {
    const waiting = convo.messages.filter(isWaiting);
    const conn = db.channels[channel];
    const label = CHANNEL_LABEL[channel];
    const fail = (ms: Message[], why: string) => ms.forEach((m) => (m.deliveryError = why));
    if (!conn) return fail(waiting, `${label} isn't connected any more. Connect it in Channels, then try again.`);

    const attempt = async (ms: Message[], send: () => Promise<Sent>) => {
      try {
        const sent = await send();
        for (const m of ms) m.externalId = sent.pieces.at(-1)?.id ?? "sent";
        x.sent = [...(x.sent ?? []), ...sent.pieces].slice(-10);
        // Answering a comment tells us the person's id for direct messages, which can differ from the commenter's.
        if (sent.userId) x.userId = sent.userId;
        conn.error = undefined;
        return true;
      } catch (err) {
        fail(ms, err instanceof Error ? err.message : String(err));
        if (err instanceof MetaError && err.tokenDead) conn.error = err.message;
        return false;
      }
    };

    const window = replyWindow(convo, now());
    if (window.comment) {
      // One message is all we get, so everything goes into it. Instagram documents text only here, so buttons become a list.
      const options = waiting.at(-1)?.options ?? [];
      const text = waiting.map((m) => m.text).join("\n\n");
      const full = channel === "instagram" ? withList(text, options) : text;
      const commentId = x.commentId!;
      const [first, ...more] = splitText(full, FITS[channel]);
      const sent = await attempt(waiting, () => sendText(channel, conn, { commentId }, more.length ? cutToFit(full, FITS[channel]) : first, channel === "messenger" ? options : []));
      if (sent) x.commentId = x.commentAt = undefined;
      return;
    }
    for (const m of waiting) {
      const late = Boolean(window.late && m.author === "you");
      if (!window.open && !late) fail([m], window.why!);
      else await attempt([m], () => sendText(channel, conn, { userId: x.userId, phone: x.phone }, m.text, m.options, late));
    }
  });
}

/** The longest start of `text` that fits, ending in "…". */
function cutToFit(text: string, fits: (s: string) => boolean) {
  const [first] = splitText(text, (s) => fits(`${s}…`));
  return `${first}…`;
}

/** Shows "typing…" (and "seen") while the agent thinks. Only a nicety, so problems are ignored. */
export async function showTyping(channel: MetaChannel, conn: MetaConnection, to: { userId: string; messageId: string }) {
  if (conn.composio) return; // Composio has no tool for it
  const body =
    channel === "whatsapp"
      ? { messaging_product: "whatsapp", status: "read", message_id: to.messageId, typing_indicator: { type: "text" } }
      : { recipient: { id: to.userId }, sender_action: "typing_on" };
  await graph(channel, `${conn.accountId}/messages`, conn.accessToken, { method: "POST", body, timeoutMs: 5000 }).catch(() => undefined);
}
