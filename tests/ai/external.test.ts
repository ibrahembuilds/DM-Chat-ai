import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callExternalAgent, externalRequest, readExternalReply } from "@/lib/ai/external";
import { processIncoming } from "@/lib/engine";
import { readDb } from "@/lib/store";
import type { Db, Provider } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const p: Provider = { id: "mine", kind: "webhook", name: "My agent", apiKey: "s3cret", baseURL: "https://n8n.example.com/webhook/agent" };
const answer = (body: string, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));

beforeEach(() => void useTempDataDir());
afterEach(() => vi.unstubAllGlobals());

describe("reading your agent's answer", () => {
  it.each([
    ['{"reply":"Hi!"}', "Hi!"],
    ['{"output":"Hi!"}', "Hi!"],
    ['[{"output":"Hi!"}]', "Hi!"],
    ['{"text":"Hi!"}', "Hi!"],
    ['"Hi!"', "Hi!"],
    ["Hi!", "Hi!"],
  ])("understands %s", (body, text) => expect(readExternalReply(body)).toEqual({ text, handoff: false }));

  it("takes everything else it may send, and ignores what makes no sense", () => {
    expect(readExternalReply(JSON.stringify({ reply: "Sure", handoff: true, handoffReason: "Refund", stage: "qualified", note: "VIP", buttons: ["Yes", 3, ""], contact: { email: "a@b.co", age: 4 } }))).toEqual({
      text: "Sure",
      handoff: true,
      handoffReason: "Refund",
      stage: "qualified",
      note: "VIP",
      options: ["Yes"],
      contact: { name: "", email: "a@b.co", phone: "" },
    });
    expect(readExternalReply('{"reply":"x","stage":"boss","handoff":"yes"}')).toEqual({ text: "x", handoff: false });
    expect(readExternalReply("null").text).toBe("");
  });
});

describe("when something is wrong, it says what", () => {
  it.each([
    ["{}", 200, "without a message"],
    ["boom", 500, "error (500). boom"],
    ['{"message":"Workflow was started"}', 200, "When Last Node Finishes"],
    ["Accepted", 200, "Webhook response"],
  ])("%s (%i)", async (body, status, says) => {
    answer(body, status);
    await expect(callExternalAgent(p, {})).rejects.toThrow(says);
  });
  it("can't be reached", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("fetch failed")));
    await expect(callExternalAgent(p, {})).rejects.toThrow("Couldn't reach your agent");
  });
});

describe("in a real chat", () => {
  let db: Db;
  beforeEach(() => {
    db = structuredClone(readDb());
    db.automations = [];
    db.providers.push(p);
    Object.assign(db.agents[0], { providerId: p.id, model: "own-agent", enabled: true });
    db.settings.channelAgents.website = db.agents[0].id;
  });
  const say = (text: string) => processIncoming(db, { channel: "website", trigger: "dm", customer: "Visitor ab12", visitorId: "v1", text });

  it("gets the whole chat, with your secret, and its answer reaches the customer", async () => {
    const calls: { headers: Record<string, string>; body: ReturnType<typeof externalRequest> }[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      calls.push({ headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return Response.json({ reply: "Hello from n8n", buttons: ["Book"], contact: { email: "maya@example.com" }, stage: "qualified" });
    });
    await say("Hi");
    const { convo, contact } = await say("I'm maya@example.com");
    expect(calls[1].headers.Authorization).toBe("Bearer s3cret");
    expect(calls[1].body).toMatchObject({
      event: "dm_ai_chat.message",
      mode: "reply",
      test: true, // only real channels are live
      conversation: { channel: "website" },
      message: "I'm maya@example.com",
      messages: [{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello from n8n" }, { role: "user", content: "I'm maya@example.com" }],
    });
    expect(convo.messages.at(-1)).toMatchObject({ author: "agent", text: "Hello from n8n", options: ["Book"] });
    expect(convo.stage).toBe("qualified");
    expect(contact.email).toBe("maya@example.com");
  });

  it("hands the chat to you when it's down, and the customer sees nothing odd", async () => {
    answer("bad gateway", 502);
    const { convo } = await say("Hi");
    expect(convo.status).toBe("needs_you");
    expect(convo.messages.filter((m) => m.author === "agent")).toEqual([]);
    expect(convo.messages.at(-1)).toMatchObject({ author: "system", text: expect.stringContaining("error (502)") });
  });
});
