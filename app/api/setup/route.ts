import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { readKnowledge } from "@/lib/knowledge/store";
import { setupStatus, startFresh } from "@/lib/setup";
import { readDb, updateDb } from "@/lib/store";

/** The "Get started" checklist. */
export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => setupStatus(readDb(), readKnowledge().sources.length));
}

/** Hide or show the guide, or start fresh (removes chats, contacts and bookings after saving a backup). */
export async function POST(req: Request) {
  const body = await readJson<{ action?: "dismiss" | "show" | "start-fresh" }>(req);
  if (!body) return invalidJson();
  if (body.action === "start-fresh") {
    const { backup } = startFresh();
    return Response.json({ ok: true, backup: backup.split(/[\\/]/).slice(-2).join("/") });
  }
  if (body.action === "dismiss" || body.action === "show") {
    updateDb((db) => void (db.settings.setup = { ...db.settings.setup, dismissed: body.action === "dismiss" }));
    return Response.json(setupStatus(readDb(), readKnowledge().sources.length));
  }
  return Response.json({ error: "Unknown action." }, { status: 400 });
}
