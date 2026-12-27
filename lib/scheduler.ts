import { backupData, backupDue } from "./backup";
import { dueEmails, sendDueEmails } from "./booking/email";
import { checkComposio } from "./channels/composio-check";
import { checkDue } from "./channels/composio-pace";
import { refreshDue, refreshInstagram } from "./channels/connect";
import { handleInbound } from "./channels/inbound";
import { deliverReplies } from "./deliver";
import { campaignsDue, sendCampaignBatch } from "./email/campaigns";
import { inboxReady, syncInbox } from "./email/inbox";
import { runSequences, sequencesDue } from "./email/sequences";
import { chatLane, dueFlows, resumeFlow } from "./engine";
import { readDb, transact } from "./store";

// Runs "Wait / follow up" nodes when their time is up, sends booking emails (confirmations, reminders), and
// handles Instagram, Messenger and WhatsApp messages that were still waiting when the server restarted, and looks
// for new Instagram messages when the account is connected through Composio.
// Self-hosted (`npm start`): instrumentation.ts starts this loop once per server.
// Serverless hosting: call GET /api/cron every minute instead (e.g. a Vercel cron job).

const EVERY_MS = 15_000;
const INBOX_EVERY_MS = 60_000;
const g = globalThis as unknown as { __dmaichatInboxAt?: number };

/** Resumes every automation whose wait is over and sends due emails. Returns how many things happened. */
export async function tick(): Promise<number> {
  const now = Date.now();
  const iso = new Date(now).toISOString();
  // Cheap checks first, so idle ticks never rewrite the data file.
  const db = readDb();
  // Once a day: copy the data files to .data/backups (last 14 days kept).
  if (backupDue(now)) {
    try {
      backupData(now);
    } catch (err) {
      console.error("[backup]", err);
    }
  }
  const emails = dueEmails(db, iso).length > 0;
  // New customer emails, once a minute.
  const inbox = inboxReady(db) && now - (g.__dmaichatInboxAt ?? 0) >= INBOX_EVERY_MS;
  if (inbox) g.__dmaichatInboxAt = now;
  const campaigns = campaignsDue(db, now);
  const sequences = sequencesDue(db, now);
  const tokens = refreshDue(db, now);
  // Follow-ups and new messages run in their own chat's lane, so they wait for that chat only.
  const [inbound, ...resumed] = await Promise.all([newMessages(now), ...dueFlows(db, now).map((c) => followUp(c.id, chatLane(c), now))]);
  const chats = inbound + resumed.filter(Boolean).length;
  if (!emails && !inbox && !campaigns && !sequences && !tokens) return chats;
  return (
    chats +
    (await transact(
      async (db) =>
        (emails ? await sendDueEmails(db, iso) : 0) +
        (inbox ? await syncInbox(db).catch((err) => (console.error("[email inbox]", err), 0)) : 0) +
        (campaigns ? await sendCampaignBatch(db, now) : 0) +
        (sequences ? await runSequences(db, now) : 0) +
        (tokens ? await refreshInstagram(db, now) : 0),
    ))
  );
}

/** Instagram through Composio: looks for new messages when it's time. Then handles whatever is waiting, on any channel. */
async function newMessages(now: number) {
  if (checkDue(readDb(), now)) await checkComposio().catch((err) => console.error("[composio]", err));
  return readDb().inbound.length ? handleInbound() : 0;
}

/** Continues one chat after its Wait, and sends what it says. */
const followUp = (id: string, lane: string, now: number) =>
  transact(async (db) => {
    const convo = db.conversations.find((c) => c.id === id);
    if (!convo || !(await resumeFlow(db, convo, now))) return false;
    await deliverReplies(db, convo);
    return true;
  }, lane).catch((err) => (console.error("[follow-up]", err), false));

export function startScheduler() {
  const g = globalThis as unknown as { __dmaichatTimer?: ReturnType<typeof setInterval> };
  if (g.__dmaichatTimer) return;
  g.__dmaichatTimer = setInterval(() => {
    tick().catch((err) => console.error("[scheduler]", err));
  }, EVERY_MS);
}
