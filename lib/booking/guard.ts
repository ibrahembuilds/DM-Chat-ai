import type { Db } from "../types";

// Keeps the public booking page from being used to spam the owner's calendar and Gmail.

const HOUR = 60 * 60_000;
const PER_IP_PER_HOUR = 5;
const UPCOMING_PER_EMAIL = 3;

const g = globalThis as unknown as { __dmaiBookingHits?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__dmaiBookingHits ??= new Map());

/** Tests only. */
export const __resetGuard = () => hits.clear();

/** Why this booking request is refused, or null if it may go ahead. `website` is a hidden field only bots fill in. */
export function guardBooking(db: Db, req: { ip: string; email: string; website?: string }, now = Date.now()): string | null {
  if (req.website) return "Something went wrong. Please try again.";
  const recent = (hits.get(req.ip) ?? []).filter((t) => t > now - HOUR);
  hits.set(req.ip, recent);
  if (recent.length >= PER_IP_PER_HOUR) return "Too many bookings from here. Try again in an hour.";
  const email = req.email.trim().toLowerCase();
  const upcoming = db.bookings.filter((b) => b.status === "confirmed" && b.email === email && Date.parse(b.start) > now).length;
  if (upcoming >= UPCOMING_PER_EMAIL) return `You already have ${UPCOMING_PER_EMAIL} upcoming calls. Change them from your confirmation emails.`;
  return null;
}

/** Call after a booking from this address went through. */
export function noteBooking(ip: string, now = Date.now()) {
  hits.set(ip, [...(hits.get(ip) ?? []), now]);
}

/** The visitor's address, as seen through a proxy if there is one. */
export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
}
