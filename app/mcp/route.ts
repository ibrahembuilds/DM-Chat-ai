import { OAuthError, OAuthErrorCode, requireBearerAuth } from "@modelcontextprotocol/server";
import { connection } from "next/server";
import { passwordEnabled, passwordRequired } from "@/lib/auth";
import { publicOrigin } from "@/lib/http";
import { whoHas } from "@/lib/mcp/access";
import { resourceOf } from "@/lib/mcp/oauth";
import { mcp } from "@/lib/mcp/server";

// Where Claude, ChatGPT and other MCP apps manage this app. Every request needs an access key or a token from the
// Allow screen; a login cookie doesn't count, so a website you visit can't use your login to get in here.

async function serve(req: Request): Promise<Response> {
  await connection();
  if (!passwordEnabled() && passwordRequired()) return Response.json({ error: "Set DMAICHAT_PASSWORD on the server first." }, { status: 403 });
  const origin = publicOrigin(req);
  const resource = resourceOf(origin);
  const auth = await requireBearerAuth({
    resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource/mcp`,
    verifier: {
      async verifyAccessToken(token) {
        const who = whoHas(token, resource);
        if (!who) throw new OAuthError(OAuthErrorCode.InvalidToken, "This key or sign-in isn't valid anymore. Connect again.");
        const { id, name, access } = who.connection;
        return { token: "", clientId: id, scopes: [access], expiresAt: Math.floor(who.expires / 1000), extra: { name } };
      },
    },
  })(req);
  return auth instanceof Response ? auth : mcp.fetch(req, { authInfo: auth });
}

export { serve as GET, serve as POST, serve as DELETE };
