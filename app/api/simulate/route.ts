import { handleIncoming, type Incoming } from "@/lib/engine";
import { TRIGGER_CHANNELS } from "@/lib/flows";
import { markTested } from "@/lib/setup";
import { CHANNELS } from "@/lib/types";
import { invalidJson, readJson } from "@/lib/http";

/** Test console on the Channels page: pretend a customer commented or sent a DM. This one saves to the inbox, and bookings are marked as tests. */
export async function POST(req: Request) {
  const input = await readJson<Incoming>(req);
  if (!input) return invalidJson();
  if (!input.text?.trim() || !input.customer?.trim()) {
    return Response.json({ error: "Add a customer name and a message to send a test." }, { status: 400 });
  }
  markTested();
  // Only these fields: a test can never pretend to be a real Instagram, Messenger, WhatsApp or email chat.
  const { channel, trigger } = input;
  if (!CHANNELS.includes(channel) || !TRIGGER_CHANNELS[trigger]?.includes(channel)) return Response.json({ error: "Pick a channel and what the customer does." }, { status: 400 });
  const { convo, trace } = await handleIncoming({ channel, trigger, text: input.text.trim(), customer: input.customer.trim() }, { test: true });
  return Response.json({ ...convo, trace });
}
