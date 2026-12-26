import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleInbound, saveInbound } from "@/lib/channels/inbound";
import { parseWebhook } from "@/lib/channels/webhook";
import { newStep } from "@/lib/flows";
import { readDb, updateDb } from "@/lib/store";
import type { Automation, Step } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";
import { ACCOUNT, connect, fakeMeta, igComment, igMessage, waMessage } from "./helpers";

const flow = (over: Partial<Automation>, ...steps: Step[]): Automation => ({
  id: "a1",
  name: "Test",
  enabled: true,
  trigger: "dm",
  keywords: [],
  steps,
  edges: steps.map((s, i) => ({ id: `e${i}`, from: i ? steps[i - 1].id : "trigger", handle: "out", to: s.id })),
  layout: {},
  fired: 0,
  ...over,
});
const say = (text: string) => ({ ...newStep("message"), text }) as Step;

/** What the webhook route does: save, then handle. */
async function receive(payload: unknown) {
  const { events, receipts } = parseWebhook(payload);
  const added = saveInbound(events, receipts);
  await handleInbound();
  return added;
}
const realChats = () => readDb().conversations.filter((c) => c.external);

beforeEach(() => {
  useTempDataDir();
  connect("instagram");
  connect("whatsapp");
  updateDb((db) => void (db.automations = []));
});
afterEach(() => vi.unstubAllGlobals());

describe("who answers when no automation matches", () => {
  it("never sends demo replies to a real customer: without an AI the chat goes to you", async () => {
    const meta = fakeMeta();
    await receive(igMessage("How much is it?"));
    expect(meta.sent()).toHaveLength(0);
    expect(realChats()[0]).toMatchObject({ status: "needs_you", unread: 1 });
    expect(realChats()[0].messages.at(-1)!.text).toMatch(/has no AI connected/);
  });

  it("sends the answer of an agent that has one", async () => {
    const meta = fakeMeta((c) => (c.url.startsWith("https://agent.test") ? { json: { reply: "It's $49 a month." } } : undefined));
    updateDb((db) => {
      db.providers = [{ id: "own", kind: "webhook", name: "My own agent", apiKey: "", baseURL: "https://agent.test/hook" }];
      for (const a of db.agents) Object.assign(a, { providerId: "own", model: "webhook" });
    });
    await receive(igMessage("How much is it?"));
    expect(meta.sent().map((c) => c.body.message)).toMatchObject([{ text: "It's $49 a month." }]);
    expect(realChats()[0].status).toBe("agent");
  });
});

describe("a message from Instagram", () => {
  it("starts a chat, runs the automation and sends the reply to that person", async () => {
    const meta = fakeMeta((c) => (c.url.includes("/900000001") ? { json: { name: "Maya Lopez", username: "maya.fit" } } : undefined));
    updateDb((db) => void (db.automations = [flow({}, say("Hi {first name}!"))]));
    await receive(igMessage("hello"));

    const [chat] = realChats();
    expect(chat).toMatchObject({ channel: "instagram", customer: "maya.fit", external: { userId: "900000001" } });
    expect(meta.sent()).toHaveLength(1);
    expect(meta.sent()[0]).toMatchObject({ url: expect.stringContaining(`graph.instagram.com/v27.0/${ACCOUNT.instagram}/messages`), body: { recipient: { id: "900000001" }, message: { text: "Hi Maya!" } } });
    expect(chat.messages.at(-1)).toMatchObject({ author: "automation", externalId: "out-1" });
    expect(readDb().inbound).toEqual([]);
    expect(readDb().channels.instagram?.lastEventAt).toBeTruthy();
  });

  it("answers once, even when Meta sends the same message twice", async () => {
    const meta = fakeMeta();
    updateDb((db) => void (db.automations = [flow({}, say("Hi!"))]));
    const payload = igMessage("hello");
    expect(await receive(payload)).toBe(1);
    expect(await receive(payload)).toBe(0);
    expect(meta.sent()).toHaveLength(1);
  });

  it("never answers for another account, and says so", async () => {
    const meta = fakeMeta();
    connect("instagram", { accountId: "999" });
    await receive(igMessage("hello"));
    expect(realChats()).toEqual([]);
    expect(meta.sent()).toEqual([]);
    expect(readDb().channels.instagram?.error).toContain(ACCOUNT.instagram);
  });

  it("keeps test chats and real chats with the same name apart", async () => {
    fakeMeta((c) => (c.url.includes("/900000001") ? { json: { username: "test.customer" } } : undefined));
    const before = readDb().conversations.length;
    await receive(igMessage("hello"));
    const { handleIncoming } = await import("@/lib/engine");
    await handleIncoming({ channel: "instagram", trigger: "dm", customer: "test.customer", text: "only a test" }, { test: true });
    expect(readDb().conversations.length).toBe(before + 2);
    expect(realChats()[0].messages.some((m) => m.text === "only a test")).toBe(false);
  });
});

