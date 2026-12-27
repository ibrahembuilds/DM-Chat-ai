import { connection } from "next/server";
import { BookingError, cancelBooking, rescheduleBooking } from "@/lib/booking/book";
import { calendarFor } from "@/lib/booking/calendar";
import { sendDueEmails } from "@/lib/booking/email";
import { manageView } from "@/lib/booking/server";
import { readDb, transact } from "@/lib/store";

type Ctx = { params: Promise<{ token: string }> };

/** A customer's own booking, found by the secret in their email link. */
export async function GET(_req: Request, ctx: Ctx) {
  await connection();
  const { token } = await ctx.params;
  const db = readDb();
  const b = db.bookings.find((x) => x.manageToken === token);
  if (!b) return Response.json({ error: "We couldn't find this booking. Check the link in your email." }, { status: 404 });
  return Response.json(manageView(db, b));
}

/** Cancel, or move to a new time. */
export async function POST(req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { action?: "cancel" | "move"; start?: string };
  try {
    const view = await transact(async (db) => {
      let b = db.bookings.find((x) => x.manageToken === token);
      // From an old email or a tab left open: they mean the call as it is now, not the time it was moved from.
      while (b?.movedTo) {
        const id = b.movedTo;
        b = db.bookings.find((x) => x.id === id);
      }
      if (!b) throw new BookingError("We couldn't find this booking.");
      if (Date.parse(b.start) < Date.now()) throw new BookingError("This call has already started, so it can't be changed here.");
      const port = calendarFor(db, "live");
      const result = body.action === "move" ? await rescheduleBooking(db, port, b, String(body.start ?? "")) : await cancelBooking(db, port, b);
      await sendDueEmails(db, new Date().toISOString());
      return { ...manageView(db, result), token: result.manageToken };
    });
    return Response.json(view);
  } catch (err) {
    return Response.json({ error: err instanceof BookingError ? err.message : "Couldn't change your booking. Try again." }, { status: 400 });
  }
}
