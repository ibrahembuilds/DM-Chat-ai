import { sendDueEmails } from "../booking/email";
import { chatLane, matches, msg, processIncoming, takeOver } from "../engine";
import { withLock } from "../lock";
import { now, readDb, transact, updateDb } from "../store";
import type { Conversation, Db, InboundEvent, MetaConnection } from "../types";
import { CHANNEL_LABEL } from "../types";
import { deliverToMeta, showTyping, withList } from "./deliver";
import { graph } from "./graph";
import type { Receipt } from "./webhook";

// From webhook to reply. Meta wants an answer within seconds and an AI reply can take longer, so events are first
// saved in db.inbound, then handled: at once after the webhook answers, or by the scheduler after a restart.

const MAX_TRIES = 3;

/** Have we already got this message? Meta sends some events twice. */
const seen = (db: Db, ev: InboundEvent) =>
  db.inbound.some((e) => e.id === ev.id) || db.conversations.some((c) => c.external && c.channel === ev.channel && c.messages.some((m) => m.externalId === ev.id));

/** Saves new events and message receipts. Returns how many events are new. */
export function saveInbound(events: InboundEvent[], receipts: Receipt[]): number {
  if (!events.length && !receipts.length) return 0;
  return updateDb((db) => {
    let added = 0;
    for (const ev of events) {
      if (seen(db, ev)) continue;
      db.inbound.push(ev);
      added++;
    }
    for (const r of receipts) applyReceipt(db, r);
    return added;
  });
}

/** Marks a WhatsApp message as delivered, read or failed. */
function applyReceipt(db: Db, r: Receipt) {
  for (const c of db.conversations) {
    if (c.channel !== "whatsapp" || !c.external) continue;
    const m = c.messages.findLast((x) => x.externalId === r.messageId && x.author !== "customer");
    if (!m) continue;
    if (r.status === "failed") m.deliveryError = r.error;
    else if (m.receipt !== "read") m.receipt = r.status;
    return;
  }
}

const laneOf = (ev: InboundEvent) => chatLane({ channel: ev.channel, customer: ev.userId, external: { userId: ev.userId } });

/** Handles everything that's waiting. Customers side by side, each customer's messages in order. */
export async function handleInbound(): Promise<number> {
  const waiting = [...readDb().inbound].sort((a, b) => a.at.localeCompare(b.at));
  const results = await Promise.all(
    waiting.map((ev) =>
      transact(async (db) => {
        const mine = db.inbound.find((e) => e.id === ev.id);
        if (!mine) return false; // another run got to it first
        try {
          await handleEvent(db, mine);
        } catch (err) {
          console.error(`[${ev.channel}]`, err);
          mine.tries = (mine.tries ?? 0) + 1;
          if (mine.tries < MAX_TRIES) return false; // the scheduler tries again
        }
        db.inbound = db.inbound.filter((e) => e !== mine);
        return true;
      }, laneOf(ev)),
    ),
  );
  return results.filter(Boolean).length;
}

/** Did this app send it itself? Then it's not you answering from the Instagram or Messenger app. */
const isOurs = (convo: Conversation | undefined, ev: InboundEvent) => Boolean(convo?.external?.sent?.some((s) => s.id === ev.id || s.text.trim() === ev.text.trim()));

