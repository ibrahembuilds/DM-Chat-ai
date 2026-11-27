import type { Db } from "../types";
import { GoogleError, deleteEvent, freeBusy, insertEvent } from "./google";
import type { Busy } from "./slots";
import { addDays, utcToZoned, zonedToUtc } from "./time";

// Everything that books goes through a CalendarPort, so tests can never touch a real calendar.
//   google — the owner's Google Calendar (when connected)
//   demo   — no Google yet: a sample calendar with a lunch break; nothing leaves the app
//   dry    — tests (Agents → Test, the automation test panel): reads busy times, creates nothing

export type NewEvent = { summary: string; description: string; start: string; end: string; attendeeEmail: string; requestId: string };

export interface CalendarPort {
  kind: "google" | "demo" | "dry";
  busy(from: string, to: string): Promise<Busy[]>;
  create(e: NewEvent): Promise<{ eventId?: string; meetUrl?: string }>;
  remove(eventId: string): Promise<void>;
}

export const googleReady = (db: Db) => Boolean(db.google.clientId && db.google.refreshToken && !db.google.error);

/** The sample calendar: busy 12:00–13:00 every day, in the owner's time zone. */
function demoBusy(db: Db, from: string, to: string): Busy[] {
  const zone = db.settings.booking.timeZone;
  const out: Busy[] = [];
  const last = utcToZoned(to, zone).date;
  for (let d = utcToZoned(from, zone).date, i = 0; d <= last && i < 400; d = addDays(d, 1), i++) {
    out.push({ start: zonedToUtc(d, "12:00", zone), end: zonedToUtc(d, "13:00", zone) });
  }
  return out;
}

/** Runs a Google call; if Google no longer accepts our token, note it so Settings can ask to reconnect. */
async function guarded<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof GoogleError && err.revoked) db.google.error = err.message;
    throw err;
  }
}

export function calendarFor(db: Db, mode: "live" | "dry"): CalendarPort {
  const google = googleReady(db);
  const busy = (from: string, to: string) => (google ? guarded(db, () => freeBusy(db.google, from, to)) : Promise.resolve(demoBusy(db, from, to)));
  if (mode === "dry") return { kind: "dry", busy, create: async () => ({}), remove: async () => {} };
  if (!google) return { kind: "demo", busy, create: async () => ({}), remove: async () => {} };
  return {
    kind: "google",
    busy,
    create: (e) => guarded(db, () => insertEvent(db.google, e)),
    remove: (id) => guarded(db, () => deleteEvent(db.google, id)),
  };
}
