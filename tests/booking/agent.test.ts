import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAgent } from "@/lib/ai/run-agent";
import { __resetGoogleCache } from "@/lib/booking/google";
import { buildInstructions } from "@/lib/ai/prompt";
import { dmText } from "@/lib/ai/text";
import { calendarFor } from "@/lib/booking/calendar";
import { resolveTime, timesNamed, upcomingTimes } from "@/lib/booking/chat";
import { slotLabel } from "@/lib/booking/time";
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

/** Connects the setter to a model that answers with these turns: text, or a tool to call. */
function model(...turns: (string | { tool: string; args: object })[]) {
  const asked: { messages: { role: string; content: unknown }[] }[] = [];
  db.providers = [{ id: "p", kind: "compatible", name: "Test AI", apiKey: "k", baseURL: "https://ai.test/v1" }];
  for (const a of db.agents) Object.assign(a, { providerId: "p", model: "m" });
  vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    const t = turns[asked.length - 1];
    const message = typeof t === "string" ? { role: "assistant", content: t } : { role: "assistant", content: null, tool_calls: [{ id: `c${asked.length}`, type: "function", function: { name: t.tool, arguments: JSON.stringify(t.args) } }] };
    return Response.json({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, finish_reason: typeof t === "string" ? "stop" : "tool_calls", message }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  });
  return asked;
}
const free = async () => (await upcomingTimes(db, calendarFor(db, "dry"))).map((s) => slotLabel(s, "UTC"));

describe("setter books inside the chat (a real model)", () => {
  it("knows the real free times before it says anything", async () => {
    const asked = model("Hi! What brings you here?");
    await dm("can we do a call?");
    const [first] = await free();
    const instructions = JSON.stringify(asked[0].messages[0].content);
    expect(instructions).toContain(first);
    expect(instructions).toContain(`Today is ${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long" }).format(new Date())}`);
  });

  it("adds buttons when it names a free time without using the tool", async () => {
    const [first] = await free();
    model(`Sure! Does ${first} work for you?`);
    expect(lastAgent(await dm("can we do a call?")).options).toEqual([first]);
  });

  it("offers the next free times when the day they ask for is full", async () => {
    model({ tool: "find_times", args: { day: "2020-01-01" } }, "Nothing that day, but here are the next ones.");
    expect(lastAgent(await dm("1 January?")).options).toHaveLength(3);
  });

  it("books a time the model wrote out in full, and never one that isn't free", async () => {
    const [first] = await free();
    const [weekday, date, month, clock] = first.split(/[ ,]+/);
    model({ tool: "book_time", args: { time: `${weekday}, ${month} ${date} at ${clock}`, email: "jess@example.com" } }, "You're booked!");
    expect(lastAgent(await dm("yes, jess@example.com")).booking).toMatchObject({ status: "confirmed" });
    model({ tool: "book_time", args: { time: "Mon 1 Jan, 03:00", email: "lee@example.com" } }, "Sorry, that one is gone.");
    expect(lastAgent(await dm("3 at night", "lead.two")).booking).toBeUndefined();
    expect(db.bookings).toHaveLength(1);
  });

  it("still answers when the calendar can't be reached", async () => {
    db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "me@gmail.com", calendarId: "primary" };
    model("Hello!");
    const ai = globalThis.fetch;
    vi.stubGlobal("fetch", async (u: string, init: RequestInit) => {
      if (String(u).includes("google")) throw new TypeError("fetch failed");
      return ai(u, init);
    });
    expect(lastAgent(await dm("hi")).text).toBe("Hello!");
  });
});

describe("reading times", () => {
  const labels = ["Mon 28 Dec, 09:00", "Mon 28 Dec, 16:30", "Tue 29 Dec, 09:00", "Mon 4 Jan, 09:00"];
  it.each([
    ["How about Monday at 9 AM or 4:30 PM?", ["Mon 28 Dec, 09:00", "Mon 28 Dec, 16:30"]],
    ["Tuesday, December 29th, at 09:00?", ["Tue 29 Dec, 09:00"]],
    ["We're open Monday to Friday, 9:00 to 17:00.", []],
    ["We're open every day from 9am - 5pm.", []],
    ["The program costs $9 and has 28 lessons.", []],
    ["Monday at 9 PM?", []],
    ["Monday the 4th of January, 09:00?", ["Mon 4 Jan, 09:00"]],
  ])("%s", (text, found) => expect(timesNamed(text, labels)).toEqual(found));

  it("understands a label, an ISO time and a written-out time", async () => {
    const port = calendarFor(db, "dry");
    const [slot] = await upcomingTimes(db, port);
    const day = new Date(slot);
    const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(day);
    for (const text of [slotLabel(slot, "UTC"), slot, `${f({ weekday: "long" })}, ${f({ month: "long" })} ${f({ day: "numeric" })}th at ${f({ hour: "numeric", minute: "2-digit" })}`]) expect(await resolveTime(db, port, text)).toBe(slot);
    expect(await resolveTime(db, port, "tomorrow")).toBeNull();
  });
});

describe("what the customer reads", () => {
  const link = "https://cal.com/maya/intro";
  it.each([
    [`Pick a time: [Booking Link](${link})`, `Pick a time: ${link}`],
    ["Here's the booking link: [Booking Link].", `Here's the booking link: ${link}.`],
    [`Book here: [Booking Link] ${link}`, `Book here: ${link}`],
    ["Use the [booking link] to pick a time.", `Use the ${link} to pick a time.`],
    ["It's **$149**, see [the plan](https://x.example/plan)", "It's $149, see the plan: https://x.example/plan"],
    ["[Photo] noted. 2 * 3 * 4", "[Photo] noted. 2 * 3 * 4"],
  ])("%s", (text, shown) => expect(dmText(text, link)).toBe(shown));
});

describe("prompt", () => {
  it("explains booking to the agent only when booking is on", () => {
    const setter = db.agents.find((a) => a.id === "setter")!;
    const convo = db.conversations[0];
    expect(buildInstructions(setter, db.settings, convo, "reply")).toContain("find_times");
    db.settings.booking.enabled = false;
    const off = buildInstructions(setter, db.settings, convo, "reply");
    expect(off).not.toContain("find_times");
    expect(off).toContain(setter.link); // no calendar: share the link instead of inventing times
  });
});
