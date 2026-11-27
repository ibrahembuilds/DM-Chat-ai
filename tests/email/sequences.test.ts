import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addTag, emptyContact } from "@/lib/contacts";
import { processIncoming } from "@/lib/engine";
import { enroll, newSequence, runSequences } from "@/lib/email/sequences";
import { newStep } from "@/lib/flows";
import { readDb } from "@/lib/store";
import type { Db, Sequence, Step } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const H = 3_600_000;
let db: Db;
let sent: string[];
let seq: Sequence;
beforeEach(() => {
  useTempDataDir();
  db = structuredClone(readDb());
  db.email = { ...db.email, provider: "resend", resendKey: "re_1", fromEmail: "hi@x.com", dailyLimit: 100 };
  db.contacts = [emptyContact({ id: "a", name: "Ann", email: "ann@x.com", handles: { instagram: "ann" } })];
  db.conversations = [];
  seq = newSequence(db.templates[0].id, Date.now() - H);
  seq.startTag = "lead";
  seq.enabled = true;
  seq.steps = [
    { id: "s1", amount: 0, unit: "minutes", templateId: db.templates[0].id },
    { id: "s2", amount: 2, unit: "days", templateId: db.templates[0].id },
  ];
  db.sequences = [seq];
  sent = [];
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit = {}) => {
    sent.push(JSON.parse(String(init.body)).to[0]);
    return new Response(JSON.stringify({ id: "x" }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const ann = () => db.contacts[0];

describe("sequences", () => {
  it("remembers when a tag was added", () => {
    addTag(ann(), "Lead");
    expect(ann().tagsAddedAt?.lead).toBeTruthy();
  });

  it("starts when the tag is added, sends each email after its wait, then finishes", async () => {
    addTag(ann(), "lead");
    const now = Date.now();
    await runSequences(db, now);
    expect(seq.enrollments).toHaveLength(1);
    expect(sent).toEqual(["ann@x.com"]);
    expect(seq.enrollments[0]).toMatchObject({ step: 1, status: "active" });

    await runSequences(db, now + H);
    expect(sent).toHaveLength(1); // waiting 2 days
    await runSequences(db, now + 2 * 24 * H + 1);
    expect(sent).toHaveLength(2);
    expect(seq.enrollments[0].status).toBe("done");
  });

  it("ignores tags added before the sequence was switched on", async () => {
    addTag(ann(), "lead");
    ann().tagsAddedAt!.lead = new Date(Date.now() - 2 * H).toISOString();
    await runSequences(db, Date.now());
    expect(seq.enrollments).toHaveLength(0);
  });

  it("stops when they reply or book", async () => {
    seq.steps[0].amount = 1;
    seq.steps[0].unit = "hours";
    enroll(db, seq, "a", Date.now());
    db.conversations.push({ ...structuredClone(readDb().conversations[0]), contactId: "a", stage: "new", messages: [{ id: "m", author: "customer", text: "hi!", at: new Date(Date.now() + 1000).toISOString() }] });
    await runSequences(db, Date.now() + 2 * H);
    expect(seq.enrollments[0]).toMatchObject({ status: "stopped", reason: "Replied" });
    expect(sent).toEqual([]);

    seq.enrollments = [];
    db.conversations = [{ ...structuredClone(readDb().conversations[0]), contactId: "a", stage: "booked", messages: [] }];
    enroll(db, seq, "a", Date.now());
    await runSequences(db, Date.now() + 2 * H);
    expect(seq.enrollments[0]).toMatchObject({ status: "stopped", reason: "Booked a call" });
  });

  it("never emails someone who unsubscribed, and never adds anyone twice", async () => {
    ann().emailStatus = "unsubscribed";
    expect(enroll(db, seq, "a", Date.now())).toBe(false);
    ann().emailStatus = undefined;
    expect(enroll(db, seq, "a", Date.now())).toBe(true);
    expect(enroll(db, seq, "a", Date.now())).toBe(false);
  });

  it("an automation step adds people; test runs don't", async () => {
    const step = { ...newStep("sequence"), sequenceId: seq.id } as Step;
    db.automations = [{ id: "au", name: "x", enabled: true, trigger: "dm", keywords: [], steps: [step], edges: [{ id: "e", from: "trigger", handle: "out", to: step.id }], layout: {}, fired: 0 }];
    db.contacts[0].handles = { instagram: "ann" };
    const dry = await processIncoming(db, { channel: "instagram", trigger: "dm", customer: "ann", text: "hi" });
    expect(seq.enrollments).toHaveLength(0);
    expect(dry.trace.map((t) => t.text).join()).toContain("Test: would add them to");
    db.conversations = [];
    await processIncoming(db, { channel: "instagram", trigger: "dm", customer: "ann", text: "hi" }, { booking: { calendar: "live" } });
    expect(seq.enrollments).toHaveLength(1);
  });
});
