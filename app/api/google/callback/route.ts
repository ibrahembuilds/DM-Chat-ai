import { connection } from "next/server";
import { GoogleError, exchangeCode } from "@/lib/booking/google";
import { redirectUri } from "@/lib/booking/server";
import { readDb, updateDb } from "@/lib/store";

/** Google sends the owner back here after they approve (or cancel). */
export async function GET(req: Request) {
  await connection();
  const url = new URL(req.url);
  const back = (q: string) => {
    const headers = new Headers({ Location: new URL(`/settings?${q}#google`, req.url).toString() });
    headers.append("Set-Cookie", "dmai_google_state=; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=0");
    return new Response(null, { status: 302, headers });
  };
  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)dmai_google_state=([a-f0-9]+)/)?.[1];
  if (!cookie || cookie !== url.searchParams.get("state")) return back("google=error&reason=state");
  if (url.searchParams.get("error")) return back("google=cancelled");
  const code = url.searchParams.get("code");
  if (!code) return back("google=error&reason=code");

  const db = readDb();
  try {
    const { refreshToken, email, scopes } = await exchangeCode(db.google, code, redirectUri(db, req));
    updateDb((d) => Object.assign(d.google, { refreshToken, email, scopes, error: undefined }));
    return back("google=connected");
  } catch (err) {
    const message = err instanceof GoogleError ? err.message : "Couldn't connect to Google. Try again.";
    return back(`google=error&message=${encodeURIComponent(message)}`);
  }
}
