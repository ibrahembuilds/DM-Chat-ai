import crypto from "node:crypto";
import { connection } from "next/server";
import { authUrl } from "@/lib/booking/google";
import { redirectUri, rememberSite } from "@/lib/booking/server";
import { readDb, updateDb } from "@/lib/store";

/** Sends the owner to Google's consent page. A random `state` in a cookie proves the answer comes back to them. */
export async function GET(req: Request) {
  await connection();
  const db = readDb();
  if (!db.google.clientId || !db.google.clientSecret) {
    return Response.redirect(new URL("/settings?google=missing#google", req.url));
  }
  updateDb((d) => rememberSite(d, req));
  const state = crypto.randomBytes(16).toString("hex");
  const res = Response.redirect(authUrl(db.google, redirectUri(db, req), state));
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", `dmai_google_state=${state}; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=600`);
  return new Response(null, { status: 302, headers });
}
