import { readJson } from "@/lib/http";
import { OauthError, registerClient } from "@/lib/mcp/oauth";

/** An app introduces itself (RFC 7591). This gives it no access: you still have to press Allow. */
export async function POST(req: Request) {
  const body = await readJson<Record<string, unknown>>(req);
  try {
    if (!body) throw new OauthError("invalid_client_metadata", "Send the client's details as JSON.");
    const client = registerClient(body);
    return Response.json(
      {
        client_id: client.id,
        client_name: client.name,
        redirect_uris: client.redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (!(err instanceof OauthError)) throw err;
    return Response.json({ error: err.code, error_description: err.message }, { status: 400 });
  }
}
