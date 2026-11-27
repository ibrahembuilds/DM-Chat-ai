import { describe, expect, it } from "vitest";
import { defaultBooking } from "@/lib/booking/defaults";
import { freeSlots, pickSpread } from "@/lib/booking/slots";
import type { BookingSettings } from "@/lib/types";

const MON = "2026-11-30"; // a Monday
const rules = (over: Partial<BookingSettings> = {}): BookingSettings => {
  const day = [{ start: "09:00", end: "11:00" }];
  return { ...defaultBooking("x"), timeZone: "UTC", lengthMin: 30, gapMin: 10, noticeHours: 4, daysAhead: 7, hours: { 0: [], 1: day, 2: day, 3: day, 4: day, 5: day, 6: [] }, ...over };
};
const at = (d: string, t: string) => `${d}T${t}:00.000Z`;
const on = (slots: string[], date: string) => slots.filter((s) => s.startsWith(date)).map((s) => s.slice(11, 16));

describe("freeSlots", () => {
  it("steps through opening hours by the call length", () => {
    expect(on(freeSlots(rules(), [], at(MON, "00:00")), MON)).toEqual(["09:00", "09:30", "10:00", "10:30"]);
  });

  it("keeps a gap around busy times", () => {
    const busy = [{ start: at(MON, "09:45"), end: at(MON, "10:15") }];
    expect(on(freeSlots(rules(), busy, at(MON, "00:00")), MON)).toEqual(["09:00", "10:30"]);
  });

  it("respects the shortest notice and how far ahead people can book", () => {
    expect(on(freeSlots(rules(), [], at(MON, "08:00")), MON)).toEqual([]);
    expect(freeSlots(rules(), [], at(MON, "08:00"))[0]).toBe(at("2026-12-01", "09:00"));
    const oneDay = freeSlots(rules({ daysAhead: 1, noticeHours: 0 }), [], at(MON, "00:00"));
    expect(oneDay.every((s) => s.startsWith(MON))).toBe(true);
  });

  it("is closed on days without hours", () => {
    expect(on(freeSlots(rules(), [], at(MON, "00:00")), "2026-12-05")).toEqual([]);
  });

  it("drops a call that would end after closing", () => {
    const day = [{ start: "09:00", end: "10:45" }];
    const r = rules({ hours: { 0: [], 1: day, 2: day, 3: day, 4: day, 5: day, 6: [] } });
    expect(on(freeSlots(r, [], at(MON, "00:00")), MON)).toEqual(["09:00", "09:30", "10:00"]);
  });

  it("uses the owner's time zone across a daylight saving change", () => {
    const slots = freeSlots(rules({ timeZone: "America/New_York", noticeHours: 0 }), [], "2026-10-30T00:00:00.000Z");
    expect(slots[0]).toBe("2026-10-30T13:00:00.000Z"); // Fri 09:00 EDT
    expect(slots.find((s) => s.startsWith("2026-11-02"))).toBe("2026-11-02T14:00:00.000Z"); // Mon 09:00 EST
  });

  it("can be limited to a range", () => {
    const slots = freeSlots(rules(), [], at(MON, "00:00"), { from: at("2026-12-01", "00:00"), to: at("2026-12-02", "00:00") });
    expect(slots).toEqual(["09:00", "09:30", "10:00", "10:30"].map((t) => at("2026-12-01", t)));
  });
});

describe("pickSpread", () => {
  it("offers times on different days first", () => {
    const slots = freeSlots(rules(), [], at(MON, "00:00"));
    expect(pickSpread(slots, 3, "UTC")).toEqual([at(MON, "09:00"), at("2026-12-01", "09:00"), at("2026-12-02", "09:00")]);
  });

  it("fills up from the same day when there are few days", () => {
    expect(pickSpread([at(MON, "09:00"), at(MON, "09:30"), at(MON, "10:00")], 3, "UTC")).toEqual([at(MON, "09:00"), at(MON, "09:30"), at(MON, "10:00")]);
  });
});
