import { beforeEach, describe, expect, it } from "vitest";
import { POST as manage } from "@/app/api/book/manage/[token]/route";
import { createBooking } from "@/lib/booking/book";
import { calendarFor } from "@/lib/booking/calendar";
import { offerTimes } from "@/lib/booking/chat";
import { bookingRow, publicGoogle, redirectUri, rememberSite } from "@/lib/booking/server";
import { readDb, transact } from "@/lib/store";
import type { Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

let db: Db;
beforeEach(() => {
  useTempDataDir();
  db = structuredClone(readDb());
  db.google = { clientId: "cid", clientSecret: "TOP-SECRET", refreshToken: "REFRESH-TOKEN", email: "me@gmail.com", calendarId: "primary" };
});

describe("what the browser may see", () => {
  it("the Google status never includes the secret or tokens", () => {
    const json = JSON.stringify(publicGoogle(db, new Request("http://localhost:3100/api/google")));
    expect(json).not.toContain("TOP-SECRET");
    expect(json).not.toContain("REFRESH-TOKEN");
    expect(JSON.parse(json)).toMatchObject({ connected: true, hasSecret: true, email: "me@gmail.com", redirectUri: "http://localhost:3100/api/google/callback" });
  });

  it("settings carry no Google secrets", () => {
    expect(JSON.stringify(db.settings)).not.toContain("TOP-SECRET");
  });

  it("the redirect address follows the saved site address", () => {
    db.settings.booking.siteUrl = "https://chat.example.com";
    expect(redirectUri(db, new Request("http://localhost:3100/x"))).toBe("https://chat.example.com/api/google/callback");
  });

  it("booking rows for the owner leave out the customer's secret link", () => {
    const row = bookingRow({ id: "b", status: "confirmed", start: "", end: "", name: "", email: "", answers: {}, contactId: null, conversationId: null, source: "page", manageToken: "SECRET-LINK", sent: [], createdAt: "" });
    expect(JSON.stringify(row)).not.toContain("SECRET-LINK");
  });
});

describe("the customer's own booking page", () => {
  const change = async (token: string, body: object) => {
    const r = await manage(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ token }) });
    return (await r.json()) as { status: string; token: string; start: string; error?: string };
  };

  it("cancelling after moving cancels the new time, even from the old link", async () => {
    const { token, second } = await transact(async (d) => {
      d.settings.booking.enabled = true;
      const port = calendarFor(d, "live"); // no Google connected: the sample calendar
      const [first, second] = await offerTimes(d, port);
      const b = await createBooking(d, port, { start: first, name: "Jess", email: "jess@example.com", answers: {}, source: "page" });
      return { token: b.manageToken, second };
    });
    const moved = await change(token, { action: "move", start: second });
    expect(moved).toMatchObject({ status: "confirmed", start: second });
    expect(moved.token).not.toBe(token);

    const cancelled = await change(token, { action: "cancel" });
    expect(cancelled).toMatchObject({ status: "cancelled", token: moved.token });
    expect(readDb().bookings.filter((b) => b.status === "confirmed")).toEqual([]);
  });
});

describe("the address links in emails use", () => {
  const seen = (saved: string, url: string) => {
    db.settings.booking.siteUrl = saved;
    rememberSite(db, new Request(url));
    return db.settings.booking.siteUrl;
  };

  it("is learned once, and a localhost one makes way for a real one", () => {
    expect(seen("", "http://localhost:3000/api/email")).toBe("http://localhost:3000");
    expect(seen("http://localhost:3000", "https://chat.example.com/api/email")).toBe("https://chat.example.com");
    expect(seen("https://chat.example.com", "http://localhost:3000/api/email")).toBe("https://chat.example.com");
    expect(seen("https://chat.example.com", "https://other.example.com/api/email")).toBe("https://chat.example.com");
  });
});
