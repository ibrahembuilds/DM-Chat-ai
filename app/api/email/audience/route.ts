import { connection } from "next/server";
import { audienceContacts, cleanAudience } from "@/lib/email/campaigns";
import { invalidJson, readJson } from "@/lib/http";
import { readDb } from "@/lib/store";

/** How many people an audience reaches (and a few names), plus every tag in use, for the audience picker. */
export async function POST(req: Request) {
  await connection();
  const body = await readJson<{ audience?: unknown }>(req);
  if (!body) return invalidJson();
  const db = readDb();
  const people = audienceContacts(db, cleanAudience(body.audience));
  const tags = [...new Set(db.contacts.flatMap((c) => c.tags))].sort();
  return Response.json({ count: people.length, sample: people.slice(0, 5).map((p) => p.name || p.email), tags });
}