describe("comments", () => {
  it("nobody gets a DM for a comment no automation listens for", async () => {
    const meta = fakeMeta();
    updateDb((db) => void (db.automations = [flow({ trigger: "comment", keywords: ["link"] }, say("Here it is"))]));
    await receive(igComment("so cute!"));
    expect(realChats()).toEqual([]);
    expect(meta.calls).toEqual([]);
  });

  it("answers a matching comment with one private reply, and nothing more until they write back", async () => {
    const meta = fakeMeta();
    const wait = { ...newStep("wait"), amount: 1, unit: "minutes" } as Step;
    updateDb((db) => void (db.automations = [flow({ trigger: "comment", keywords: ["link"] }, say("Here you go"), say("Enjoy!"), wait, say("Did you like it?"))]));
    await receive(igComment("LINK please", "comment-1"));

    expect(meta.sent()).toHaveLength(1);
    expect(meta.sent()[0].body).toMatchObject({ recipient: { comment_id: "comment-1" }, message: { text: "Here you go\n\nEnjoy!" } });
    expect(realChats()[0].external?.userId).toBe("igsid-from-comment");

    // The follow-up after the wait isn't allowed yet: it's kept in the chat with the reason.
    const { tick } = await import("@/lib/scheduler");
    updateDb((db) => void (db.conversations.find((c) => c.external)!.flow!.resumeAt = new Date(Date.now() - 1000).toISOString()));
    await tick();
    expect(meta.sent()).toHaveLength(1);
    expect(realChats()[0].messages.at(-1)).toMatchObject({ text: "Did you like it?", deliveryError: expect.stringContaining("one private message") });
  });
});

describe("you answer in the Instagram app", () => {
  it("shows your reply and stops the agent, but ignores echoes of our own messages", async () => {
    const meta = fakeMeta();
    updateDb((db) => void (db.automations = [flow({}, say("Hi!"))]));
    await receive(igMessage("hello"));
    const echo = (mid: string, text: string) => ({
      object: "instagram",
      entry: [{ id: ACCOUNT.instagram, messaging: [{ sender: { id: ACCOUNT.instagram }, recipient: { id: "900000001" }, timestamp: Date.now(), message: { mid, text, is_echo: true } }] }],
    });
    await receive(echo("out-1", "Hi!"));
    expect(realChats()[0].status).toBe("agent");

    await receive(echo("mine", "I'll help you myself"));
    const chat = realChats()[0];
    expect(chat.status).toBe("needs_you");
    expect(chat.messages.some((m) => m.author === "you" && m.text === "I'll help you myself")).toBe(true);

    await receive(igMessage("great, thanks"));
    expect(meta.sent()).toHaveLength(1); // the automation stays quiet
  });
});

describe("WhatsApp", () => {
  it("answers with buttons, understands the tap, and saves the phone number", async () => {
    const meta = fakeMeta();
    const choice = { ...newStep("choice"), question: "What do you need?", options: [{ id: "o1", label: "Prices" }, { id: "o2", label: "Support" }], field: "goal" } as Step;
    const rule = flow({}, choice, say("Our prices start at $20."));
    rule.edges[1].handle = "o1";
    updateDb((db) => void (db.automations = [rule]));
    await receive(waMessage({ type: "text", text: { body: "hi" } }));
    expect(meta.sent()[0].body).toMatchObject({ messaging_product: "whatsapp", to: "+16505551234", type: "interactive", interactive: { type: "button" } });

    await receive(waMessage({ type: "interactive", interactive: { button_reply: { id: "Prices", title: "Prices" } } }));
    expect(meta.sent()[1].body).toMatchObject({ type: "text", text: { body: "Our prices start at $20." } });
    const contact = readDb().contacts.find((c) => c.id === realChats()[0].contactId);
    expect(contact).toMatchObject({ phone: "+16505551234", fields: { goal: "Prices" } });
  });

  it("shows when a message was read, or why it failed", async () => {
    fakeMeta();
    updateDb((db) => void (db.automations = [flow({}, say("Hi!"))]));
    await receive(waMessage({ type: "text", text: { body: "hi" } }));
    const status = (s: object) => receive(waMessage({}, { messages: undefined, statuses: [{ id: "out-1", ...s }] }));
    await status({ status: "read" });
    await status({ status: "delivered" }); // arrives late: still read
    expect(realChats()[0].messages.at(-1)?.receipt).toBe("read");
    await status({ status: "failed", errors: [{ code: 131026 }] });
    expect(realChats()[0].messages.at(-1)?.deliveryError).toContain("may not be on WhatsApp");
  });
});

it("one slow customer never holds up the others", async () => {
  const order: string[] = [];
  let release = () => {};
  const slow = new Promise<void>((r) => (release = r));
  fakeMeta();
  const plain = globalThis.fetch;
  vi.stubGlobal("fetch", async (u: URL | string, init: RequestInit = {}) => {
    const to = init.body ? (JSON.parse(String(init.body)).recipient?.id as string) : "";
    if (to && String(init.body).includes('"text"')) {
      if (to === "slow") await slow;
      order.push(to);
    }
    return plain(u, init);
  });
  updateDb((db) => void (db.automations = [flow({}, say("Hi!"))]));
  const both = Promise.all([receive(igMessage("a", {}, "slow")), receive(igMessage("b", {}, "quick"))]);
  await vi.waitFor(() => expect(order).toEqual(["quick"]));
  release();
  await both;
  expect(order).toEqual(["quick", "slow"]);
  expect(realChats()).toHaveLength(2);
});
