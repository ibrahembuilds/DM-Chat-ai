import type { ChannelsConfig, Db, MetaChannel, MetaConnection } from "../types";
import { META_CHANNELS } from "../types";
import { callsToday, quietMinutes } from "./composio-pace";
import { graph, MetaError, secretProof } from "./graph";

// Connecting an Instagram account, a Facebook Page or a WhatsApp number: checks the token and the app secret with
// Meta, reads the account's name, and asks Meta to send us its messages.

const DAY = 24 * 60 * 60_000;

export interface ConnectInput {
  accessToken: string;
  appSecret: string;
  /** Instagram only: the second secret, shown under "API setup with Instagram business login". */
  instagramSecret?: string;
  /** WhatsApp only: Phone number ID and WhatsApp Business Account ID, from the Meta app. */
  phoneNumberId?: string;
  businessId?: string;
}

/** What Meta should send us. Instagram includes your own replies ("echoes") in `messages`. */
const FIELDS: Record<Exclude<MetaChannel, "whatsapp">, string> = {
  instagram: "messages,messaging_postbacks,comments",
  messenger: "messages,messaging_postbacks,message_echoes,feed",
};

/** Whose account is this? Also proves the token works and, for Pages and WhatsApp, that the app secret is right. */
async function identify(channel: MetaChannel, i: ConnectInput): Promise<{ accountId: string; name: string }> {
  if (channel === "instagram") {
    // Meta's docs show both a plain object and { data: [ … ] } here.
    type Me = { user_id?: string | number; username?: string };
    const r = await graph<Me & { data?: Me[] }>("instagram", "me", i.accessToken, { query: { fields: "user_id,username" } });
    const me = r.data?.[0] ?? r;
    if (!me.user_id) throw new MetaError("Meta accepted the token but didn't say which Instagram account it's for. Generate a new one under “Instagram → API setup with Instagram login”.");
    return { accountId: String(me.user_id), name: me.username ? `@${me.username}` : String(me.user_id) };
  }
  const query = secretProof(i.accessToken, i.appSecret);
  try {
    if (channel === "messenger") {
      const r = await graph<{ id: string; name?: string }>("messenger", "me", i.accessToken, { query: { fields: "id,name", ...query } });
      return { accountId: r.id, name: r.name ?? "Facebook Page" };
    }
    const r = await graph<{ verified_name?: string; display_phone_number?: string }>("whatsapp", i.phoneNumberId!, i.accessToken, { query: { fields: "verified_name,display_phone_number", ...query } });
    return { accountId: i.phoneNumberId!, name: [r.verified_name, r.display_phone_number].filter(Boolean).join(" · ") || "WhatsApp" };
  } catch (err) {
    if (err instanceof MetaError && /appsecret_proof/i.test(err.message)) {
      throw new MetaError("This app secret belongs to a different Meta app than the access token. Copy it from App settings → Basic of the same app.");
    }
    throw err;
  }
}

/** Asks Meta to send this account's messages to our webhook. */
export async function subscribe(channel: MetaChannel, c: Pick<MetaConnection, "accountId" | "businessId" | "accessToken">): Promise<{ subscribed: boolean; subscribeError?: string }> {
  try {
    const path = channel === "whatsapp" ? `${c.businessId}/subscribed_apps` : `${c.accountId}/subscribed_apps`;
    await graph(channel, path, c.accessToken, { method: "POST", ...(channel === "whatsapp" ? {} : { query: { subscribed_fields: FIELDS[channel] } }) });
    return { subscribed: true };
  } catch (err) {
    return { subscribed: false, subscribeError: err instanceof Error ? err.message : String(err) };
  }
}

export async function connectAccount(channel: MetaChannel, input: ConnectInput, now = Date.now()): Promise<MetaConnection> {
  const i: ConnectInput = { accessToken: input.accessToken.trim(), appSecret: input.appSecret.trim(), instagramSecret: input.instagramSecret?.trim(), phoneNumberId: input.phoneNumberId?.trim(), businessId: input.businessId?.trim() };
  if (!i.accessToken) throw new MetaError("Paste the access token from your Meta app.");
  if (!/^[0-9a-f]{32}$/i.test(i.appSecret)) throw new MetaError("The app secret is 32 letters and numbers. Copy it from App settings → Basic (click “Show”).");
  if (channel === "instagram" && i.instagramSecret && !/^[0-9a-f]{32}$/i.test(i.instagramSecret)) throw new MetaError("The Instagram app secret is 32 letters and numbers. Copy it again, or leave it empty.");
  if (channel === "whatsapp" && !/^\d{6,25}$/.test(i.phoneNumberId ?? "")) throw new MetaError("Add the Phone number ID. It's a long number in WhatsApp → API setup, not the phone number itself.");
  if (channel === "whatsapp" && !/^\d{6,25}$/.test(i.businessId ?? "")) throw new MetaError("Add the WhatsApp Business Account ID. It's a long number in WhatsApp → API setup.");
  const who = await identify(channel, i);
  const c: MetaConnection = {
    accessToken: i.accessToken,
    appSecret: i.appSecret,
    ...who,
    ...(channel === "instagram" && i.instagramSecret ? { instagramSecret: i.instagramSecret } : {}),
    ...(i.businessId ? { businessId: i.businessId } : {}),
    connectedAt: new Date(now).toISOString(),
    subscribed: false,
    // Instagram tokens last 60 days and can be renewed once they're a day old.
    ...(channel === "instagram" ? { refreshAt: new Date(now + 1.1 * DAY).toISOString() } : {}),
  };
  return Object.assign(c, await subscribe(channel, c));
}

