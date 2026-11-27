import { beforeEach, describe, expect, it } from "vitest";
import { __resetGuard, guardBooking, noteBooking } from "@/lib/booking/guard";
import { cleanBooking } from "@/lib/booking/validate";
import { defaultBooking } from "@/lib/booking/defaults";
import { readDb } from "@/lib/store";
import type { Booking, Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

let db: Db;
beforeEach(() => {
  useTempDataDir();
  __resetGuard();
  db = structuredClone(readDb());
});

const NOW = Date.parse("2026-11-30T00:00:00.000Z");
const upcoming = (email: string, i: number): Booking => ({
  id: `b${i}`, status: "confirmed", start: new Date(NOW + (i + 1) * 86_400_000).toISOString(), end: new Date(NOW + (i + 1) * 86_400_000 + 1_800_000).toISOString(),
  name: "x", email, answers: {}, contactId: null, conversationId: null, source: "page", manageToken: `t${i}`, sent: [], createdAt: new Date(NOW).toISOString(),
});

describe("booking page guard", () => {
  it("quietly refuses bots that fill the hidden field", () => {
    expect(guardBooking(db, { ip: "1.1.1.1", email: "a@example.com", website: "http://spam" }, NOW)).toBe("Something went wrong. Please try again.");
  });

  it("limits bookings per visitor per hour", () => {
    for (let i = 0; i < 5; i++) noteBooking("1.1.1.1", NOW);
    expect(guardBooking(db, { ip: "1.1.1.1", email: "a@example.com" }, NOW)).toBe("Too many bookings from here. Try again in an hour.");
    expect(guardBooking(db, { ip: "2.2.2.2", email: "a@example.com" }, NOW)).toBeNull();
    expect(guardBooking(db, { ip: "1.1.1.1", email: "a@example.com" }, NOW + 61 * 60_000)).toBeNull();
  });

  it("limits upcoming calls per email", () => {
    db.bookings = [0, 1, 2].map((i) => upcoming("a@example.com", i));
    expect(guardBooking(db, { ip: "1.1.1.1", email: "A@example.com" }, NOW)).toBe("You already have 3 upcoming calls. Change them from your confirmation emails.");
  });
});

describe("booking settings from the browser", () => {
  const current = defaultBooking("Peak Form");

  it("keeps good values and fixes the rest", () => {
    const s = cleanBooking(
      { enabled: true, slug: "My Page!", lengthMin: 45.4, gapMin: -5, daysAhead: 9999, timeZone: "Mars/Olympus", siteUrl: "https://chat.example.com/", title: "  Intro call  " },
      current,
    );
    expect(s).toMatchObject({ enabled: true, slug: "my-page", lengthMin: 45, gapMin: 0, daysAhead: 365, timeZone: current.timeZone, siteUrl: "https://chat.example.com", title: "Intro call" });
  });

  it("only accepts real opening hours", () => {
    const s = cleanBooking({ hours: { 1: [{ start: "10:00", end: "09:00" }, { start: "13:00", end: "18:30" }], 2: [{ start: "9am", end: "5pm" }], 6: [{ start: "10:00", end: "12:00" }] } }, current);
    expect(s.hours[1]).toEqual([{ start: "13:00", end: "18:30" }]);
    expect(s.hours[2]).toEqual([]);
    expect(s.hours[6]).toEqual([{ start: "10:00", end: "12:00" }]);
    expect(s.hours[3]).toEqual(current.hours[3]);
  });

  it("refuses a site address that isn't a web address", () => {
    expect(cleanBooking({ siteUrl: "javascript:alert(1)" }, current).siteUrl).toBe(current.siteUrl);
  });
});
