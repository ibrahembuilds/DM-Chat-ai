import { connection } from "next/server";
import { audienceContacts, campaignStats, cleanAudience, newCampaign } from "@/lib/email/campaigns";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { readDb, updateDb } from "@/lib/store";
import type { Campaign, Db } from "@/lib/types";

/** A campaign as the list shows it: everything but the full recipient list, plus counts. */
const row = (db: Db, c: Campaign) => {
  const { recipients, ...rest } = c;
  void recipients;
  return { ...rest, stats: campaignStats(db, c) };
};


export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => {
    const db = readDb();
    return db.campaigns.map((c) => row(db, c));
  });
}

/** Create (no id) or edit a draft campaign. */
export async function POST(req: Request) {
  const body = await readJson<Partial<Campaign>>(req);
  if (!body) return invalidJson();
  const result = updateDb((db) => {
    let c = body.id ? db.campaigns.find((x) => x.id === body.id) : undefined;
    if (body.id && !c) return { error: "Campaign not found." };
    if (!c) {
      c = newCampaign(db.templates[0]?.id ?? "");
      db.campaigns.unshift(c);
    }
    if (c.status !== "draft" && (body.audience || body.templateId)) return { error: "This campaign was already sent. Duplicate it to change who gets it." };
    if (typeof body.name === "string") c.name = body.name.trim().slice(0, 100) || "Untitled campaign";
    if (typeof body.templateId === "string" && db.templates.some((t) => t.id === body.templateId)) c.templateId = body.templateId;
    if (body.audience) c.audience = cleanAudience(body.audience);
    return { campaign: row(db, c), audience: audienceContacts(db, c.audience).length };
  });
  if ("error" in result) return Response.json({ error: result.error }, { status: 400 });
  return Response.json(result);
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  updateDb((db) => void (db.campaigns = db.campaigns.filter((c) => c.id !== id)));
  return Response.json({ ok: true });
}
