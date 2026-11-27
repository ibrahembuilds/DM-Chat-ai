import { connection } from "next/server";
import { clientIp } from "@/lib/booking/guard";
import { cachedJson, readJson } from "@/lib/http";
import { handleIncoming } from "@/lib/engine";
import { readDb } from "@/lib/store";

// The website widget runs on other people's sites, so this endpoint is public.
// It only ever exposes the one conversation that belongs to the visitor id.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const VISITOR = /^[a-z0-9]{8,32}$/;

// Anyone on the internet can post here, and every message can cost an AI call, so slow down floods:
// at most 10 messages a minute per visitor and 30 a minute per address.
const g = globalThis as unknown as { __dmaiWidgetHits?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__dmaiWidgetHits ??= new Map());
function tooFast(key: string, limit: number, now: number) {
  if (hits.size > 5000) for (const [k, ts] of hits) if (!ts.some((t) => t > now - 60_000)) hits.delete(k);
  const recent = (hits.get(key) ?? []).filter((t) => t > now - 60_000);
  hits.set(key, [...recent, now]);
  return recent.length >= limit;
}

function view(visitorId: string) {
  const db = readDb();
  const convo = db.conversations.find((c) => c.visitorId === visitorId);
  return {
    businessName: db.settings.businessName,
    color: db.settings.widgetColor,
    greeting: db.settings.widgetGreeting,
    messages: (convo?.messages ?? [])
      .filter((m) => m.author !== "system")
      .map(({ id, author, text, at, options, booking }) => ({ id, from: author === "customer" ? "me" : "them", ai: author === "agent", text, at, options, booking })),
  };
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(req: Request) {
  await connection();
  const visitorId = new URL(req.url).searchParams.get("v") ?? "";
  if (!VISITOR.test(visitorId)) return Response.json({ error: "Invalid visitor" }, { status: 400, headers: CORS });
  const res = cachedJson(req, () => view(visitorId));
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}

export async function POST(req: Request) {
  const body = await readJson<{ v: string; text: string }>(req);
  if (!body) return Response.json({ error: "That request wasn't valid." }, { status: 400, headers: CORS });
  const { v, text } = body;
  if (!VISITOR.test(v ?? "") || !text?.trim()) {
    return Response.json({ error: "Message is empty" }, { status: 400, headers: CORS });
  }
  const now = Date.now();
  if (tooFast(`v:${v}`, 10, now) || tooFast(`ip:${clientIp(req)}`, 30, now)) {
    return Response.json({ error: "You're sending messages very fast. Wait a moment and try again." }, { status: 429, headers: CORS });
  }
  await handleIncoming({
    channel: "website",
    trigger: "dm",
    customer: `Visitor ${v.slice(0, 4)}`,
    visitorId: v,
    text: text.trim().slice(0, 2000),
  });
  return Response.json(view(v), { headers: CORS });
}
