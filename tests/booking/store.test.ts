import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { readDb } from "@/lib/store";
import { useTempDataDir } from "../knowledge/helpers";

let dir: string;
beforeEach(() => {
  dir = useTempDataDir();
});

describe("data version 5 (booking)", () => {
  it("new data starts with booking off, Google not connected and no bookings", () => {
    const db = readDb();
    expect(db.version).toBe(6);
    expect(db.bookings).toEqual([]);
    expect(db.google).toMatchObject({ clientId: "", clientSecret: "", refreshToken: null, email: null, calendarId: "primary" });
    expect(db.settings.booking).toMatchObject({ enabled: false, slug: "peak-form-coaching", lengthMin: 30, gapMin: 10, noticeHours: 4, daysAhead: 30, reminders: true, notifyMe: true });
    expect(db.settings.booking.hours[1]).toEqual([{ start: "09:00", end: "17:00" }]);
    expect(db.settings.booking.hours[0]).toEqual([]);
    expect(db.settings.booking.timeZone).toBeTruthy();
  });

  it("upgrades a v4 file and keeps a backup", () => {
    fs.writeFileSync(
      path.join(dir, "db.json"),
      JSON.stringify({
        version: 4,
        settings: { businessName: "Mia's Studio", businessInfo: "", autopilot: true, channelAgents: {}, widgetColor: "#000", widgetGreeting: "", assistant: { providerId: null, model: "" } },
        providers: [],
        agents: [],
        automations: [],
        contacts: [],
        conversations: [],
      }),
    );
    const db = readDb();
    expect(db.version).toBe(6);
    expect(db.settings.businessName).toBe("Mia's Studio");
    expect(db.settings.booking.slug).toBe("mias-studio");
    expect(db.bookings).toEqual([]);
    expect(fs.readdirSync(dir).some((f) => f.startsWith("db.v4-backup-"))).toBe(true);
  });
});
