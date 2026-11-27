import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelBooking, createBooking, rescheduleBooking } from "@/lib/booking/book";
import { calendarFor } from "@/lib/booking/calendar";
import { dueEmails, sendDueEmails } from "@/lib/booking/email";
import { __resetGoogleCache } from "@/lib/booking/google";
import type { Mail } from "@/lib/booking/mime";
import { readDb } from "@/lib/store";
import type { Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const H = 60 * 60_000;
const START = "2026-12-03T09:00:00.000Z";
const at = (msBeforeStart: number) => new Date(Date.parse(START) - msBeforeStart).toISOString();

let db: Db;
let sent: Mail[];
const send = async (m: Mail) => void sent.push(m);

beforeEach(() => {
  useTempDataDir();
  db = structuredClone(readDb());
  db.settings.booking = { ...db.settings.booking, enabled: true, timeZone: "UTC", noticeHours: 0, siteUrl: "https://chat.example.com" };
  db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "owner@gmail.com", calendarId: "primary" };
  sent = [];
  __resetGoogleCache();
  // Busy-time lookups get an empty calendar; no test ever reaches Google.
  vi.stubGlobal("fetch", async (u: string) =>
    new Response(JSON.stringify(String(u).includes("/token") ? { access_token: "at", expires_in: 3600 } : { calendars: { primary: { busy: [] } } }), { status: 200 }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const book = (createdAt: string, extra = {}) =>
  createBooking(db, calendarFor(db, "dry"), { start: START, name: "Jess", email: "jess@example.com", source: "page", ...extra }, createdAt);

describe("booking emails", () => {
  it("sends the confirmation and the owner's notice once", async () => {
    const b = await book(at(72 * H));
    expect(await sendDueEmails(db, at(72 * H), send)).toBe(2);
    expect(sent.map((m) => m.to)).toEqual(["jess@example.com", "owner@gmail.com"]);
    expect(sent[0].subject).toContain("Booked");
    expect(sent[0].text).toContain(`https://chat.example.com/book/manage/${b.manageToken}`);
    expect(await sendDueEmails(db, at(72 * H), send)).toBe(0);
  });

  it("reminds 24 hours and 1 hour before", async () => {
    await book(at(72 * H));
    await sendDueEmails(db, at(72 * H), send);
    expect(dueEmails(db, at(30 * H)).map((d) => d.kind)).toEqual([]);
    await sendDueEmails(db, at(23 * H), send);
    await sendDueEmails(db, at(30 * 60_000), send);
    expect(sent.slice(2).map((m) => m.subject.split(":")[0])).toEqual(["Tomorrow", "In 1 hour"]);
  });

  it("skips a reminder the customer doesn't need", async () => {
    await book(at(2 * H));
    await sendDueEmails(db, at(2 * H), send);
    await sendDueEmails(db, at(30 * 60_000), send);
    expect(sent.map((m) => m.subject.split(":")[0])).toEqual(["Booked", "New booking", "In 1 hour"]);
  });

  it("tells both sides about a cancellation, then stays quiet", async () => {
    const b = await book(at(72 * H));
    await sendDueEmails(db, at(72 * H), send);
    await cancelBooking(db, calendarFor(db, "dry"), b, at(48 * H));
    await sendDueEmails(db, at(48 * H), send);
    await sendDueEmails(db, at(23 * H), send);
    expect(sent.slice(2).map((m) => [m.to, m.subject.split(":")[0]])).toEqual([
      ["jess@example.com", "Cancelled"],
      ["owner@gmail.com", "Cancelled"],
    ]);
  });

  it("a moved call only gets the new confirmation", async () => {
    const b = await book(at(72 * H));
    await sendDueEmails(db, at(72 * H), send);
    await rescheduleBooking(db, calendarFor(db, "dry"), b, "2026-12-03T10:00:00.000Z", at(70 * H));
    await sendDueEmails(db, at(70 * H), send);
    expect(sent.slice(2).map((m) => m.subject.split(":")[0])).toEqual(["Booked", "New booking"]);
  });

  it("without Google, or for test bookings, saves previews instead of sending", async () => {
    db.google.refreshToken = null;
    const b = await book(at(72 * H));
    expect(await sendDueEmails(db, at(72 * H), send)).toBe(2);
    expect(sent).toEqual([]);
    expect(b.previews?.map((p) => p.kind)).toEqual(["confirm", "owner"]);

    db.google.refreshToken = "rt";
    const t = await createBooking(db, calendarFor(db, "dry"), { start: "2026-12-04T09:00:00.000Z", name: "T", email: "t@example.com", source: "chat", test: true }, at(72 * H));
    await sendDueEmails(db, at(72 * H), send);
    expect(sent).toEqual([]);
    expect(t.previews).toHaveLength(2);
  });

  it("retries a failed email on the next run, and gives up after five tries", async () => {
    await book(at(72 * H));
    const failing = async () => {
      throw new Error("network down");
    };
    for (let i = 0; i < 5; i++) expect(await sendDueEmails(db, at(72 * H), failing)).toBe(0);
    expect(dueEmails(db, at(72 * H))).toEqual([]);
    expect(db.bookings[0].tries).toEqual({ confirm: 5, owner: 5 });
  });

  it("writes times in the customer's time zone when we know it", async () => {
    await book(at(72 * H), { timeZone: "Asia/Dubai" });
    await sendDueEmails(db, at(72 * H), send);
    expect(sent[0].text).toContain("Thu 3 Dec, 13:00 (Asia/Dubai)");
    expect(sent[1].text).toContain("Thu 3 Dec, 09:00 (UTC)");
  });
});
