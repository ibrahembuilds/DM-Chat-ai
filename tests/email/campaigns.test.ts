import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyContact } from "@/lib/contacts";
import { audienceContacts, campaignStats, newCampaign, sendCampaignBatch, startCampaign, trackClick, trackOpen } from "@/lib/email/campaigns";
import { sign, unsubscribeContact } from "@/lib/email/links";
import { readDb } from "@/lib/store";
import type { Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

let db: Db;
let sent: { to: string; body: string }[];
beforeEach(() => {
  useTempDataDir();
  db = structuredClone(readDb());
  db.email = { ...db.email, provider: "resend", resendKey: "re_1", fromEmail: "hi@x.com", address: "1 Main St", dailyLimit: 100, tracking: true };
  db.settings.booking.siteUrl = "https://chat.example.com";
  db.contacts = [
    emptyContact({ id: "a", name: "Ann", email: "ann@x.com", tags: ["lead", "vip"], handles: { instagram: "ann" } }),
    emptyContact({ id: "b", name: "Bob", email: "bob@x.com", tags: ["lead"], handles: { whatsapp: "bob" } }),
    emptyContact({ id: "c", name: "Cy", email: "cy@x.com", tags: ["customer"], emailStatus: "unsubscribed" }),
    emptyContact({ id: "d", name: "Di", email: "", tags: ["lead"] }),
  ];
  db.conversations = [{ ...structuredClone(readDb().conversations[0]), id: "cv", contactId: "b", stage: "qualified", channel: "whatsapp" }];
  sent = [];
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body));
    sent.push({ to: body.to[0], body: body.html });
    return new Response(JSON.stringify({ id: `id-${sent.length}` }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const ids = (cs: { id: string }[]) => cs.map((c) => c.id).sort();

describe("audience", () => {
  it("everyone with an email who hasn't unsubscribed, unless narrowed down", () => {
    expect(ids(audienceContacts(db, { tags: [], stages: [], channels: [], match: "any" }))).toEqual(["a", "b"]);
    expect(ids(audienceContacts(db, { tags: ["vip"], stages: [], channels: [], match: "any" }))).toEqual(["a"]);
    expect(ids(audienceContacts(db, { tags: ["vip"], stages: ["qualified"], channels: [], match: "any" }))).toEqual(["a", "b"]);
    expect(ids(audienceContacts(db, { tags: ["lead"], stages: ["qualified"], channels: [], match: "all" }))).toEqual(["b"]);
    expect(ids(audienceContacts(db, { tags: [], stages: [], channels: ["instagram"], match: "any" }))).toEqual(["a"]);
  });
});

describe("the same person saved twice (once per channel)", () => {
  beforeEach(() => {
    db.contacts.push(emptyContact({ id: "a2", name: "Ann again", email: "Ann@X.com", tags: ["lead"], handles: { messenger: "ann2" } }));
  });

  it("gets one email, not two", () => {
    expect(ids(audienceContacts(db, { tags: [], stages: [], channels: [], match: "any" }))).toEqual(["a", "b"]);
  });

  it("is left out completely once they unsubscribe from either one", async () => {
    unsubscribeContact(db, sign(db, "u:a2"));
    expect(ids(audienceContacts(db, { tags: [], stages: [], channels: [], match: "any" }))).toEqual(["b"]);
  });

  it("isn't emailed by a campaign that was already queued when they unsubscribed", async () => {
    const c = newCampaign(db.templates[0].id);
    db.campaigns.push(c);
    startCampaign(db, c.id);
    unsubscribeContact(db, sign(db, "u:a2"));
    await sendCampaignBatch(db);
    expect(sent.map((m) => m.to)).toEqual(["bob@x.com"]);
  });
});

describe("sending a campaign", () => {
  function campaign() {
    const c = newCampaign(db.templates[0].id);
    db.campaigns.push(c);
    return c;
  }

  it("sends in batches with the footer, unsubscribe link and tracking, then finishes", async () => {
    const c = campaign();
    startCampaign(db, c.id);
    expect(c.status).toBe("sending");
    expect(c.recipients.map((r) => r.contactId).sort()).toEqual(["a", "b"]);

    expect(await sendCampaignBatch(db, Date.now(), 1)).toBe(1);
    expect(c.status).toBe("sending");
    await sendCampaignBatch(db, Date.now(), 1);
    expect(c.status).toBe("sent");
    expect(sent.map((s) => s.to).sort()).toEqual(["ann@x.com", "bob@x.com"]);
    expect(sent[0].body).toContain("1 Main St");
    expect(sent[0].body).toContain("https://chat.example.com/u/");
    expect(sent[0].body).toContain("https://chat.example.com/api/t/o/");
    expect(campaignStats(db, c)).toMatchObject({ total: 2, sent: 2, failed: 0, opened: 0 });
  });

  it("stops at the daily limit and carries on later", async () => {
    db.email.dailyLimit = 1;
    const c = campaign();
    startCampaign(db, c.id);
    await sendCampaignBatch(db, Date.now(), 10);
    expect(c.recipients.filter((r) => r.status === "queued")).toHaveLength(1);
    expect(c.status).toBe("sending");
  });

  it("skips someone who unsubscribed after it started", async () => {
    const c = campaign();
    startCampaign(db, c.id);
    db.contacts.find((x) => x.id === "a")!.emailStatus = "unsubscribed";
    await sendCampaignBatch(db, Date.now(), 10);
    expect(c.recipients.find((r) => r.contactId === "a")?.status).toBe("skipped");
    expect(sent.map((s) => s.to)).toEqual(["bob@x.com"]);
  });

  it("a scheduled campaign waits for its time", async () => {
    const c = campaign();
    const later = Date.now() + 3_600_000;
    startCampaign(db, c.id, new Date(later).toISOString());
    expect(c.status).toBe("scheduled");
    expect(await sendCampaignBatch(db, Date.now(), 10)).toBe(0);
    await sendCampaignBatch(db, later + 1, 10);
    expect(sent).toHaveLength(2);
  });
});

describe("opens and clicks", () => {
  it("counts them from signed links, and only redirects to links in the email", async () => {
    const c = newCampaign(db.templates[0].id);
    db.campaigns.push(c);
    startCampaign(db, c.id);
    expect(trackOpen(db, sign(db, `o:${c.id}:a`))).toBe(true);
    expect(trackClick(db, sign(db, `c:${c.id}:b:https://site.com/x`))).toBe("https://site.com/x");
    expect(trackClick(db, "forged.token")).toBeNull();
    expect(campaignStats(db, c)).toMatchObject({ opened: 2, clicked: 1 });
  });
});

describe("when email stops working", () => {
  it("waits instead of marking people as failed", async () => {
    const c = newCampaign(db.templates[0].id);
    db.campaigns.push(c);
    startCampaign(db, c.id);
    db.email.resendKey = "";
    expect(await sendCampaignBatch(db, Date.now(), 10)).toBe(0);
    expect(c.recipients.every((r) => r.status === "queued")).toBe(true);
  });
});
