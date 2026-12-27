import { rememberSite } from "@/lib/booking/server";
import { startCampaign } from "@/lib/email/campaigns";
import { EmailError, emailReady } from "@/lib/email/send";
import { invalidJson, readJson } from "@/lib/http";
import { updateDb } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/** Send now, schedule, pause or resume a campaign. The scheduler does the actual sending, in batches. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await readJson<{ action?: "send" | "schedule" | "pause" | "resume"; at?: string }>(req);
  if (!body) return invalidJson();
  try {
    const status = updateDb((db) => {
      const c = db.campaigns.find((x) => x.id === id);
      if (!c) throw new EmailError("Campaign not found.");
      if (body.action === "pause") {
        if (c.status === "sending" || c.status === "scheduled") c.status = "paused";
        return c.status;
      }
      rememberSite(db, req);
      if (!emailReady(db)) throw new EmailError("Set up email in Settings → Email first.");
      if (body.action === "resume") {
        if (c.status === "paused") c.status = "sending";
        return c.status;
      }
      if (c.status !== "draft") throw new EmailError("This campaign was already started.");
      if (body.action === "schedule" && !(Date.parse(body.at ?? "") > Date.now())) throw new EmailError("Pick a time in the future.");
      return startCampaign(db, id, body.action === "schedule" ? body.at : undefined).status;
    });
    return Response.json({ status });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't do that." }, { status: 400 });
  }
}
