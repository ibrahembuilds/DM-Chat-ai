import { connection } from "next/server";
import { publicGoogle } from "@/lib/booking/server";
import { readDb, updateDb } from "@/lib/store";
import { invalidJson, readJson } from "@/lib/http";

/** Google connection status. Never includes the client secret or tokens. */
export async function GET(req: Request) {
  await connection();
  return Response.json(publicGoogle(readDb(), req));
}

/** Save the OAuth client (Client ID + secret) or pick a calendar. A new client means connecting again. */
export async function PUT(req: Request) {
  const body = await readJson<{ clientId?: string; clientSecret?: string; calendarId?: string }>(req);
  if (!body) return invalidJson();
  const status = updateDb((db) => {
    const g = db.google;
    const clientId = body.clientId?.trim();
    if (clientId !== undefined && clientId !== g.clientId) Object.assign(g, { clientId, refreshToken: null, email: null, error: undefined });
    if (body.clientSecret?.trim()) g.clientSecret = body.clientSecret.trim();
    if (body.calendarId?.trim()) g.calendarId = body.calendarId.trim();
    return publicGoogle(db, req);
  });
  return Response.json(status);
}

/** Disconnect: forget the tokens here and ask Google to revoke them. */
export async function DELETE(req: Request) {
  const token = readDb().google.refreshToken;
  if (token) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => undefined);
  }
  const status = updateDb((db) => {
    Object.assign(db.google, { refreshToken: null, email: null, error: undefined });
    return publicGoogle(db, req);
  });
  return Response.json(status);
}