/** Is it time to renew the Instagram token? */
export const refreshDue = (db: Db, now = Date.now()) => Boolean(db.channels.instagram?.refreshAt && Date.parse(db.channels.instagram.refreshAt) <= now);

/** Renews the Instagram token well before its 60 days are up, so the connection never lapses while the app runs. */
export async function refreshInstagram(db: Db, now = Date.now()) {
  const c = db.channels.instagram;
  if (!c || !refreshDue(db, now)) return 0;
  try {
    // This one call reads the token from the address, not from a header.
    const r = await graph<{ access_token: string; expires_in: number }>("instagram", "/refresh_access_token", c.accessToken, { query: { grant_type: "ig_refresh_token", access_token: c.accessToken } });
    c.accessToken = r.access_token;
    c.expiresAt = new Date(now + r.expires_in * 1000).toISOString();
    c.refreshAt = new Date(now + Math.max(r.expires_in * 500, DAY)).toISOString(); // halfway
    return 1;
  } catch (err) {
    c.refreshAt = new Date(now + DAY / 4).toISOString();
    if (err instanceof MetaError && err.tokenDead) {
      c.error = err.message;
      c.refreshAt = undefined;
    }
    return 0;
  }
}

/** Stops Meta from sending us this account's messages. The owner is disconnecting, so problems don't matter. */
export async function unsubscribe(channel: MetaChannel, c: MetaConnection) {
  if (c.composio) return; // nothing to undo: we just stop looking
  await graph(channel, `${channel === "whatsapp" ? c.businessId : c.accountId}/subscribed_apps`, c.accessToken, { method: "DELETE", timeoutMs: 6000 }).catch(() => undefined);
}

/** Every app secret we know, to check webhooks with. */
export const appSecrets = (c: ChannelsConfig) => [...new Set(META_CHANNELS.flatMap((ch) => [c[ch]?.appSecret, c[ch]?.instagramSecret]).filter((s): s is string => Boolean(s)))];

// Webhooks with a wrong signature are refused. Remembered (in memory only) so the Channels page can say
// "check your app secret" instead of leaving you to wonder why nothing arrives.
const g = globalThis as unknown as { __dmaichatRefusedAt?: number };
export const noteRefused = () => void (g.__dmaichatRefusedAt = Date.now());

/** What the browser may see: names and status, never tokens or secrets. */
export function publicChannels(db: Db, origin: string) {
  const view = (channel: MetaChannel) => {
    const c = db.channels[channel];
    if (!c) return null;
    const { name, accountId, connectedAt, subscribed, subscribeError, expiresAt, lastEventAt, error } = c;
    return {
      name,
      accountId,
      connectedAt,
      subscribed,
      subscribeError: subscribeError ?? null,
      expiresAt: expiresAt ?? null,
      lastEventAt: lastEventAt ?? null,
      error: error ?? null,
      tokenHint: `••••${(c.composio?.key ?? c.accessToken).slice(-4)}`,
      /** Connected through Composio: how often we look for messages, and what that costs. Never the key. */
      composio: c.composio ? { monthlyCalls: c.composio.monthlyCalls, callsToday: callsToday(c.composio), quietMinutes: quietMinutes(c.composio), okAt: c.composio.okAt } : null,
    };
  };
  const refused = g.__dmaichatRefusedAt;
  return {
    webhookUrl: `${origin}/api/webhooks/meta`,
    /** Meta only calls public https addresses. */
    reachable: /^https:\/\//.test(origin) && !/^https:\/\/(localhost|127\.|10\.|192\.168\.|\[?::1)/.test(origin),
    verifyToken: db.channels.verifyToken,
    verifiedAt: db.channels.verifiedAt ?? null,
    refusedAt: refused ? new Date(refused).toISOString() : null,
    instagram: view("instagram"),
    messenger: view("messenger"),
    whatsapp: view("whatsapp"),
  };
}
export type PublicChannels = ReturnType<typeof publicChannels>;
export type PublicConnection = NonNullable<PublicChannels["instagram"]>;

