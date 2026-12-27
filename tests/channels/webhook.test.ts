import { describe, expect, it } from "vitest";
import { parseWebhook, verifySignature } from "@/lib/channels/webhook";
import { ACCOUNT, igComment, igMessage, SECRET, sign, waMessage } from "./helpers";

describe("is it really from Meta?", () => {
  const body = JSON.stringify({ hello: "wörld 👋" });
  it("accepts a signature made with one of our app secrets", () => {
    expect(verifySignature(Buffer.from(body), sign(body), ["f".repeat(32), SECRET])).toBe(true);
  });
  it("refuses a changed body, another secret, no header and no secrets", () => {
    expect(verifySignature(Buffer.from(body + " "), sign(body), [SECRET])).toBe(false);
    expect(verifySignature(Buffer.from(body), sign(body, "x"), [SECRET])).toBe(false);
    expect(verifySignature(Buffer.from(body), null, [SECRET])).toBe(false);
    expect(verifySignature(Buffer.from(body), "sha256=abc", [SECRET])).toBe(false);
    expect(verifySignature(Buffer.from(body), sign(body), [])).toBe(false);
  });
});

describe("reading Instagram and Messenger", () => {
  const one = (p: unknown) => parseWebhook(p).events[0];

  it("reads a direct message", () => {
    expect(one(igMessage("Hi!"))).toMatchObject({ channel: "instagram", accountId: ACCOUNT.instagram, kind: "message", trigger: "dm", userId: "900000001", text: "Hi!" });
  });
  it("uses the button's full label, not the shortened title", () => {
    expect(one(igMessage("Yes, send me the fu…", { quick_reply: { payload: "Yes, send me the full guide" } })).text).toBe("Yes, send me the full guide");
  });
  it("tells story replies and mentions apart from messages", () => {
    expect(one(igMessage("Love this", { reply_to: { story: { id: "1", url: "https://x" } } })).trigger).toBe("story_reply");
    const mention = one(igMessage("", { attachments: [{ type: "story_mention", payload: { url: "https://cdn.example/s" } }] }));
    expect(mention).toMatchObject({ trigger: "mention", text: "[Story]", attachments: [{ kind: "story", url: "https://cdn.example/s" }] });
  });
  it("marks your own replies from the app, with the customer as the person", () => {
    const e = parseWebhook({
      object: "page",
      entry: [{ id: ACCOUNT.messenger, messaging: [{ sender: { id: ACCOUNT.messenger }, recipient: { id: "77" }, timestamp: 1, message: { mid: "m", text: "hello", is_echo: true } }] }],
    }).events[0];
    expect(e).toMatchObject({ channel: "messenger", kind: "echo", userId: "77" });
  });
  it("reads comments, and skips your own", () => {
    expect(one(igComment("LINK please", "c1"))).toMatchObject({ trigger: "comment", commentId: "c1", username: "sam.runs", text: "LINK please" });
    const own = igComment("Thanks!");
    own.entry[0].changes[0].value.from.id = ACCOUNT.instagram;
    expect(parseWebhook(own).events).toEqual([]);
  });
  it("reads Page comments but not likes or edits", () => {
    const feed = (value: object) => ({ object: "page", entry: [{ id: ACCOUNT.messenger, time: 1, changes: [{ field: "feed", value }] }] });
    const from = { id: "5", name: "Sam" };
    expect(one(feed({ item: "comment", verb: "add", comment_id: "p_1", message: "link", from }))).toMatchObject({ channel: "messenger", trigger: "comment", commentId: "p_1", name: "Sam" });
    expect(parseWebhook(feed({ item: "comment", verb: "edited", comment_id: "p_1", message: "link", from })).events).toEqual([]);
    expect(parseWebhook(feed({ item: "like", verb: "add", from })).events).toEqual([]);
  });
});

describe("reading WhatsApp", () => {
  it("reads text, taps and media captions", () => {
    const text = parseWebhook(waMessage({ type: "text", text: { body: "Price?" } })).events[0];
    expect(text).toMatchObject({ channel: "whatsapp", accountId: ACCOUNT.whatsapp, userId: "16505551234", phone: "16505551234", name: "Sheena Nelson", text: "Price?" });
    expect(parseWebhook(waMessage({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: "Book a call", title: "Book a call" } } })).events[0].text).toBe("Book a call");
    expect(parseWebhook(waMessage({ type: "image", image: { id: "1" } })).events[0]).toMatchObject({ text: "[Photo]", attachments: [{ kind: "photo" }] });
  });
  it("reads delivery reports and ignores reactions", () => {
    const failed = parseWebhook(waMessage({}, { messages: undefined, statuses: [{ id: "wamid.1", status: "failed", errors: [{ code: 131047, title: "Re-engagement message" }] }] }));
    expect(failed.events).toEqual([]);
    expect(failed.receipts).toEqual([{ messageId: "wamid.1", status: "failed", error: expect.stringContaining("24 hours") }]);
    expect(parseWebhook(waMessage({ type: "reaction", reaction: { emoji: "❤️" } })).events).toEqual([]);
  });
});

it("never crashes on something unexpected", () => {
  for (const x of [null, 1, "x", [], {}, { object: "instagram" }, { object: "page", entry: [null, { messaging: [null, {}] }, { changes: [{}] }] }, { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages" }] }] }]) {
    expect(parseWebhook(x)).toEqual({ events: [], receipts: [] });
  }
});
