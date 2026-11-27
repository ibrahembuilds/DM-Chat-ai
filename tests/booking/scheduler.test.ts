import { beforeEach, describe, expect, it } from "vitest";
import { createBooking, openTimes } from "@/lib/booking/book";
import { calendarFor } from "@/lib/booking/calendar";
import { tick } from "@/lib/scheduler";
import { readDb, transact } from "@/lib/store";
import { useTempDataDir } from "../knowledge/helpers";

beforeEach(() => {
  useTempDataDir();
});

describe("scheduler", () => {
  it("sends booking emails on its next tick (as previews in demo mode), and is quiet after", async () => {
    await transact(async (db) => {
      db.settings.booking = { ...db.settings.booking, enabled: true, timeZone: "UTC", noticeHours: 0, daysAhead: 60 };
      const [first] = await openTimes(db, calendarFor(db, "live"));
      await createBooking(db, calendarFor(db, "live"), { start: first, name: "Jess", email: "jess@example.com", source: "page" });
    });
    expect(await tick()).toBe(2);
    expect(readDb().bookings[0].previews?.map((p) => p.kind)).toEqual(["confirm", "owner"]);
    expect(await tick()).toBe(0);
  });
});
