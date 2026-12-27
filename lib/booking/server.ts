import { isLocalAddress, publicOrigin } from "../http";
import type { Booking, Db } from "../types";
import { googleReady } from "./calendar";
import { canReadMail, canUseSheets } from "./google";

// Small helpers shared by the booking API routes.

/** This app's public address: the one saved in Settings, or the address this request came in on. */
export const siteOrigin = (db: Db, req: Request) => (db.settings.booking.siteUrl || publicOrigin(req)).replace(/\/+$/, "");

/** Where Google sends the owner back after they approve. Must match the URL added in Google Cloud. */
export const redirectUri = (db: Db, req: Request) => `${siteOrigin(db, req)}/api/google/callback`;

/**
 * Remember the public address, so emails sent later have working links. A saved localhost address makes way for a real one
 * (set up at home, then moved to a server). Only call it from the owner's own requests: anyone can put any address in theirs.
 */
export function rememberSite(db: Db, req: Request) {
  const saved = db.settings.booking.siteUrl;
  const seen = publicOrigin(req);
  if (!saved || (isLocalAddress(saved) && !isLocalAddress(seen))) db.settings.booking.siteUrl = seen;
}

/** The Google connection as the browser may see it: never the secret or tokens. */
export function publicGoogle(db: Db, req: Request) {
  const g = db.google;
  return {
    clientId: g.clientId,
    hasSecret: Boolean(g.clientSecret),
    connected: googleReady(db),
    canSheets: canUseSheets(g),
    canReadMail: canReadMail(g),
    email: g.email,
    calendarId: g.calendarId,
    error: g.error ?? null,
    redirectUri: redirectUri(db, req),
  };
}

/** What the owner sees in the Bookings list. */
export function bookingRow(b: Booking) {
  const { manageToken, tries, ...rest } = b;
  void manageToken;
  void tries;
  return rest;
}

/** What a customer sees on their manage page. */
export function manageView(db: Db, b: Booking) {
  const moved = b.movedTo ? db.bookings.find((x) => x.id === b.movedTo) : undefined;
  const s = db.settings.booking;
  return {
    business: db.settings.businessName,
    title: s.title,
    slug: s.slug,
    lengthMin: s.lengthMin,
    daysAhead: s.daysAhead,
    name: b.name,
    start: b.start,
    end: b.end,
    status: b.status,
    meetUrl: b.meetUrl ?? null,
    timeZone: b.timeZone ?? s.timeZone,
    movedTo: moved ? { token: moved.manageToken, start: moved.start } : null,
  };
}
