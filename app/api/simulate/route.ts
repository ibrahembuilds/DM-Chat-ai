import { handleIncoming, type Incoming } from "@/lib/engine";
import { markTested } from "@/lib/setup";
import { invalidJson, readJson } from "@/lib/http";

/** Test console on the Channels page: pretend a customer commented or sent a DM. This one saves to the inbox, and bookings are marked as tests. */
export async function POST(req: Request) {
  const input = await readJson<Incoming>(req);
  if (!input) return invalidJson();
  if (!input.text?.trim() || !input.customer?.trim()) {
    return Response.json({ error: "Add a customer name and a message to send a test." }, { status: 400 });
  }
  markTested();
  const { convo, trace } = await handleIncoming({ ...input, text: input.text.trim(), customer: input.customer.trim() }, { test: true });
  return Response.json({ ...convo, trace });
}
