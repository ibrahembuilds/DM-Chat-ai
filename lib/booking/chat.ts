import type { Db } from "../types";
import { openTimes } from "./book";
import type { CalendarPort } from "./calendar";
import { pickSpread } from "./slots";
import { slotLabel, utcToZoned } from "./time";

// Booking inside a chat: offering times as buttons and understanding which one the customer picked.
// Customers tap a button, so their message is the label itself ("Tue 1 Dec, 09:00").

/** How agents book: "live" uses the real calendar, "dry" (every test) never creates anything. */
export type BookingMode = { calendar: "live" | "dry"; test?: boolean };

export const label = (db: Db, iso: string) => slotLabel(iso, db.settings.booking.timeZone);

/** Up to three free times, on different days when possible. `day` ("YYYY-MM-DD") narrows it to one day. */
export async function offerTimes(db: Db, port: CalendarPort, day?: string) {
  const zone = db.settings.booking.timeZone;
  let slots = await openTimes(db, port);
  if (day) slots = slots.filter((s) => utcToZoned(s, zone).date === day);
  return pickSpread(slots, 3, zone);
}

/** The free time a message refers to: a label we offered, or an ISO time. Null if it isn't free (or isn't a time). */
export async function resolveTime(db: Db, port: CalendarPort, text: string) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const slots = await openTimes(db, port);
  const iso = Date.parse(text.trim());
  if (/^\d{4}-\d{2}-\d{2}T/.test(text.trim()) && !Number.isNaN(iso)) return slots.find((s) => Date.parse(s) === iso) ?? null;
  return slots.find((s) => t.includes(label(db, s).toLowerCase())) ?? null;
}

/** Finds an email address inside a message like "sure, it's jess@example.com". */
export const emailIn = (text: string) => text.match(/[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[a-z]{2,}/i)?.[0] ?? null;
