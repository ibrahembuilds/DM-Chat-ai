import { withLock } from "../lock";
import { now, updateDb } from "../store";
import type { Attachment, Db, InboundEvent, MetaConnection } from "../types";
import { identify, instagramAccounts, list, obj, olderMessages, PER_CHAT, recentChats, str, timeOf, type ComposioAccount } from "./composio";
import { clampCalls, countCalls } from "./composio-pace";
import { MetaError } from "./graph";
import { saveInbound } from "./inbound";
import { attachmentText } from "./webhook";

// Connecting an Instagram account through Composio, and looking for its new messages: Composio can't tell us when a
// customer writes. The scheduler looks as often as composio-pace.ts says; what it finds goes the same way as a
// webhook's events (saveInbound → handleInbound).

const MAX_PAGES = 10;
const KEEP_SEEN = 400;

/** Checks the key, picks the account, and makes the connection. With several accounts it asks which one instead. */
export async function connectComposio(input: { key: string; account?: string; monthlyCalls?: number }): Promise<{ connection: MetaConnection } | { choose: ComposioAccount[] }> {
  const key = input.key.trim();
  if (!key) throw new MetaError("Paste your Composio consumer key.");
  if (/^u?ak_/.test(key)) throw new MetaError("That's a developer key (it starts with “ak_” or “uak_”). This needs your consumer key, which Composio shows where you set up AI clients.");
  if (/\s/.test(key)) throw new MetaError("The key has a space or line break in it. Copy it again.");
  const accounts = await instagramAccounts(key);
  if (!accounts.length) throw new MetaError("The key works, but Instagram isn't connected in this Composio account. Connect it there first, then try again.");
  const picked = accounts.find((a) => a.id === input.account) ?? (accounts.length === 1 ? accounts[0] : undefined);
  if (!picked) return { choose: accounts };
  const who = await identify({ key, account: picked.id });
  const at = now();
  return {
    connection: {
      accessToken: "",
      appSecret: "",
      ...who,
      connectedAt: at,
      subscribed: true,
      composio: { key, account: picked.id, monthlyCalls: clampCalls(input.monthlyCalls), day: at.slice(0, 10), calls: 2, okAt: at, activeAt: at, seen: [], fails: 0 },
    },
  };
}

