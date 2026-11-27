import { describe, expect, it } from "vitest";
import { addDays, slotLabel, utcToZoned, zonedToUtc } from "@/lib/booking/time";

describe("time zones", () => {
  it("turns a wall time in a zone into UTC", () => {
    expect(zonedToUtc("2026-12-01", "09:00", "Asia/Dubai")).toBe("2026-12-01T05:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "09:00", "UTC")).toBe("2026-12-01T09:00:00.000Z");
  });

  it("follows daylight saving changes", () => {
    expect(zonedToUtc("2026-03-07", "09:00", "America/New_York")).toBe("2026-03-07T14:00:00.000Z");
    expect(zonedToUtc("2026-03-08", "09:00", "America/New_York")).toBe("2026-03-08T13:00:00.000Z");
    expect(zonedToUtc("2026-10-31", "09:00", "America/New_York")).toBe("2026-10-31T13:00:00.000Z");
    expect(zonedToUtc("2026-11-01", "09:00", "America/New_York")).toBe("2026-11-01T14:00:00.000Z");
    expect(zonedToUtc("2026-03-29", "09:00", "Europe/London")).toBe("2026-03-29T08:00:00.000Z");
  });

  it("reads a UTC time as a wall time in a zone", () => {
    expect(utcToZoned("2026-12-01T05:00:00.000Z", "Asia/Dubai")).toEqual({ date: "2026-12-01", time: "09:00", weekday: 2 });
    expect(utcToZoned("2026-12-01T02:30:00.000Z", "America/New_York")).toEqual({ date: "2026-11-30", time: "21:30", weekday: 1 });
  });

  it("adds days to a date across month and year ends", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("labels a time for people", () => {
    expect(slotLabel("2026-12-01T05:00:00.000Z", "Asia/Dubai")).toBe("Tue 1 Dec, 09:00");
  });
});
