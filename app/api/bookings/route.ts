import { connection } from "next/server";
import { BookingError, cancelBooking } from "@/lib/booking/book";
import { calendarFor } from "@/lib/booking/calendar";
import { sendDueEmails } from "@/lib/booking/email";
import { bookingRow } from "@/lib/booking/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { readDb, transact } from "@/lib/store";

/** All bookings, latest call first. */
export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => [...readDb().bookings].sort((a, b) => b.start.localeCompare(a.start)).map(bookingRow));
}

/** The owner cancels a call. The customer is emailed. */
export async function POST(req: Request) {
  const body = await readJson<{ id?: string }>(req);
  if (!body) return invalidJson();
  const { id } = body;
  try {
    const row = await transact(async (db) => {
      const b = db.bookings.find((x) => x.id === id);
      if (!b) throw new BookingError("Booking not found.");
      await cancelBooking(db, calendarFor(db, "live"), b);
      await sendDueEmails(db, new Date().toISOString());
      return bookingRow(b);
    });
    return Response.json(row);
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't cancel." }, { status: 400 });
  }
}
