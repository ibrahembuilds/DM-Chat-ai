import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetGoogleCache, appendRow, canUseSheets, createSheet, exchangeCode, insertOwnerEvent, SCOPES } from "@/lib/booking/google";
import type { GoogleConnection } from "@/lib/types";

const conn: GoogleConnection = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "me@gmail.com", calendarId: "primary" };
type Call = { url: string; method: string; body: string };
let calls: Call[];
let reply: (url: string) => Response;
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });

beforeEach(() => {
  calls = [];
  __resetGoogleCache();
  reply = (u) => (u.includes("/token") ? json({ access_token: "at", expires_in: 3600 }) : json({}));
  vi.stubGlobal("fetch", async (u: string, init: RequestInit = {}) => {
    calls.push({ url: String(u), method: init.method ?? "GET", body: String(init.body ?? "") });
    return reply(String(u));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("Sheets permission", () => {
  it("asks only for files the app creates", () => {
    expect(SCOPES).toContain("https://www.googleapis.com/auth/drive.file");
    expect(SCOPES.some((s) => s.endsWith("/auth/drive") || s.endsWith("/auth/spreadsheets"))).toBe(false);
  });

  it("remembers what the owner granted", async () => {
    reply = (u) =>
      u.includes("/token")
        ? json({ access_token: "at", refresh_token: "rt2", expires_in: 3600, scope: "openid https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send" })
        : json({ email: "me@gmail.com" });
    const r = await exchangeCode(conn, "code", "http://localhost/cb");
    expect(r.scopes).toContain("https://www.googleapis.com/auth/drive.file");
    expect(canUseSheets({ ...conn, scopes: r.scopes })).toBe(true);
    expect(canUseSheets(conn)).toBe(false);
  });
});

describe("Google Sheets", () => {
  it("creates a sheet with a header row", async () => {
    reply = (u) =>
      u.includes("/token")
        ? json({ access_token: "at", expires_in: 3600 })
        : u.endsWith("/v4/spreadsheets")
          ? json({ spreadsheetId: "sh1", spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sh1/edit" })
          : json({});
    const s = await createSheet(conn, "Leads", ["Date", "Name"]);
    expect(s).toEqual({ id: "sh1", url: "https://docs.google.com/spreadsheets/d/sh1/edit" });
    expect(JSON.parse(calls.find((c) => c.url.endsWith("/v4/spreadsheets"))!.body).properties.title).toBe("Leads");
    const append = calls.find((c) => c.url.includes(":append"))!;
    expect(JSON.parse(append.body).values).toEqual([["Date", "Name"]]);
  });

  it("appends rows as plain text, so a formula someone types stays text", async () => {
    await appendRow(conn, "sh1", ["=HYPERLINK(\"x\")", "Jess"]);
    const append = calls.find((c) => c.url.includes(":append"))!;
    expect(append.url).toContain("/v4/spreadsheets/sh1/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS");
    expect(append.method).toBe("POST");
  });
});

describe("Owner calendar events", () => {
  it("adds an event with no guests and no invites", async () => {
    reply = (u) => (u.includes("/token") ? json({ access_token: "at", expires_in: 3600 }) : json({ id: "ev9", htmlLink: "https://calendar.google.com/x" }));
    const r = await insertOwnerEvent(conn, { summary: "Call Jess", description: "From the chat", start: "2026-12-01T09:00:00.000Z", end: "2026-12-01T09:15:00.000Z" });
    expect(r).toEqual({ eventId: "ev9", url: "https://calendar.google.com/x" });
    const call = calls.find((c) => c.url.includes("/events"))!;
    expect(call.url).toContain("/calendars/primary/events?sendUpdates=none");
    expect(JSON.parse(call.body).attendees).toBeUndefined();
  });
});
