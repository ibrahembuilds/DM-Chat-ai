import { after, connection } from "next/server";
import { appSecrets, noteRefused } from "@/lib/channels/connect";
import { handleInbound, saveInbound } from "@/lib/channels/inbound";
import { parseWebhook, verifySignature } from "@/lib/channels/webhook";
import { now, readDb, updateDb } from "@/lib/store";

// The one address Meta calls for Instagram, Messenger and WhatsApp. Public (see isPublicPath in lib/auth.ts), so
// everything here is checked: GET needs our verify token, POST needs a signature made with your app secret.

const MAX_BYTES = 5_000_000;

/** Meta checks that this address is yours when you save it in the Meta app: send its challenge back. */
export async function GET(req: Request) {
  await connection();
  const q = new URL(req.url).searchParams;
  const mine = readDb().channels.verifyToken;
  if (q.get("hub.mode") !== "subscribe" || q.get("hub.verify_token") !== mine) return new Response("Wrong verify token", { status: 403 });
  updateDb((db) => void (db.channels.verifiedAt = now()));
  return new Response(q.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

/** Messages, comments and delivery reports. Saves them, answers Meta right away, then replies to the customer. */
export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response("Too large", { status: 413 });
  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length > MAX_BYTES) return new Response("Too large", { status: 413 });
  const secrets = appSecrets(readDb().channels);
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), secrets)) {
    if (secrets.length) noteRefused();
    return new Response("Wrong signature", { status: 403 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    return new Response("Not JSON", { status: 400 });
  }
  const { events, receipts } = parseWebhook(payload);
  if (saveInbound(events, receipts) > 0) after(() => handleInbound().catch((err) => console.error("[webhook]", err)));
  return new Response("OK");
}
