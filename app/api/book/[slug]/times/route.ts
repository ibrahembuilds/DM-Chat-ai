import { connection } from "next/server";
import { openTimes } from "@/lib/booking/book";
import { calendarFor } from "@/lib/booking/calendar";
import { readDb } from "@/lib/store";

type Ctx = { params: Promise<{ slug: string }> };
const DAY = 24 * 60 * 60_000;

/** Free start times between `from` and `to` (at most two weeks at a time). Reads the calendar; changes nothing. */
export async function GET(req: Request, ctx: Ctx) {
  await connection();
  const { slug } = await ctx.params;
  // A copy, because this request only reads.
  const db = structuredClone(readDb());
  const s = db.settings.booking;
  if (!s.enabled || s.slug !== slug) return Response.json({ error: "This booking page isn't available." }, { status: 404 });
  const url = new URL(req.url);
  const from = Date.parse(url.searchParams.get("from") ?? "") || Date.now();
  const to = Math.min(Date.parse(url.searchParams.get("to") ?? "") || from + 7 * DAY, from + 14 * DAY);
  try {
    const times = await openTimes(db, calendarFor(db, "dry"), undefined, { from: new Date(from).toISOString(), to: new Date(to).toISOString() });
    return Response.json({ times });
  } catch {
    return Response.json({ error: "The calendar can't be reached right now. Try again in a minute." }, { status: 502 });
  }
}
