import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverToMeta, FITS, replyWindow, splitText, whatsAppMessage } from "@/lib/channels/deliver";
import { msg } from "@/lib/engine";
import { readDb } from "@/lib/store";
import type { Channel, Conversation, Db, ExternalChat } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";
import { connect, fakeMeta } from "./helpers";

const HOUR = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString();
const chat = (channel: Channel, external: Partial<ExternalChat>, ...messages: Conversation["messages"]): Conversation => ({
  id: "x", channel, customer: "maya", status: "agent", agentId: null, contactId: "c", flow: null, stage: "new", notes: "", unread: 0,
  createdAt: ago(1), updatedAt: ago(1), messages, external: { userId: "u1", ...external },
});

let db: Db;
beforeEach(() => {
  useTempDataDir();
  connect("instagram");
  connect("messenger");
  connect("whatsapp");
  db = readDb();
});
afterEach(() => vi.unstubAllGlobals());

describe("Meta's 24-hour rule", () => {
  it("is open for 24 hours after their last message", () => {
    expect(replyWindow(chat("instagram", { lastDmAt: ago(23) })).open).toBe(true);
    expect(replyWindow(chat("instagram", { lastDmAt: ago(25) }))).toMatchObject({ open: false, late: true });
    expect(replyWindow(chat("whatsapp", { lastDmAt: ago(25) }))).toMatchObject({ open: false });
    expect(replyWindow(chat("whatsapp", { lastDmAt: ago(25) })).late).toBeUndefined();
    expect(replyWindow(chat("instagram", { lastDmAt: ago(24 * 8) })).late).toBeUndefined();
  });
  it("allows one private reply to a comment for 7 days", () => {
    expect(replyWindow(chat("instagram", { commentId: "c", commentAt: ago(24 * 6) }))).toEqual({ open: true, comment: true });
    expect(replyWindow(chat("instagram", { commentId: "c", commentAt: ago(24 * 8) })).open).toBe(false);
    expect(replyWindow(chat("instagram", {})).open).toBe(false);
  });
  it("doesn't apply to website and email chats", () => {
    expect(replyWindow({ ...chat("website", {}), external: undefined })).toEqual({ open: true });
  });

  it("a late agent message isn't sent and says why; your own goes out as a personal reply", async () => {
    const meta = fakeMeta();
    const c = chat("instagram", { lastDmAt: ago(30) }, msg("agent", "Still interested?"), msg("you", "Sorry for the wait!"));
    await deliverToMeta(db, c);
    expect(c.messages[0].deliveryError).toContain("24 hours");
    expect(meta.sent()).toHaveLength(1);
    expect(meta.sent()[0].body).toMatchObject({ tag: "HUMAN_AGENT", message: { text: "Sorry for the wait!" } });
  });
});

describe("sending", () => {
  it("sends each message once", async () => {
    const meta = fakeMeta();
    const c = chat("messenger", { lastDmAt: ago(1) }, msg("agent", "One"), msg("agent", "Two"));
    await Promise.all([deliverToMeta(db, c), deliverToMeta(db, c)]);
    await deliverToMeta(db, c);
    expect(meta.sent().map((s) => (s.body.message as { text: string }).text)).toEqual(["One", "Two"]);
  });

  it("explains an expired token on the message and on the channel", async () => {
    fakeMeta(() => ({ status: 400, json: { error: { code: 190, message: "Error validating access token" } } }));
    const c = chat("instagram", { lastDmAt: ago(1) }, msg("agent", "Hi"));
    await deliverToMeta(db, c);
    expect(c.messages[0].deliveryError).toContain("no longer accepts this access token");
    expect(db.channels.instagram?.error).toContain("Connect the account again");
  });

  it("never sends chats that aren't connected to Meta", async () => {
    const meta = fakeMeta();
    await deliverToMeta(db, { ...chat("instagram", {}, msg("agent", "Test")), external: undefined });
    expect(meta.calls).toEqual([]);
  });
});

describe("fitting Meta's limits", () => {
  it("splits long texts at a sentence and loses nothing", () => {
    const text = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const parts = splitText(text, FITS.instagram);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => Buffer.byteLength(p) <= 1000 && p.endsWith("."))).toBe(true);
    expect(parts.join(" ")).toBe(text);
  });
  it("counts bytes for Instagram and never cuts an emoji in half", () => {
    const parts = splitText("👋🏽".repeat(300), FITS.instagram);
    expect(parts.every((p) => Buffer.byteLength(p) <= 1000)).toBe(true);
    expect(parts.join("")).toBe("👋🏽".repeat(300));
    expect(parts.join("")).not.toContain("�");
  });
  it("picks buttons, a list or text on WhatsApp", () => {
    expect(whatsAppMessage("Pick", ["A", "B"])).toMatchObject({ interactive: { type: "button" } });
    expect(whatsAppMessage("Pick", ["1", "2", "3", "4"])).toMatchObject({ interactive: { type: "list" } });
    expect(whatsAppMessage("Pick", Array.from({ length: 12 }, (_, i) => `Option ${i}`))).toMatchObject({ type: "text" });
    // Two labels that look the same once cut would be refused by WhatsApp as buttons.
    expect(whatsAppMessage("Pick", ["The long premium plan A", "The long premium plan B"])).toMatchObject({ interactive: { type: "list" } });
  });
});
