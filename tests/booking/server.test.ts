import { beforeEach, describe, expect, it } from "vitest";
import { bookingRow, publicGoogle, redirectUri } from "@/lib/booking/server";
import { readDb } from "@/lib/store";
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
