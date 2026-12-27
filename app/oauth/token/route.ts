import { swapCode, swapRefreshToken } from "@/lib/mcp/access";

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const refuse = (error: string, error_description: string) => answer({ error, error_description }, 400);

/** Swaps the code from Allow, or a refresh token, for new tokens. */
export async function POST(req: Request) {
  const form = new URLSearchParams(await req.text());
  const get = (k: string) => form.get(k) ?? "";
  const clientId = get("client_id");
  const resource = get("resource").replace(/\/$/, "") || undefined;
  switch (get("grant_type")) {
    case "authorization_code": {
      const tokens = swapCode({ code: get("code"), clientId, redirectUri: get("redirect_uri"), verifier: get("code_verifier"), resource });
      return tokens ? answer(tokens) : refuse("invalid_grant", "This code isn't valid anymore. Connect again.");
    }
    case "refresh_token": {
      const tokens = swapRefreshToken({ token: get("refresh_token"), clientId, resource });
      return tokens ? answer(tokens) : refuse("invalid_grant", "This connection ended. Connect again.");
    }
    default:
      return refuse("unsupported_grant_type", "Use authorization_code or refresh_token.");
  }
}
