import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetGoogleCache } from "@/lib/booking/google";
import { canReadMail } from "@/lib/booking/google";
import { deliverEmailReplies, parseGmailMessage, shouldSkip, stripQuoted, syncInbox } from "@/lib/email/inbox";
import { emptyContact } from "@/lib/contacts";
import { processIncoming } from "@/lib/engine";
import { readDb } from "@/lib/store";
import type { Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const READ = "https://www.googleapis.com/auth/gmail.readonly";
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function gmailMessage(o: { id?: string; from?: string; subject?: string; body?: string; html?: string; headers?: Record<string, string>; labels?: string[] } = {}) {
  const headers = { From: o.from ?? "Jess Moreno <jess@example.com>", Subject: o.subject ?? "Question about coaching", "Message-ID": `<${o.id ?? "m1"}@mail.example.com>`, ...o.headers };
  return {
    id: o.id ?? "m1",
    threadId: "t1",
    labelIds: o.labels ?? ["INBOX", "CATEGORY_PERSONAL"],
    payload: {
      mimeType: "multipart/alternative",
      headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
      parts: [
        ...(o.body !== undefined || !o.html ? [{ mimeType: "text/plain", body: { data: b64(o.body ?? "Hi! How much is coaching?\n\nOn Tue, Jess wrote:\n> old stuff") } }] : []),
        ...(o.html ? [{ mimeType: "text/html", body: { data: b64(o.html) } }] : []),
      ],
    },
  };
}

describe("reading an email", () => {
  it("gets the sender, subject, ids and the new text only", () => {
    const p = parseGmailMessage(gmailMessage());
    expect(p).toMatchObject({ id: "m1", threadId: "t1", fromEmail: "jess@example.com", fromName: "Jess Moreno", subject: "Question about coaching", messageId: "<m1@mail.example.com>" });
    expect(p.text).toBe("Hi! How much is coaching?");
  });

  it("falls back to the HTML part", () => {
    expect(parseGmailMessage(gmailMessage({ html: "<p>Hello <b>there</b></p><p>Second line</p>" })).text).toBe("Hello there\nSecond line");
  });

  it("cuts quoted replies in common formats", () => {
    expect(stripQuoted("Sounds good\n\n-----Original Message-----\nFrom: x")).toBe("Sounds good");
    expect(stripQuoted("Yes please\n> earlier\n> more")).toBe("Yes please");
    expect(stripQuoted("Thanks\n\nOn Mon, 1 Dec 2026 at 10:00, Peak Form <hi@x.com>\nwrote:\n> hi")).toBe("Thanks");
  });

  it("skips your own mail, newsletters, auto-replies and promotions", () => {
    const owner = "owner@gmail.com";
    expect(shouldSkip(parseGmailMessage(gmailMessage()), owner)).toBe(false);
    expect(shouldSkip(parseGmailMessage(gmailMessage({ from: "Me <owner@gmail.com>" })), owner)).toBe(true);
    expect(shouldSkip(parseGmailMessage(gmailMessage({ from: "no-reply@shop.com" })), owner)).toBe(true);
    expect(shouldSkip(parseGmailMessage(gmailMessage({ headers: { "List-Unsubscribe": "<https://x>" } })), owner)).toBe(true);
    expect(shouldSkip(parseGmailMessage(gmailMessage({ headers: { "Auto-Submitted": "auto-replied" } })), owner)).toBe(true);
    expect(shouldSkip(parseGmailMessage(gmailMessage({ labels: ["INBOX", "CATEGORY_PROMOTIONS"] })), owner)).toBe(true);
  });
});

describe("email inbox", () => {
  it("a network problem halfway never loses an email", async () => {
    await syncInbox(db);
    inbox = [gmailMessage({ id: "m1" }), gmailMessage({ id: "m2", from: "Lee <lee@example.com>" })];
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      if (String(u).includes("messages/m2")) throw new TypeError("fetch failed");
      return working(u, init);
    });
    await expect(syncInbox(db)).rejects.toThrow("fetch failed");
    expect(db.google.historyId).toBe("100"); // Gmail is asked again from the same place
    vi.stubGlobal("fetch", working);
    await syncInbox(db);
    const emails = db.conversations.filter((c) => c.channel === "email");
    expect(emails.map((c) => c.customer).sort()).toEqual(["jess@example.com", "lee@example.com"]);
    expect(emails.every((c) => c.messages.filter((m) => m.author === "customer").length === 1)).toBe(true); // and nobody is answered twice
  });

  it("knows someone who's already in Contacts, instead of adding them again", async () => {
    db.contacts.push(emptyContact({ id: "jess", name: "Jess M", email: "Jess@Example.com", tags: ["vip"] }));
    const before = db.contacts.length;
    await syncInbox(db);
    inbox = [gmailMessage()];
    await syncInbox(db);
    expect(db.contacts).toHaveLength(before);
    expect(db.conversations.find((c) => c.channel === "email")!.contactId).toBe("jess");
    expect(db.contacts.find((c) => c.id === "jess")).toMatchObject({ name: "Jess M", handles: { email: "jess@example.com" } });
  });

  it("skips an email you deleted before it was read", async () => {
    await syncInbox(db);
    inbox = [gmailMessage({ id: "gone" }), gmailMessage({ id: "m2" })];
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => (String(u).includes("messages/gone") ? new Response(JSON.stringify({ error: { message: "Not found", code: 404 } }), { status: 404 }) : working(u, init)));
    expect(await syncInbox(db)).toBe(1);
  });

  let db: Db;
  let sent: { url: string; body: string }[];
  let inbox: unknown[];
  beforeEach(() => {
    useTempDataDir();
    __resetGoogleCache();
    db = structuredClone(readDb());
    db.automations = [];
    db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "owner@gmail.com", calendarId: "primary", scopes: [READ] };
    db.settings.channelAgents.email = "support";
    sent = [];
    inbox = [];
    vi.stubGlobal("fetch", async (u: string, init: RequestInit = {}) => {
      const url = String(u);
      if (url.includes("/token")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
      if (url.endsWith("/profile")) return new Response(JSON.stringify({ historyId: "100" }));
      if (url.includes("/history")) return new Response(JSON.stringify({ historyId: "101", history: inbox.length ? [{ messagesAdded: inbox.map((m) => ({ message: { id: (m as { id: string }).id } })) }] : [] }));
      if (url.includes("/messages/send")) {
        sent.push({ url, body: String(init.body) });
        return new Response(JSON.stringify({ id: "out1", threadId: "t1" }));
      }
      const id = url.split("/messages/")[1]?.split("?")[0];
      return new Response(JSON.stringify(inbox.find((m) => (m as { id: string }).id === id)));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("needs read permission", () => {
    expect(canReadMail(db.google)).toBe(true);
    expect(canReadMail({ ...db.google, scopes: [] })).toBe(false);
  });

  it("starts from now, then turns new emails into chats and replies in the same thread", async () => {
    expect(await syncInbox(db)).toBe(0);
    expect(db.google.historyId).toBe("100");

    inbox = [gmailMessage({ body: "hi" })];
    expect(await syncInbox(db)).toBe(1);
    const convo = db.conversations.find((c) => c.channel === "email")!;
    expect(convo.customer).toBe("jess@example.com");
    expect(convo.email).toMatchObject({ threadId: "t1", subject: "Question about coaching", lastMessageId: "<m1@mail.example.com>" });
    expect(db.contacts.find((c) => c.id === convo.contactId)).toMatchObject({ email: "jess@example.com", name: "Jess Moreno" });
    expect(db.google.historyId).toBe("101");

    // The agent's reply went out by email, in the same Gmail thread.
    expect(sent).toHaveLength(1);
    const body = JSON.parse(sent[0].body);
    expect(body.threadId).toBe("t1");
    const mime = Buffer.from(body.raw, "base64url").toString("utf8");
    expect(mime).toContain("To: jess@example.com");
    expect(mime).toContain("Subject: Re: Question about coaching");
    expect(mime).toContain("In-Reply-To: <m1@mail.example.com>");
    expect(convo.messages.filter((m) => m.author === "agent").every((m) => m.emailId === "out1")).toBe(true);

    // The same message is never processed twice.
    expect(await syncInbox(db)).toBe(0);
  });

  it("test runs never send email replies", async () => {
    const r = await processIncoming(db, { channel: "email", trigger: "dm", customer: "x@example.com", text: "hi" });
    expect(r.convo.messages.some((m) => m.author === "agent")).toBe(true);
    expect(sent).toHaveLength(0);
  });

  it("your own replies from the Inbox go out by email too", async () => {
    inbox = [gmailMessage({ body: "hi" })];
    await syncInbox(db);
    await syncInbox(db);
    const convo = db.conversations.find((c) => c.channel === "email")!;
    convo.messages.push({ id: "you1", author: "you", text: "Thanks Jess, see you!", at: new Date().toISOString() });
    await deliverEmailReplies(db, convo);
    const mime = Buffer.from(JSON.parse(sent.at(-1)!.body).raw, "base64url").toString("utf8");
    const part = mime.split("Content-Transfer-Encoding: base64")[1].trim().split("\r\n--")[0];
    expect(Buffer.from(part.replace(/\s/g, ""), "base64").toString("utf8")).toContain("Thanks Jess, see you!");
    const before = sent.length;
    await deliverEmailReplies(db, convo);
    expect(sent.length).toBe(before); // already sent: not again
    expect(convo.messages.find((m) => m.id === "you1")?.emailId).toBe("out1");
  });
});
