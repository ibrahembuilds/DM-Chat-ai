import crypto from "node:crypto";
import { emptyContact, validFor } from "../contacts";
import { withLock } from "../lock";
import type { Booking, Db } from "../types";
import type { CalendarPort } from "./calendar";
import { freeSlots } from "./slots";
import { isTimeZone } from "./time";

// Booking, cancelling and moving calls. Works on the `db` it's given (callers save it, inside transact()),
// and talks to the calendar only through a CalendarPort.

export class BookingError extends Error {}

const DAY = 24 * 60 * 60_000;
const rid = () => crypto.randomBytes(6).toString("hex");
/** The secret in a customer's manage link: 128 random bits. */
const token = () => crypto.randomBytes(16).toString("hex");

/** Start times someone can book right now. `ignore` leaves one booking out (when moving it). */
export async function openTimes(db: Db, port: CalendarPort, now = new Date().toISOString(), range?: { from: string; to: string }, ignore?: string) {
  const rules = db.settings.booking;
  const from = range?.from ?? now;
  const to = range?.to ?? new Date(Date.parse(now) + (rules.daysAhead + 1) * DAY).toISOString();
  const ours = db.bookings.filter((b) => b.status === "confirmed" && b.id !== ignore).map((b) => ({ start: b.start, end: b.end }));
  const busy = [...(await port.busy(from, to)), ...ours];
  return freeSlots(rules, busy, now, range);
}

export type NewBooking = {
  start: string;
  name: string;
  email: string;
  answers?: Record<string, string>;
  contactId?: string | null;
  conversationId?: string | null;
  source: Booking["source"];
  test?: boolean;
  /** The customer's time zone, if we know it (booking page). */
  timeZone?: string;
};

/** One booking at a time, so two customers tapping the same time in different chats can't both get it. */
export const createBooking = (db: Db, port: CalendarPort, input: NewBooking, now = new Date().toISOString(), ignore?: string): Promise<Booking> =>
  withLock("booking", () => book(db, port, input, now, ignore));

async function book(db: Db, port: CalendarPort, input: NewBooking, now: string, ignore?: string): Promise<Booking> {
  const email = input.email.trim().toLowerCase();
  if (!validFor("email", email)) throw new BookingError("Add a valid email so we can send the details.");
  const name = input.name.trim() || email.split("@")[0];
  const rules = db.settings.booking;

  // Check again right before booking: someone else may have just taken it, here or on Google.
  const start = new Date(input.start).toISOString();
  const free = await openTimes(db, port, now, { from: start, to: start }, ignore);
  if (!free.includes(start)) throw new BookingError("That time was just taken. Pick another.");
  const end = new Date(Date.parse(start) + rules.lengthMin * 60_000).toISOString();

  const contact =
    db.contacts.find((c) => c.id === input.contactId) ??
    db.contacts.find((c) => c.email.toLowerCase() === email) ??
    (() => {
      const c = emptyContact({ name, email });
      db.contacts.push(c);
      return c;
    })();
  if (!contact.email) contact.email = email;
  if (!contact.name) contact.name = name;
  contact.updatedAt = now;

  const id = rid();
  const answers = input.answers ?? {};
  const event = await port.create({
    summary: `${input.test ? "[Test] " : ""}${rules.title} with ${name}`,
    description: [
      `Booked ${input.source === "chat" ? "in a chat" : "on your booking page"} with DM AI CHAT.`,
      `Email: ${email}`,
      ...rules.questions.filter((q) => answers[q.id]).map((q) => `${q.label}\n${answers[q.id]}`),
    ].join("\n\n"),
    start,
    end,
    attendeeEmail: email,
    requestId: id,
  });

  const booking: Booking = {
    id,
    status: "confirmed",
    start,
    end,
    name,
    email,
    answers,
    contactId: contact.id,
    conversationId: input.conversationId ?? null,
    source: input.source,
    ...(event.eventId ? { googleEventId: event.eventId } : {}),
    ...(event.meetUrl ? { meetUrl: event.meetUrl } : {}),
    manageToken: token(),
    ...(input.timeZone && isTimeZone(input.timeZone) ? { timeZone: input.timeZone } : {}),
    sent: [],
    ...(input.test ? { test: true } : {}),
    createdAt: now,
  };
  db.bookings.push(booking);

  const convo = db.conversations.find((c) => c.id === booking.conversationId);
  if (convo) {
    convo.stage = "booked";
    convo.contactId ??= contact.id;
  }
  return booking;
}

export async function cancelBooking(db: Db, port: CalendarPort, booking: Booking, now = new Date().toISOString()) {
  if (booking.status === "cancelled") return booking;
  if (booking.googleEventId) await port.remove(booking.googleEventId);
  booking.status = "cancelled";
  booking.cancelledAt = now;
  // The card in the chat shows the current status.
  for (const m of db.conversations.find((c) => c.id === booking.conversationId)?.messages ?? []) {
    if (m.booking?.id === booking.id) m.booking.status = "cancelled";
  }
  return booking;
}

/** Books the new time first, so the old call is only cancelled once the new one is safe. */
export async function rescheduleBooking(db: Db, port: CalendarPort, old: Booking, start: string, now = new Date().toISOString()) {
  if (old.status === "cancelled") throw new BookingError("This call was already cancelled. Book a new time instead.");
  const moved = await createBooking(
    db,
    port,
    { start, name: old.name, email: old.email, answers: old.answers, contactId: old.contactId, conversationId: old.conversationId, source: old.source, test: old.test, timeZone: old.timeZone },
    now,
    old.id,
  );
  await cancelBooking(db, port, old, now);
  old.movedTo = moved.id;
  return moved;
}
