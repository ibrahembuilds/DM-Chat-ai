import { connection } from "next/server";
import { siteOrigin } from "@/lib/booking/server";
import { connectAccount, publicChannels, subscribe, unsubscribe, type ConnectInput } from "@/lib/channels/connect";
import { invalidJson, readJson } from "@/lib/http";
import { readDb, updateDb } from "@/lib/store";
import { META_CHANNELS, type MetaChannel } from "@/lib/types";

// Instagram, Messenger and WhatsApp connections. Tokens and secrets are written here and never sent back.

const isMetaChannel = (c: unknown): c is MetaChannel => META_CHANNELS.includes(c as MetaChannel);
const view = (req: Request) => {
  const db = readDb();
  return publicChannels(db, siteOrigin(db, req));
};
const text = (v: unknown) => (typeof v === "string" ? v : "");

export async function GET(req: Request) {
  await connection();
  return Response.json(view(req));
}

/** Connect an account (checked with Meta first), or `{ action: "subscribe" }` to ask Meta for its messages again. */
export async function POST(req: Request) {
  const body = await readJson<{ channel?: string; action?: string } & Partial<ConnectInput>>(req);
  if (!body) return invalidJson();
  const { channel } = body;
  if (!isMetaChannel(channel)) return Response.json({ error: "Pick Instagram, Messenger or WhatsApp." }, { status: 400 });
  try {
    if (body.action === "subscribe") {
      const c = readDb().channels[channel];
      if (!c) return Response.json({ error: "Connect this account first." }, { status: 400 });
      const result = await subscribe(channel, c);
      updateDb((db) => void (db.channels[channel] && Object.assign(db.channels[channel], { subscribeError: undefined, ...result })));
    } else {
      const connected = await connectAccount(channel, {
        accessToken: text(body.accessToken),
        appSecret: text(body.appSecret),
        instagramSecret: text(body.instagramSecret),
        phoneNumberId: text(body.phoneNumberId),
        businessId: text(body.businessId),
      });
      updateDb((db) => void (db.channels[channel] = connected));
    }
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
  return Response.json(view(req));
}

export async function DELETE(req: Request) {
  const channel = new URL(req.url).searchParams.get("channel");
  if (!isMetaChannel(channel)) return Response.json({ error: "Pick Instagram, Messenger or WhatsApp." }, { status: 400 });
  const c = readDb().channels[channel];
  updateDb((db) => {
    db.channels[channel] = null;
    db.inbound = db.inbound.filter((e) => e.channel !== channel);
  });
  if (c) await unsubscribe(channel, c);
  return Response.json(view(req));
}
