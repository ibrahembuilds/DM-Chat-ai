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

const dayOf = (db: Db) => (iso: string) => utcToZoned(iso, db.settings.booking.timeZone).date;

/** First, middle and last: a morning and an afternoon choice instead of three in a row. */
const acrossDay = (slots: string[]) => (slots.length <= 3 ? slots : [slots[0], slots[Math.floor(slots.length / 2)], slots[slots.length - 1]]);

/** Up to three free times, on different days when possible. `day` ("YYYY-MM-DD") narrows it to one day. */
export async function offerTimes(db: Db, port: CalendarPort, day?: string) {
  const slots = await openTimes(db, port);
  if (day) return acrossDay(slots.filter((s) => dayOf(db)(s) === day));
  return pickSpread(slots, 3, db.settings.booking.timeZone);
}

/** What an agent knows before it answers: up to three free times on each of the next open days. */
export async function upcomingTimes(db: Db, port: CalendarPort, days = 6) {
  const byDay = Map.groupBy(await openTimes(db, port), dayOf(db));
  return [...byDay.values()].slice(0, days).flatMap(acrossDay);
}

/** Is this clock time in the text? Models write "09:00", "9:00 AM" or "9am" for the same slot. */
function hasClock(text: string, clock: string) {
  const [h, m] = clock.split(":").map(Number);
  const mm = String(m).padStart(2, "0");
  return new RegExp(`(?<!\\d)(?:0?${h}:${mm}(?!\\d)(?!\\s?[ap]\\.?m)|0?${h % 12 || 12}${m ? `:${mm}` : "(?::00)?"}\\s?${h < 12 ? "a" : "p"}\\.?m)`, "i").test(text);
}

/** "9:00 to 17:00", "9am - 5pm": opening hours, not a time to pick. */
const HOURS = /\d{1,2}(?::\d{2})?\s?(?:[ap]\.?m\.?)?\s*(?:-|–|—|to|until|till|bis|à|a|hasta|إلى)\s*\d{1,2}(?::\d{2}|\s?[ap]\.?m)/giu;

/** The free times (labels like "Tue 1 Dec, 09:00") a reply names, day and time, so the customer can tap them. */
export function timesNamed(text: string, labels: string[]) {
  const t = text.replace(HOURS, " ");
  const parts = (l: string) => l.split(/[ ,]+/); // weekday, date, month, clock
  const atTime = labels.filter((l) => hasClock(t, parts(l)[3]));
  const named = [...Map.groupBy(atTime, (l) => `${parts(l)[0]} ${parts(l)[3]}`).values()].flatMap((same) => {
    const byDate = same.filter((l) => new RegExp(`(?<![\\d:$€£])${parts(l)[1]}(?![\\d:])`).test(t));
    if (byDate.length) return byDate;
    // Just "Monday": the next one, not the one after.
    return new RegExp(`(?<!\\p{L})${parts(same[0])[0]}`, "iu").test(t) ? [same[0]] : [];
  });
  return labels.filter((l) => named.includes(l)).slice(0, 3);
}

/** The free time a message refers to: a label we offered, the same time written out in full, or an ISO time. Null if it isn't free (or isn't a time). */
export async function resolveTime(db: Db, port: CalendarPort, text: string) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const slots = await openTimes(db, port);
  const iso = Date.parse(text.trim());
  if (/^\d{4}-\d{2}-\d{2}T/.test(text.trim()) && !Number.isNaN(iso)) return slots.find((s) => Date.parse(s) === iso) ?? null;
  const exact = slots.find((s) => t.includes(label(db, s).toLowerCase()));
  if (exact) return exact;
  // "Tuesday, December 1st at 9:00 AM": the date, the month and the time all have to be there.
  return (
    slots.find((s) => {
      const [, date, month, clock] = label(db, s).split(/[ ,]+/);
      return hasClock(t, clock) && new RegExp(`(?<![\\d:])${date}(?:st|nd|rd|th)?(?![\\d:])`, "i").test(t) && new RegExp(`\\b${month}`, "i").test(t);
    }) ?? null
  );
}
