import { connection } from "next/server";
import { googleReady } from "@/lib/booking/calendar";
import { GoogleError, listCalendars } from "@/lib/booking/google";
import { readDb, updateDb } from "@/lib/store";

/** Calendars the owner can book into. */
export async function GET() {
  await connection();
  const db = readDb();
  if (!googleReady(db)) return Response.json({ error: "Connect Google first." }, { status: 400 });
  try {
    return Response.json(await listCalendars(db.google));
  } catch (err) {
    if (err instanceof GoogleError && err.revoked) updateDb((d) => void (d.google.error = err.message));
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't load your calendars." }, { status: 502 });
  }
}
