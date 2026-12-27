import type { ComposioLink, Db } from "../types";

// How often to look for new messages through Composio. Every look is one call from the owner's monthly Composio plan
// (10,000 on the free one), so looks are spread over the day: seldom while it's quiet, often while someone is chatting.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
/** However few calls are left today, never leave a customer waiting longer than this. */
const LONGEST = 30 * MINUTE;

/** Leaves part of the free plan for whatever else the owner uses Composio for. */
export const DEFAULT_MONTHLY_CALLS = 8000;
export const MONTHLY_CALLS = { min: 1000, max: 1_000_000 };

export const clampCalls = (n: unknown) =>
  Number.isFinite(Number(n)) && Number(n) > 0 ? Math.min(MONTHLY_CALLS.max, Math.max(MONTHLY_CALLS.min, Math.round(Number(n)))) : DEFAULT_MONTHLY_CALLS;

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
export const callsToday = (c: ComposioLink, t = Date.now()) => (c.day === dayOf(t) ? c.calls : 0);

/** The wait between looks while nobody is chatting. */
function quietWait(c: ComposioLink, t: number) {
  // A plan's month can start on any date, so the budget is kept per day: today's remaining calls over today's remaining time.
  const left = Math.max(c.monthlyCalls / 31 - callsToday(c, t), 1);
  const even = (DAY - (t % DAY)) / left;
  return { even, wait: Math.min(LONGEST, Math.max(MINUTE, even * 1.25)) }; // what's left over is for busy chats and replies
}

/**
 * The wait between looks right now: short right after a message, then longer the longer it's quiet. Busy chats may use
 * calls three times as fast as an even spread, not more: with less brake, one busy morning would use up the day.
 */
export function checkEvery(c: ComposioLink, t = Date.now()): number {
  const quiet = quietWait(c, t);
  const busy = Math.max(30 * SECOND, quiet.even / 3, (t - Date.parse(c.activeAt)) / 4);
  return Math.min(quiet.wait, busy);
}

/** For the Channels page: "looks every N minutes when it's quiet". */
export const quietMinutes = (c: ComposioLink, t = Date.now()) => Math.max(1, Math.round(quietWait(c, t).wait / MINUTE));

export function checkDue(db: Db, t = Date.now()): boolean {
  const c = db.channels.instagram?.composio;
  return Boolean(c && (!c.checkedAt || t - Date.parse(c.checkedAt) >= checkEvery(c, t)));
}

/** Counts calls toward today's share, and notes when a message came in or went out. */
export function countCalls(c: ComposioLink, n: number, active = false) {
  const t = Date.now();
  c.calls = callsToday(c, t) + n;
  c.day = dayOf(t);
  if (active) c.activeAt = new Date(t).toISOString();
}
