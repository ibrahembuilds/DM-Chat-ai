import { makeSession, SESSION_COOKIE, SESSION_MAX_AGE, tooManyTries, verifyPassword, isSecureRequest } from "@/lib/auth";
import { clientIp } from "@/lib/booking/guard";
import { invalidJson, readJson } from "@/lib/http";

/** Log in with the app password. Sets a signed cookie for 30 days. */
export async function POST(req: Request) {
  const body = await readJson<{ password?: string }>(req);
  if (!body) return invalidJson();
  if (tooManyTries(clientIp(req))) return Response.json({ error: "Too many tries. Wait a minute and try again." }, { status: 429 });
  if (!verifyPassword(String(body.password ?? ""))) return Response.json({ error: "That password isn't right." }, { status: 401 });
  const secure = isSecureRequest(req) ? "; Secure" : "";
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "content-type": "application/json", "Set-Cookie": `${SESSION_COOKIE}=${makeSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}${secure}` },
  });
}
