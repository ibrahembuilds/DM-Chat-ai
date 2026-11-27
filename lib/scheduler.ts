import { backupData, backupDue } from "./backup";
import { dueEmails, sendDueEmails } from "./booking/email";
import { campaignsDue, sendCampaignBatch } from "./email/campaigns";
import { inboxReady, syncInbox } from "./email/inbox";
import { runSequences, sequencesDue } from "./email/sequences";
import { resumeDueFlows } from "./engine";
import { readDb, transact } from "./store";

// Runs "Wait / follow up" nodes when their time is up, and sends booking emails (confirmations, reminders).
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
  const flows = db.conversations.some((c) => c.flow?.resumeAt && Date.parse(c.flow.resumeAt) <= now);
  const emails = dueEmails(db, iso).length > 0;
  // New customer emails, once a minute.
  const inbox = inboxReady(db) && now - (g.__dmaichatInboxAt ?? 0) >= INBOX_EVERY_MS;
  if (inbox) g.__dmaichatInboxAt = now;
  const campaigns = campaignsDue(db, now);
  const sequences = sequencesDue(db, now);
  if (!flows && !emails && !inbox && !campaigns && !sequences) return 0;
  return transact(
    async (db) =>
      (flows ? await resumeDueFlows(db, now) : 0) +
      (emails ? await sendDueEmails(db, iso) : 0) +
      (inbox ? await syncInbox(db).catch((err) => (console.error("[email inbox]", err), 0)) : 0) +
      (campaigns ? await sendCampaignBatch(db, now) : 0) +
      (sequences ? await runSequences(db, now) : 0),
  );
}

export function startScheduler() {
  const g = globalThis as unknown as { __dmaichatTimer?: ReturnType<typeof setInterval> };
  if (g.__dmaichatTimer) return;
  g.__dmaichatTimer = setInterval(() => {
    tick().catch((err) => console.error("[scheduler]", err));
  }, EVERY_MS);
}
