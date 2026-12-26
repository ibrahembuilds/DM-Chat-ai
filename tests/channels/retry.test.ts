import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/conversations/[id]/route";
import { handleInbound, saveInbound } from "@/lib/channels/inbound";
import { parseWebhook } from "@/lib/channels/webhook";
import { readDb } from "@/lib/store";
import { useTempDataDir } from "../knowledge/helpers";
import { connect, fakeMeta, waMessage } from "./helpers";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));

beforeEach(() => {
  useTempDataDir();
  connect("whatsapp");
});
afterEach(() => vi.unstubAllGlobals());

const receive = async (payload: unknown) => {
  const { events, receipts } = parseWebhook(payload);
  saveInbound(events, receipts);
  await handleInbound();
};
const chat = () => readDb().conversations.find((c) => c.external)!;
const post = (json: object) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(json) }), { params: Promise.resolve({ id: chat().id }) });

it("“Try again” really sends a message WhatsApp failed to deliver, and never one that arrived", async () => {
  const meta = fakeMeta();
  await receive(waMessage({ type: "text", text: { body: "hi" } }));
  await post({ action: "send", text: "Hello from me" });
  const mine = () => chat().messages.findLast((m) => m.author === "you")!;
  const times = () => meta.sent().filter((c) => (c.body.text as { body?: string })?.body === "Hello from me").length;
  expect(times()).toBe(1);

  // Sent fine: nothing to retry.
  await post({ action: "retry", messageId: mine().id });
  expect(times()).toBe(1);

  // WhatsApp took it, then reported that it couldn't deliver it.
  const failedId = mine().externalId;
  await receive(waMessage({}, { messages: undefined, statuses: [{ id: failedId, status: "failed", errors: [{ code: 131026 }] }] }));
  expect(mine().deliveryError).toBeTruthy();

  await Promise.all([post({ action: "retry", messageId: mine().id }), post({ action: "retry", messageId: mine().id })]);
  expect(times()).toBe(2);
  expect(mine().deliveryError).toBeUndefined();
  expect(mine().externalId).not.toBe(failedId);
});
