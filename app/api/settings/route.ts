import { connection } from "next/server";
import { cleanBooking } from "@/lib/booking/validate";
import { rememberSite } from "@/lib/booking/server";
import { readDb, updateDb } from "@/lib/store";
import type { Settings } from "@/lib/types";
import { invalidJson, readJson } from "@/lib/http";

export async function GET() {
  await connection();
  return Response.json(readDb().settings);
}

export async function PUT(req: Request) {
  const patch = await readJson<Partial<Settings>>(req);
  if (!patch) return invalidJson();
  const settings = updateDb((db) => {
    const booking = patch.booking ? cleanBooking(patch.booking as unknown as Record<string, unknown>, db.settings.booking) : db.settings.booking;
    db.settings = { ...db.settings, ...patch, channelAgents: { ...db.settings.channelAgents, ...patch.channelAgents }, booking };
    rememberSite(db, req);
    return db.settings;
  });
  return Response.json(settings);
}
