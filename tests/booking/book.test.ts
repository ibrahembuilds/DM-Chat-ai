import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingError, cancelBooking, createBooking, openTimes, rescheduleBooking } from "@/lib/booking/book";
import { calendarFor, type CalendarPort } from "@/lib/booking/calendar";
import { __resetGoogleCache } from "@/lib/booking/google";
import { readDb } from "@/lib/store";
import type { Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const NOW = "2026-11-30T00:00:00.000Z"; // Monday
const MON9 = "2026-11-30T09:00:00.000Z";

let db: Db;
beforeEach(() => {
  useTempDataDir();
  __resetGoogleCache();
  db = structuredClone(readDb());
  db.settings.booking = { ...db.settings.booking, enabled: true, timeZone: "UTC", noticeHours: 0 };
});
afterEach(() => vi.unstubAllGlobals());

/** A port that remembers what it was asked to do. */
function fakePort(): CalendarPort & { created: unknown[]; removed: string[] } {
  const created: unknown[] = [];
  const removed: string[] = [];
  return {
    kind: "google",
    created,
    removed,
    busy: async () => [],
    create: async (e) => (created.push(e), { eventId: `ev${created.length}`, meetUrl: "https://meet.google.com/x" }),
    remove: async (id) => void removed.push(id),
  };
}

describe("open times", () => {
  it("leaves out calls already booked here and the demo lunch break", async () => {
    const port = calendarFor(db, "live");
    expect(port.kind).toBe("demo");
    const before = await openTimes(db, port, NOW);
    expect(before).toContain(MON9);
    expect(before).not.toContain("2026-11-30T12:00:00.000Z");
    await createBooking(db, port, { start: MON9, name: "Jess", email: "jess@example.com", source: "page" }, NOW);
    expect(await openTimes(db, port, NOW)).not.toContain(MON9);
  });
});

describe("createBooking", () => {
  it("books the call, saves the contact and moves the chat to Call booked", async () => {
    const convo = db.conversations[0];
    const port = fakePort();
    const b = await createBooking(db, port, { start: MON9, name: "Jess", email: "Jess@Example.com", source: "chat", conversationId: convo.id, contactId: convo.contactId }, NOW);
    expect(b).toMatchObject({ status: "confirmed", start: MON9, end: "2026-11-30T09:30:00.000Z", email: "jess@example.com", googleEventId: "ev1", meetUrl: "https://meet.google.com/x" });
    expect(b.manageToken).toMatch(/^[a-z0-9]{32}$/);
    expect(db.bookings).toHaveLength(1);
    expect(convo.stage).toBe("booked");
    expect(db.contacts.find((c) => c.id === convo.contactId)?.email).toBe("jess@example.com");
    expect(port.created[0]).toMatchObject({ attendeeEmail: "jess@example.com", start: MON9 });
  });

  it("links a page booking to an existing contact by email, or creates one", async () => {
    const priya = db.contacts.find((c) => c.email === "priya@example.com")!;
    const a = await createBooking(db, fakePort(), { start: MON9, name: "Priya", email: "PRIYA@example.com", source: "page" }, NOW);
    expect(a.contactId).toBe(priya.id);
    const b = await createBooking(db, fakePort(), { start: "2026-11-30T10:00:00.000Z", name: "New Person", email: "new@example.com", source: "page" }, NOW);
    expect(db.contacts.find((c) => c.id === b.contactId)).toMatchObject({ name: "New Person", email: "new@example.com" });
  });

  it("never double books", async () => {
    const port = fakePort();
    await createBooking(db, port, { start: MON9, name: "A", email: "a@example.com", source: "page" }, NOW);
    await expect(createBooking(db, port, { start: MON9, name: "B", email: "b@example.com", source: "page" }, NOW)).rejects.toThrow("That time was just taken. Pick another.");
    const busyPort = { ...fakePort(), busy: async () => [{ start: "2026-11-30T10:00:00.000Z", end: "2026-11-30T11:00:00.000Z" }] };
    await expect(createBooking(db, busyPort, { start: "2026-11-30T10:00:00.000Z", name: "C", email: "c@example.com", source: "page" }, NOW)).rejects.toBeInstanceOf(BookingError);
    expect(db.bookings).toHaveLength(1);
  });

  it("asks for a real email", async () => {
    await expect(createBooking(db, fakePort(), { start: MON9, name: "A", email: "nope", source: "page" }, NOW)).rejects.toThrow("Add a valid email so we can send the details.");
  });

  it("marks test console bookings so they're easy to spot", async () => {
    const port = fakePort();
    const b = await createBooking(db, port, { start: MON9, name: "A", email: "a@example.com", source: "chat", test: true }, NOW);
    expect(b.test).toBe(true);
    expect((port.created[0] as { summary: string }).summary).toMatch(/^\[Test\] /);
  });
});

describe("test runs never touch Google", () => {
  it("reads busy times but creates nothing", async () => {
    db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "me@gmail.com", calendarId: "primary" };
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      urls.push(String(u));
      return new Response(JSON.stringify(String(u).includes("/token") ? { access_token: "at", expires_in: 3600 } : { calendars: { primary: { busy: [] } } }), { status: 200 });
    });
    const port = calendarFor(db, "dry");
    expect(port.kind).toBe("dry");
    const b = await createBooking(db, port, { start: MON9, name: "A", email: "a@example.com", source: "chat" }, NOW);
    expect(b.googleEventId).toBeUndefined();
    expect(urls.some((u) => u.includes("/events"))).toBe(false);
  });

  it("notes when Google access was removed", async () => {
    db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "me@gmail.com", calendarId: "primary" };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
    await expect(openTimes(db, calendarFor(db, "live"), NOW)).rejects.toThrow("Reconnect Google");
    expect(db.google.error).toBe("Google access was removed. Reconnect Google in Settings.");
    expect(calendarFor(db, "live").kind).toBe("demo");
  });
});

describe("cancel and reschedule", () => {
  it("cancels and removes the calendar event", async () => {
    const port = fakePort();
    const b = await createBooking(db, port, { start: MON9, name: "A", email: "a@example.com", source: "page" }, NOW);
    await cancelBooking(db, port, b, NOW);
    expect(b.status).toBe("cancelled");
    expect(port.removed).toEqual(["ev1"]);
    expect(await openTimes(db, port, NOW)).toContain(MON9);
  });

  it("moves a call to a new time, even right next to the old one", async () => {
    const port = fakePort();
    const old = await createBooking(db, port, { start: MON9, name: "A", email: "a@example.com", source: "page", answers: { goal: "strength" } }, NOW);
    const moved = await rescheduleBooking(db, port, old, "2026-11-30T09:30:00.000Z", NOW);
    expect(moved).toMatchObject({ status: "confirmed", start: "2026-11-30T09:30:00.000Z", answers: { goal: "strength" } });
    expect(old).toMatchObject({ status: "cancelled", movedTo: moved.id });
    expect(port.removed).toEqual(["ev1"]);
  });
});
