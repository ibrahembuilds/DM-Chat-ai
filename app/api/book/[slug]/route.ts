import { connection } from "next/server";
import { BookingError, createBooking } from "@/lib/booking/book";
import { calendarFor } from "@/lib/booking/calendar";
import { sendDueEmails } from "@/lib/booking/email";
import { clientIp, guardBooking, noteBooking } from "@/lib/booking/guard";
import { rememberSite } from "@/lib/booking/server";
import { readDb, transact } from "@/lib/store";
import type { Db } from "@/lib/types";

type Ctx = { params: Promise<{ slug: string }> };

const pageOf = (db: Db, slug: string) => (db.settings.booking.enabled && db.settings.booking.slug === slug ? db.settings.booking : null);

/** What the public booking page shows. Nothing private. */
export async function GET(_req: Request, ctx: Ctx) {
  await connection();
  const db = readDb();
  const s = pageOf(db, (await ctx.params).slug);
  if (!s) return Response.json({ error: "This booking page isn't available." }, { status: 404 });
  return Response.json({ business: db.settings.businessName, title: s.title, lengthMin: s.lengthMin, timeZone: s.timeZone, daysAhead: s.daysAhead, questions: s.questions });
}

/** Book a call from the public page. */
export async function POST(req: Request, ctx: Ctx) {
  const { slug } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { start?: string; name?: string; email?: string; answers?: Record<string, string>; timeZone?: string; website?: string };
  const ip = clientIp(req);
  try {
    const result = await transact(async (db) => {
      const s = pageOf(db, slug);
      if (!s) throw new BookingError("This booking page isn't available.");
      const refused = guardBooking(db, { ip, email: String(body.email ?? ""), website: body.website });
      if (refused) throw new BookingError(refused);
      const name = String(body.name ?? "").trim();
      if (!name) throw new BookingError("Add your name.");
      const answers = Object.fromEntries(
        s.questions.map((q) => [q.id, String(body.answers?.[q.id] ?? "").trim().slice(0, 2000)] as const).filter(([, v]) => v),
      );
      const missing = s.questions.find((q) => q.required && !answers[q.id]);
      if (missing) throw new BookingError(`Please answer: ${missing.label}`);
      rememberSite(db, req);
      const b = await createBooking(db, calendarFor(db, "live"), {
        start: String(body.start ?? ""),
        name: name.slice(0, 100),
        email: String(body.email ?? "").slice(0, 200),
        answers,
        source: "page",
        timeZone: body.timeZone,
      });
      noteBooking(ip);
      await sendDueEmails(db, new Date().toISOString());
      return { token: b.manageToken, start: b.start, end: b.end, meetUrl: b.meetUrl ?? null };
    });
    return Response.json(result);
  } catch (err) {
    if (!(err instanceof BookingError)) console.error("[book]", err);
    return Response.json({ error: err instanceof BookingError ? err.message : "Couldn't book that time. Try again." }, { status: 400 });
  }
}
