import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAgent } from "@/lib/ai/run-agent";
import { __resetGoogleCache } from "@/lib/booking/google";
import { buildInstructions } from "@/lib/ai/prompt";
import { handleIncoming, processIncoming } from "@/lib/engine";
import { readDb } from "@/lib/store";
import type { Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

let db: Db;
beforeEach(() => {
  useTempDataDir();
  __resetGoogleCache();
  db = structuredClone(readDb());
  db.settings.booking = { ...db.settings.booking, enabled: true, timeZone: "UTC", noticeHours: 0 };
  db.automations = []; // just the agent
});
afterEach(() => vi.unstubAllGlobals());

const dm = (text: string, customer = "lead.one") => processIncoming(db, { channel: "instagram", trigger: "dm", customer, text });
const lastAgent = (r: Awaited<ReturnType<typeof dm>>) => r.convo.messages.filter((m) => m.author === "agent").at(-1)!;

describe("setter books inside the chat (demo mode)", () => {
  async function untilTimes() {
    await dm("hi!");
    await dm("I want to get stronger");
    return dm("I never stick with a plan");
  }

  it("offers three free times as buttons when the lead is ready", async () => {
    const m = lastAgent(await untilTimes());
    expect(m.options).toHaveLength(3);
    expect(m.text).toMatch(/times/i);
  });

  it("asks for an email, then books the time the customer tapped", async () => {
    const pick = lastAgent(await untilTimes()).options![1];
    const ask = lastAgent(await dm(pick));
    expect(ask.text).toMatch(/email/i);
    expect(db.bookings).toHaveLength(0);

    const r = await dm("sure, it's jess@example.com");
    const card = lastAgent(r);
    expect(card.booking).toMatchObject({ status: "confirmed" });
    expect(card.text).toContain(pick);
    expect(r.convo.stage).toBe("booked");
    expect(db.bookings).toHaveLength(1);
    expect(db.contacts.find((c) => c.id === r.convo.contactId)?.email).toBe("jess@example.com");
  });

  it("books straight away when the email is already known", async () => {
    const r0 = await untilTimes();
    db.contacts.find((c) => c.id === r0.convo.contactId)!.email = "known@example.com";
    const pick = lastAgent(r0).options![0];
    expect(lastAgent(await dm(pick)).booking).toBeDefined();
  });

  it("shares the booking link instead when booking is off", async () => {
    db.settings.booking.enabled = false;
    const m = lastAgent(await untilTimes());
    expect(m.options).toBeUndefined();
    expect(m.text).toContain(db.agents.find((a) => a.id === "setter")!.link);
  });
});

describe("tests never book for real", () => {
  it("the Agents → Test run uses a dry calendar by default", async () => {
    db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "me@gmail.com", calendarId: "primary" };
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      urls.push(String(u));
      return new Response(JSON.stringify(String(u).includes("/token") ? { access_token: "at", expires_in: 3600 } : { calendars: { primary: { busy: [] } } }), { status: 200 });
    });
    await untilTimesFor("t1");
    const convo = db.conversations.find((c) => c.customer === "t1")!;
    db.contacts.find((c) => c.id === convo.contactId)!.email = "t@example.com";
    const pick = convo.messages.at(-1)!.options![0];
    convo.messages.push({ id: "x", author: "customer", text: pick, at: new Date().toISOString() });
    const setter = db.agents.find((a) => a.id === "setter")!;
    const r = await runAgent(db, setter, convo, "reply", db.contacts.find((c) => c.id === convo.contactId));
    expect(r.booking).toBeDefined();
    expect(r.booking!.googleEventId).toBeUndefined();
    expect(urls.some((u) => u.includes("/events"))).toBe(false);
  });

  async function untilTimesFor(customer: string) {
    await dm("hi!", customer);
    await dm("I want to get stronger", customer);
    await dm("I never stick with a plan", customer);
  }

  it("the Channels test console marks its bookings as tests", async () => {
    // handleIncoming works on the saved data, so set booking up there.
    const { transact } = await import("@/lib/store");
    await transact(async (d) => {
      d.settings.booking = { ...d.settings.booking, enabled: true, timeZone: "UTC", noticeHours: 0 };
      d.automations = [];
    });
    const send = (text: string) => handleIncoming({ channel: "instagram", trigger: "dm", customer: "console", text }, { test: true });
    await send("hi");
    await send("stronger");
    const r = await send("no plan");
    const pick = r.convo.messages.at(-1)!.options![0];
    await send(pick);
    await send("test@example.com");
    const saved = readDb().bookings;
    expect(saved).toHaveLength(1);
    expect(saved[0].test).toBe(true);
    expect(saved[0].previews?.map((p) => p.kind)).toEqual(["confirm", "owner"]);
  });
});

describe("prompt", () => {
  it("explains booking to the agent only when booking is on", () => {
    const setter = db.agents.find((a) => a.id === "setter")!;
    const convo = db.conversations[0];
    expect(buildInstructions(setter, db.settings, convo, "reply")).toContain("find_times");
    db.settings.booking.enabled = false;
    expect(buildInstructions(setter, db.settings, convo, "reply")).not.toContain("find_times");
  });
});