const https = (v: unknown) => (/^https:\/\//.test(str(v)) ? { url: str(v, 2000) } : {});

function attachmentsOf(m: Record<string, unknown>): Attachment[] {
  const files = list(obj(m.attachments).data).map((a): Attachment => {
    if (a.image_data) return { kind: "photo", ...https(obj(a.image_data).url) };
    if (a.video_data) return { kind: "video", ...https(obj(a.video_data).url) };
    return { kind: str(a.mime_type).startsWith("audio/") ? "audio" : "file", ...https(a.file_url) };
  });
  return [...files, ...list(obj(m.shares).data).map((s): Attachment => ({ kind: "post", ...https(s.link) }))];
}

/** One Instagram message as an event, or null if it's from before we connected or we already have it. */
function toEvent(m: Record<string, unknown>, conn: MetaConnection, known: Set<string>): InboundEvent | null {
  const id = str(m.id, 500);
  const at = timeOf(m.created_time);
  // Instagram's times have no milliseconds, so compare whole seconds.
  if (!id || known.has(id) || !(at >= Math.floor(Date.parse(conn.connectedAt) / 1000) * 1000)) return null;
  const from = obj(m.from);
  const echo = str(from.id) === conn.accountId;
  const person = echo ? (list(obj(m.to).data)[0] ?? {}) : from;
  const userId = str(person.id, 100);
  if (!userId || userId === conn.accountId) return null;
  const story = obj(m.story);
  const attachments = [...attachmentsOf(m), ...(story.mention ? [{ kind: "story" as const, ...https(obj(story.mention).link) }] : [])];
  const username = str(person.username, 100);
  return {
    id,
    channel: "instagram",
    accountId: conn.accountId,
    kind: echo ? "echo" : "message",
    trigger: story.mention ? "mention" : story.reply_to ? "story_reply" : "dm",
    userId,
    ...(username ? { username } : {}),
    text: str(m.message) || attachmentText(attachments) || "[Something Instagram can't show here]",
    ...(attachments.length ? { attachments } : {}),
    at: new Date(Math.min(at, Date.now())).toISOString(),
  };
}

/** People often send one thought as three messages. What came in since the last look gets one answer, not three. */
function mergeBursts(events: InboundEvent[]): InboundEvent[] {
  const out: InboundEvent[] = [];
  for (const ev of events) {
    const last = out.at(-1);
    if (last && last.kind === "message" && ev.kind === "message" && last.trigger === "dm" && ev.trigger === "dm") {
      const attachments = [...(last.attachments ?? []), ...(ev.attachments ?? [])];
      out[out.length - 1] = { ...ev, text: `${last.text}\n${ev.text}`, ...(attachments.length ? { attachments } : {}) };
    } else out.push(ev);
  }
  return out;
}

/** Everything we already have or sent ourselves, so it isn't taken for something new. */
function knownIds(db: Db, conn: MetaConnection) {
  const ids = new Set([...conn.composio!.seen, ...db.inbound.map((e) => e.id)]);
  for (const c of db.conversations) {
    if (c.channel !== "instagram" || !c.external) continue;
    for (const m of c.messages) if (m.externalId) ids.add(m.externalId);
    for (const s of c.external.sent ?? []) ids.add(s.id);
  }
  return ids;
}

/** Looks for new messages and saves them for handleInbound(). Says how many are new, and what went wrong if it couldn't look. */
export const checkComposio = () => withLock("composio-check", check);

async function check(): Promise<{ found: number; problem?: string }> {
  const started = updateDb((db) => {
    const conn = db.channels.instagram;
    if (!conn?.composio) return null;
    conn.composio.checkedAt = now();
    return structuredClone({ conn, known: [...knownIds(db, conn)] });
  });
  if (!started) return { found: 0 };
  const { conn } = started;
  const startedAt = now();
  const link = conn.composio!;
  const known = new Set(started.known);
  let calls = 0;
  let problem: unknown;
  const events: InboundEvent[] = [];
  const taken: string[] = [];
  try {
    // Chats come newest first. Ones that haven't changed since the last good look (give or take two minutes) hold nothing new.
    const since = Date.parse(link.okAt) - 2 * 60_000;
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      calls++;
      const { chats, after } = await recentChats(link, cursor);
      for (const chat of chats) {
        const fresh = chat.messages.map((m) => toEvent(m, conn, known)).filter((e) => e !== null);
        if (fresh.length >= PER_CHAT && fresh.length === chat.messages.length && chat.more) {
          calls++;
          fresh.push(...(await olderMessages(link, chat.id, chat.more)).map((m) => toEvent(m, conn, known)).filter((e) => e !== null));
        }
        taken.push(...fresh.map((e) => e.id));
        // Newest first, and times are whole seconds: turn the list around, so two messages in one second keep their order.
        events.push(...mergeBursts(fresh.reverse().sort((a, b) => a.at.localeCompare(b.at))));
      }
      if (!after || !(chats.at(-1)!.updatedAt >= since)) break;
      cursor = after;
    }
  } catch (err) {
    problem = err;
  }
  const current = updateDb((db) => {
    const c = db.channels.instagram;
    if (!c?.composio || c.connectedAt !== conn.connectedAt) return false; // disconnected or replaced meanwhile
    countCalls(c.composio, calls, events.some((e) => e.kind === "message"));
    c.composio.seen = [...c.composio.seen, ...taken].slice(-KEEP_SEEN);
    if (!problem) {
      c.composio.okAt = startedAt;
      c.composio.fails = 0;
      c.error = undefined;
    } else {
      // One hiccup isn't worth an alarm. A refused key or a lost login is.
      c.composio.fails++;
      if (c.composio.fails >= 3 || (problem instanceof MetaError && problem.tokenDead)) c.error = problem instanceof Error ? problem.message : String(problem);
    }
    return true;
  });
  if (!current) return { found: 0 };
  return { found: saveInbound(events, []), ...(problem ? { problem: problem instanceof Error ? problem.message : String(problem) } : {}) };
}
