import { trackClick } from "@/lib/email/campaigns";
import { updateDb } from "@/lib/store";

type Ctx = { params: Promise<{ token: string }> };

/** Click tracking: counts the click, then sends them on to the link. Only signed links work, so this can't be used to redirect anywhere. */
export async function GET(_req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const url = updateDb((db) => trackClick(db, token));
  if (!url) return new Response("This link isn't valid.", { status: 404 });
  return Response.redirect(url, 302);
}
