import crypto from "node:crypto";
import { vi } from "vitest";
import { updateDb } from "@/lib/store";
import type { MetaChannel, MetaConnection } from "@/lib/types";

export const SECRET = "0123456789abcdef0123456789abcdef";
export const ACCOUNT: Record<MetaChannel, string> = { instagram: "17841400000000001", messenger: "100000000000001", whatsapp: "106540352242922" };

export const connectionFor = (channel: MetaChannel, over: Partial<MetaConnection> = {}): MetaConnection => ({
  accountId: ACCOUNT[channel],
  name: channel === "instagram" ? "@bright.coaching" : "Bright Coaching",
  accessToken: "secret-token-1234",
  appSecret: SECRET,
  connectedAt: new Date().toISOString(),
  subscribed: true,
  ...(channel === "whatsapp" ? { businessId: "102290129340398" } : {}),
  ...over,
});

export const connect = (channel: MetaChannel, over: Partial<MetaConnection> = {}) => updateDb((db) => void (db.channels[channel] = connectionFor(channel, over)));

export const sign = (body: string, secret = SECRET) => `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;

export interface Call {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

/** Stands in for Meta: records every call, and answers sends with a new message id. `answer` can override a call. */
export function fakeMeta(answer: (c: Call) => { status?: number; json: unknown } | undefined = () => undefined) {
  const calls: Call[] = [];
  let n = 0;
  vi.stubGlobal("fetch", async (input: URL | string, init: RequestInit = {}) => {
    const call: Call = { url: String(input), method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : {} };
    calls.push(call);
    const custom = answer(call);
    if (custom) return Response.json(custom.json, { status: custom.status ?? 200 });
    if (!call.url.includes("/messages") || call.body.sender_action || call.body.status === "read") return Response.json({ success: true });
    return Response.json(call.url.includes(ACCOUNT.whatsapp) ? { messages: [{ id: `out-${++n}` }] } : { recipient_id: (call.body.recipient as { id?: string })?.id ?? "igsid-from-comment", message_id: `out-${++n}` });
  });
  /** Only real messages: not "typing…" and not profile lookups. */
  const sent = () => calls.filter((c) => c.url.endsWith("/messages") && c.method === "POST" && !c.body.sender_action && c.body.status !== "read");
  return { calls, sent };
}

export const igMessage = (text: string, over: Record<string, unknown> = {}, from = "900000001") => ({
  object: "instagram",
  entry: [{ id: ACCOUNT.instagram, time: Date.now(), messaging: [{ sender: { id: from }, recipient: { id: ACCOUNT.instagram }, timestamp: Date.now(), message: { mid: `mid-${Math.random()}`, text, ...over } }] }],
});

export const igComment = (text: string, id = `c-${Math.random()}`) => ({
  object: "instagram",
  entry: [{ id: ACCOUNT.instagram, time: Math.floor(Date.now() / 1000), changes: [{ field: "comments", value: { id, text, from: { id: "900000002", username: "sam.runs" }, media: { id: "m1" } } }] }],
});

export const waMessage = (message: Record<string, unknown>, value: Record<string, unknown> = {}) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "102290129340398",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550783881", phone_number_id: ACCOUNT.whatsapp },
            contacts: [{ profile: { name: "Sheena Nelson" }, wa_id: "16505551234" }],
            messages: [{ from: "16505551234", id: `wamid.${Math.random()}`, timestamp: String(Math.floor(Date.now() / 1000)), ...message }],
            ...value,
          },
        },
      ],
    },
  ],
});
