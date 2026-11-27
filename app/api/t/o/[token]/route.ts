import { trackOpen } from "@/lib/email/campaigns";
import { updateDb } from "@/lib/store";

type Ctx = { params: Promise<{ token: string }> };

// A 1×1 transparent GIF.
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Open tracking: the invisible image in campaign emails. */
export async function GET(_req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  updateDb((db) => void trackOpen(db, token.replace(/\.gif$/, "")));
  return new Response(PIXEL, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
}
