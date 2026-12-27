import { after, connection } from "next/server";
import { siteOrigin } from "@/lib/booking/server";
import { checkComposio, connectComposio } from "@/lib/channels/composio-check";
import { clampCalls } from "@/lib/channels/composio-pace";
import { connectAccount, publicChannels, subscribe, unsubscribe, type ConnectInput } from "@/lib/channels/connect";
import { handleInbound } from "@/lib/channels/inbound";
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

/**
 * Connect an account (checked with Meta or Composio first), or do one thing with a connected one:
 * "subscribe" asks Meta for its messages again; "check" looks for new messages through Composio now; "pace" changes
 * how many Composio calls a month that may cost.
 */
export async function POST(req: Request) {
  const body = await readJson<{ channel?: string; action?: string; via?: string; composioKey?: string; account?: string; monthlyCalls?: number } & Partial<ConnectInput>>(req);
  if (!body) return invalidJson();
  const { channel } = body;
  if (!isMetaChannel(channel)) return Response.json({ error: "Pick Instagram, Messenger or WhatsApp." }, { status: 400 });
  try {
    if (body.action === "subscribe") {
      const c = readDb().channels[channel];
      if (!c) return Response.json({ error: "Connect this account first." }, { status: 400 });
      const result = await subscribe(channel, c);
      updateDb((db) => void (db.channels[channel] && Object.assign(db.channels[channel], { subscribeError: undefined, ...result })));
    } else if (body.action === "check" || body.action === "pace") {
      if (!readDb().channels[channel]?.composio) return Response.json({ error: "Connect this account through Composio first." }, { status: 400 });
      if (body.action === "check") {
        const { found, problem } = await checkComposio();
        // Answering can take a while (AI), so that happens after this page has its answer.
        if (found) after(() => handleInbound().catch((err) => console.error("[composio]", err)));
        return problem ? Response.json({ error: problem }, { status: 502 }) : Response.json({ ...view(req), found });
      }
      updateDb((db) => {
        const link = db.channels[channel]?.composio;
        if (link) link.monthlyCalls = clampCalls(body.monthlyCalls);
      });
    } else if (body.via === "composio") {
      if (channel !== "instagram") return Response.json({ error: "Only Instagram can be connected through Composio." }, { status: 400 });
      const result = await connectComposio({ key: text(body.composioKey), account: text(body.account), monthlyCalls: body.monthlyCalls });
      if ("choose" in result) return Response.json({ ...view(req), choose: result.choose });
      updateDb((db) => void (db.channels.instagram = result.connection));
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
