import { invalidJson, publicOrigin, readJson } from "@/lib/http";
import { ACCESS, createCode, type Access } from "@/lib/mcp/access";
import { backTo, OauthError, readSignIn, redirectPlace } from "@/lib/mcp/oauth";

/** Behind the Allow screen (/oauth/authorize), so only you get here: who's asking, and your answer. */
export async function POST(req: Request) {
  // Pressing Allow has to happen on our own page, never on someone else's.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return Response.json({ error: "Open this from the app itself." }, { status: 403 });
  const body = await readJson<{ query?: string; answer?: "allow" | "deny"; access?: Access }>(req);
  if (!body) return invalidJson();
  const origin = publicOrigin(req);
  try {
    const r = await readSignIn(String(body.query ?? ""), origin);
    if ("refused" in r) return Response.json({ goTo: r.refused });
    if (body.answer === "deny") return Response.json({ goTo: backTo(r.redirectUri, origin, r.state, { error: "access_denied", error_description: "You didn't allow it." }) });
    const place = redirectPlace(r.redirectUri);
    if (body.answer !== "allow") return Response.json({ name: r.client.name, site: r.client.site ?? null, host: place.host, local: place.local, wants: r.wants });
    const access = body.access && ACCESS.includes(body.access) ? body.access : "read";
    if (access === "manage" && r.wants === "read") return Response.json({ error: "This app only asked to look." }, { status: 400 });
    const code = createCode({ clientId: r.client.id, redirectUri: r.redirectUri, challenge: r.challenge, name: r.client.name, host: place.host, access, resource: r.resource });
    return Response.json({ goTo: backTo(r.redirectUri, origin, r.state, { code }) });
  } catch (err) {
    if (err instanceof OauthError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
