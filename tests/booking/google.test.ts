import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleError, __resetGoogleCache, authUrl, deleteEvent, exchangeCode, freeBusy, insertEvent, listCalendars, sendMail } from "@/lib/booking/google";
import { buildMime } from "@/lib/booking/mime";
import type { GoogleConnection } from "@/lib/types";

const conn: GoogleConnection = { clientId: "cid", clientSecret: "secret", refreshToken: "rt", email: "me@gmail.com", calendarId: "primary" };

type Call = { url: string; method: string; body: string };
let calls: Call[] = [];
let reply: (url: string) => Response;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  __resetGoogleCache();
  reply = (url) => (url.includes("oauth2.googleapis.com/token") ? json({ access_token: "at", expires_in: 3600 }) : json({}));
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? "GET", body: typeof init.body === "string" ? init.body : String(init.body ?? "") });
    return reply(url);
  });
});
afterEach(() => vi.unstubAllGlobals());

const decode = (raw: string) => Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

describe("Google sign-in", () => {
  it("builds the consent URL with offline access and the scopes we need", () => {
    const u = new URL(authUrl(conn, "http://localhost:3100/api/google/callback", "st8"));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("client_id")).toBe("cid");
    expect(u.searchParams.get("redirect_uri")).toBe("http://localhost:3100/api/google/callback");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("state")).toBe("st8");
    expect(u.searchParams.get("scope")).toContain("https://www.googleapis.com/auth/gmail.send");
    expect(u.searchParams.get("scope")).toContain("https://www.googleapis.com/auth/calendar.events");
  });

  it("swaps the code for a refresh token and reads the account email", async () => {
    reply = (url) =>
      url.includes("/token") ? json({ access_token: "at", refresh_token: "new-rt", expires_in: 3600 }) : json({ email: "owner@gmail.com" });
    const r = await exchangeCode(conn, "the-code", "http://localhost:3100/api/google/callback");
    expect(r).toEqual({ refreshToken: "new-rt", email: "owner@gmail.com", scopes: [] });
    expect(calls[0].body).toContain("grant_type=authorization_code");
    expect(calls[0].body).toContain("code=the-code");
    expect(calls[1].url).toBe("https://openidconnect.googleapis.com/v1/userinfo");
  });

  it("reuses an access token until it expires", async () => {
    reply = (url) => (url.includes("/token") ? json({ access_token: "at", expires_in: 3600 }) : json({ calendars: { primary: { busy: [] } } }));
    await freeBusy(conn, "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z");
    await freeBusy(conn, "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z");
    expect(calls.filter((c) => c.url.includes("/token"))).toHaveLength(1);
  });

  it("says so plainly when access was removed", async () => {
    reply = () => json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400);
    const err = await freeBusy(conn, "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z").catch((e) => e);
    expect(err).toBeInstanceOf(GoogleError);
    expect(err.revoked).toBe(true);
    expect(err.message).toBe("Google access was removed. Reconnect Google in Settings.");
  });
});

describe("Google Calendar", () => {
  it("reads busy times", async () => {
    reply = (url) =>
      url.includes("/token") ? json({ access_token: "at", expires_in: 3600 }) : json({ calendars: { primary: { busy: [{ start: "2026-12-01T09:00:00Z", end: "2026-12-01T10:00:00Z" }] } } });
    expect(await freeBusy(conn, "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z")).toEqual([{ start: "2026-12-01T09:00:00Z", end: "2026-12-01T10:00:00Z" }]);
    const call = calls.find((c) => c.url.includes("freeBusy"))!;
    expect(call.method).toBe("POST");
    expect(JSON.parse(call.body).items).toEqual([{ id: "primary" }]);
  });

  it("creates an event with a Google Meet link and invites the customer", async () => {
    reply = (url) => (url.includes("/token") ? json({ access_token: "at", expires_in: 3600 }) : json({ id: "ev1", hangoutLink: "https://meet.google.com/abc-defg-hij" }));
    const r = await insertEvent(conn, { summary: "Free call", description: "Booked in chat", start: "2026-12-01T09:00:00.000Z", end: "2026-12-01T09:30:00.000Z", attendeeEmail: "jess@example.com", requestId: "b1" });
    expect(r).toEqual({ eventId: "ev1", meetUrl: "https://meet.google.com/abc-defg-hij" });
    const call = calls.find((c) => c.url.includes("/events"))!;
    expect(call.url).toContain("/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all");
    const body = JSON.parse(call.body);
    expect(body.attendees).toEqual([{ email: "jess@example.com" }]);
    expect(body.conferenceData.createRequest).toEqual({ requestId: "b1", conferenceSolutionKey: { type: "hangoutsMeet" } });
  });

  it("deletes an event and tells the guest", async () => {
    reply = (url) => (url.includes("/token") ? json({ access_token: "at", expires_in: 3600 }) : new Response(null, { status: 204 }));
    await deleteEvent(conn, "ev1");
    const call = calls.find((c) => c.url.includes("/events/"))!;
    expect(call.method).toBe("DELETE");
    expect(call.url).toContain("/calendars/primary/events/ev1?sendUpdates=all");
  });

  it("lists calendars the owner can write to", async () => {
    reply = (url) =>
      url.includes("/token")
        ? json({ access_token: "at", expires_in: 3600 })
        : json({ items: [{ id: "primary-id", summary: "Me", primary: true, accessRole: "owner" }, { id: "hol", summary: "Holidays", accessRole: "reader" }] });
    expect(await listCalendars(conn)).toEqual([{ id: "primary-id", name: "Me", primary: true }]);
  });
});

describe("Gmail", () => {
  it("sends a message as the owner", async () => {
    await sendMail(conn, { to: "jess@example.com", subject: "Your call is booked", text: "See you!" });
    const call = calls.find((c) => c.url.includes("gmail.googleapis.com"))!;
    expect(call.url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const mime = decode(JSON.parse(call.body).raw);
    expect(mime).toContain("To: jess@example.com");
    expect(mime).toContain("Subject: Your call is booked");
  });

  it("encodes non-English subjects and blocks header injection", () => {
    const mime = decode(buildMime({ to: "a@b.com\r\nBcc: evil@x.com", subject: "تم حجز مكالمتك", text: "مرحبا", html: "<p>مرحبا</p>" }));
    expect(mime).toMatch(/Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=/);
    expect(mime).not.toMatch(/^Bcc:/m);
    expect(mime).toContain("multipart/alternative");
  });
});
