import { connection } from "next/server";
import { makeSession, passwordEnabled, passwordFromEnv, removePassword, SESSION_COOKIE, SESSION_MAX_AGE, setPassword, verifyPassword, isSecureRequest } from "@/lib/auth";
import { invalidJson, readJson } from "@/lib/http";

/** Is a password on, and is this app reached from outside this computer? */
export async function GET(req: Request) {
  await connection();
  const host = new URL(req.url).hostname;
  return Response.json({ enabled: passwordEnabled(), fromEnv: passwordFromEnv(), local: ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host) });
}

/** Set or change the password (the current one is needed to change it). Keeps you logged in. */
export async function PUT(req: Request) {
  const body = await readJson<{ current?: string; password?: string }>(req);
  if (!body) return invalidJson();
  if (passwordFromEnv()) return Response.json({ error: "The password comes from DMAICHAT_PASSWORD. Change it there." }, { status: 400 });
  if (passwordEnabled() && !verifyPassword(String(body.current ?? ""))) return Response.json({ error: "Your current password isn't right." }, { status: 400 });
  try {
    setPassword(String(body.password ?? ""));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't set the password." }, { status: 400 });
  }
  const secure = isSecureRequest(req) ? "; Secure" : "";
  return new Response(JSON.stringify({ enabled: true }), {
    headers: { "content-type": "application/json", "Set-Cookie": `${SESSION_COOKIE}=${makeSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}${secure}` },
  });
}

/** Turn the password off (needs the current one). */
export async function DELETE(req: Request) {
  const body = await readJson<{ current?: string }>(req);
  if (!body) return invalidJson();
  if (passwordFromEnv()) return Response.json({ error: "Remove DMAICHAT_PASSWORD to turn the password off." }, { status: 400 });
  if (!verifyPassword(String(body.current ?? ""))) return Response.json({ error: "Your current password isn't right." }, { status: 400 });
  removePassword();
  return Response.json({ enabled: false });
}