async function handleEvent(db: Db, ev: InboundEvent) {
  const conn = db.channels[ev.channel];
  if (!conn) return;
  const label = CHANNEL_LABEL[ev.channel];
  if (conn.accountId !== ev.accountId) {
    // Never answer from the wrong account.
    conn.error = `Messages are arriving for another ${label} account (ID ${ev.accountId}). Connect that account, or remove it from your Meta app.`;
    return;
  }
  conn.lastEventAt = now();
  conn.error = undefined;
  const convo = db.conversations.find((c) => c.channel === ev.channel && c.external && (c.external.userId === ev.userId || (ev.phone && c.external.phone === ev.phone)));
  if (convo?.messages.some((m) => m.externalId === ev.id)) return;
  if (convo) await withLock(`deliver:${convo.id}`, async () => {}); // let a message we're sending right now finish first

  if (ev.kind === "echo") {
    // You (or another tool) answered in the Instagram or Messenger app. Show it here, and keep the agent from talking over you.
    if (!convo || isOurs(convo, ev)) return;
    // The connection broke while we were sending, but it did arrive.
    const unsure = convo.messages.findLast((m) => m.deliveryError && !m.externalId && withList(m.text, m.options).trim() === ev.text.trim());
    if (unsure) {
      unsure.externalId = ev.id;
      unsure.deliveryError = undefined;
      return;
    }
    convo.messages.push(msg("you", ev.text, { externalId: ev.id, ...(ev.attachments ? { attachments: ev.attachments } : {}) }));
    takeOver(convo, `You replied from ${label}, so the agent stopped. Hand the chat back whenever you like.`);
    convo.unread = 0;
    convo.updatedAt = now();
    return;
  }

  // Most comments aren't meant for you ("so cute!"). Only the ones an automation listens for become a chat.
  if (ev.trigger === "comment" && !db.automations.some((a) => matches(a, "comment", ev.text, ev.channel))) return;
  if (ev.trigger === "comment" && ev.username && `@${ev.username}`.toLowerCase() === conn.name.toLowerCase()) return;

  // Messages can reach us late (through Composio, or after a restart). If you've answered by then, the agent stays out of it.
  // Times can be whole seconds, so in the same second the order they're saved in decides.
  const mine = db.inbound.findIndex((e) => e.id === ev.id);
  const answered = db.inbound.some((e, i) => e.kind === "echo" && e.channel === ev.channel && e.userId === ev.userId && (e.at > ev.at || (e.at === ev.at && i > mine)) && !isOurs(convo, e));
  const who = convo ? null : await whoIs(conn, ev);
  if (!answered && (ev.trigger === "dm" || ev.trigger === "story_reply") && convo?.status !== "needs_you" && db.settings.autopilot) void showTyping(ev.channel, conn, { userId: ev.userId, messageId: ev.id });

  const { convo: chat } = await processIncoming(
    db,
    {
      channel: ev.channel,
      trigger: ev.trigger,
      customer: convo?.customer ?? who!.display,
      text: ev.text,
      attachments: ev.attachments,
      answered,
      external: {
        userId: ev.userId,
        messageId: ev.id,
        at: ev.at,
        ...(ev.phone ? { phone: `+${ev.phone.replace(/^\+/, "")}` } : {}),
        ...(ev.commentId ? { commentId: ev.commentId } : {}),
        ...(who?.name ? { name: who.name } : {}),
        ...(who?.handle ? { handle: who.handle } : {}),
      },
    },
    { booking: { calendar: "live" } },
  );
  await deliverToMeta(db, chat);
  await sendDueEmails(db, now()).catch((err) => console.error("[booking emails]", err));
}

/** The customer's name and handle: from the event if it has them, otherwise from their profile. */
async function whoIs(conn: MetaConnection, ev: InboundEvent): Promise<{ display: string; name?: string; handle?: string }> {
  let { name, username } = ev;
  if (ev.channel !== "whatsapp" && !name && !username && !conn.composio) {
    try {
      const fields = ev.channel === "instagram" ? "name,username" : "first_name,last_name";
      const p = await graph<{ name?: string; username?: string; first_name?: string; last_name?: string }>(ev.channel, ev.userId, conn.accessToken, { query: { fields }, timeoutMs: 6000 });
      name = p.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || undefined;
      username = p.username;
    } catch {
      // Profiles need extra permissions. A chat without a name is better than no chat.
    }
  }
  const phone = ev.phone ? `+${ev.phone.replace(/^\+/, "")}` : undefined;
  const display = (ev.channel === "instagram" ? username || name : name || username || phone) ?? `${CHANNEL_LABEL[ev.channel]} user ${ev.userId.slice(-4)}`;
  return { display, name: name || undefined, handle: ev.channel === "whatsapp" ? phone : username };
}
