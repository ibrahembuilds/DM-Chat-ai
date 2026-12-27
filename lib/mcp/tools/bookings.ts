import { z } from "zod";
import { GET as getBookings, POST as cancel } from "@/app/api/bookings/route";
import { createBooking, openTimes, rescheduleBooking } from "../../booking/book";
import { calendarFor, googleReady } from "../../booking/calendar";
import { sendDueEmails } from "../../booking/email";
import { bookingRow } from "../../booking/server";
import { emailReady } from "../../email/send";
import { readDb, transact } from "../../store";
import type { Booking } from "../../types";
import { call, find, page, tool, ToolError, type Tool } from "./kit";

const DAY = 24 * 60 * 60_000;
const start = z.iso.datetime({ offset: true }).describe("A start time from get_free_times");
const utc = (s: string) => new Date(s).toISOString();
const show = ({ previews, sent, ...b }: Omit<Booking, "manageToken" | "tries">) => ({ ...b, emailsSent: sent, ...(previews?.length ? { emailsNotSent: "Email isn't set up, so these were only kept as a preview in the app." } : {}) });

/** Says plainly when a booking stays inside the app. */
const setup = () => {
  const db = readDb();
  return [
    ...(googleReady(db) ? [] : ["Google Calendar isn't connected: free times ignore the owner's real calendar, and no calendar event or Meet link is made."]),
    ...(emailReady(db) ? [] : ["Email isn't set up: nobody gets a confirmation or reminder."]),
  ];
};

export const bookingTools: Tool[] = [
  tool({
    name: "list_bookings",
    title: "List booked calls",
    kind: "read",
    description: "Booked calls with name, email, answers and Meet link. Times are in UTC; time_zone is the owner's.",
    input: z.strictObject({
      when: z.enum(["upcoming", "past", "cancelled", "all"]).default("upcoming"),
      limit: z.number().int().min(1).max(100).default(25),
      offset: z.number().int().min(0).default(0),
    }),
    async run(i, ctx) {
      const now = new Date().toISOString();
      const rows = (await call<Omit<Booking, "manageToken" | "tries">[]>(ctx, getBookings)).filter((b) =>
        i.when === "all" ? true : i.when === "cancelled" ? b.status === "cancelled" : b.status === "confirmed" && (i.when === "upcoming" ? b.end >= now : b.end < now),
      );
      if (i.when === "upcoming") rows.reverse(); // the next call first
      const p = page(rows, i);
      return { timeZone: readDb().settings.booking.timeZone, notes: setup(), ...p, items: p.items.map(show) };
    },
  }),
  tool({
    name: "get_free_times",
    title: "Find free times for a call",
    kind: "read",
    description: "Free start times, from the opening hours in Settings minus what's already booked and what's on the owner's Google Calendar.",
    input: z.strictObject({
      from: z.iso.datetime({ offset: true }).optional().describe("Leave out for now"),
      days: z.number().int().min(1).max(14).default(7),
    }),
    async run(i) {
      const db = structuredClone(readDb());
      const from = i.from ? Date.parse(i.from) : Date.now();
      const s = db.settings.booking;
      const times = await openTimes(db, calendarFor(db, "dry"), undefined, { from: new Date(from).toISOString(), to: new Date(from + i.days * DAY).toISOString() });
      return { call: s.title, lengthMinutes: s.lengthMin, timeZone: s.timeZone, notes: setup(), times };
    },
  }),
  tool({
    name: "book_call",
    title: "Book a call for a customer",
    kind: "send",
    description: "Books a free time on the owner's calendar. The customer gets a confirmation email and reminders. Ask them for their email first.",
    input: z.strictObject({ start, name: z.string().trim().min(1).max(100), email: z.email(), contact_id: z.string().optional().describe("If they're already a contact"), time_zone: z.string().max(60).optional().describe("The customer's, e.g. Asia/Dubai") }),
    async run(i) {
      const row = await transact(async (db) => {
        if (i.contact_id) find(db.contacts, i.contact_id, "contact", "list_contacts");
        const b = await createBooking(db, calendarFor(db, "live"), { start: utc(i.start), name: i.name, email: i.email, contactId: i.contact_id, timeZone: i.time_zone, source: "page" });
        await sendDueEmails(db, new Date().toISOString());
        return bookingRow(b);
      });
      return { ...show(row), notes: setup() };
    },
  }),
  tool({
    name: "change_booking",
    title: "Move or cancel a booked call",
    kind: "send",
    description: "Moves a call to another free time, or cancels it. The customer is emailed, and the calendar is updated.",
    input: z.strictObject({ id: z.string().min(1).describe("From list_bookings"), action: z.enum(["move", "cancel"]), start: start.optional().describe("move: the new start time, from get_free_times") }),
    async run(i, ctx) {
      find(readDb().bookings, i.id, "booking", "list_bookings");
      if (i.action === "cancel") return show(await call(ctx, cancel, { body: { id: i.id } }));
      if (!i.start) throw new ToolError("Say the new start time.");
      const row = await transact(async (db) => {
        const b = await rescheduleBooking(db, calendarFor(db, "live"), find(db.bookings, i.id, "booking", "list_bookings"), utc(i.start!));
        await sendDueEmails(db, new Date().toISOString());
        return bookingRow(b);
      });
      return show(row);
    },
  }),
];
