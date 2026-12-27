import { connection } from "next/server";
import { rememberSite } from "@/lib/booking/server";
import { newSequence } from "@/lib/email/sequences";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { readDb, updateDb } from "@/lib/store";
import type { Db, Sequence, SequenceStep } from "@/lib/types";

const UNITS = ["minutes", "hours", "days"] as const;

/** A sequence with the people in it named, for the screen. */
const view = (db: Db, s: Sequence) => ({
  ...s,
  enrollments: s.enrollments.map((e) => {
    const c = db.contacts.find((x) => x.id === e.contactId);
    return { ...e, name: c?.name || c?.email || "Someone", email: c?.email ?? "" };
  }),
});

function cleanSteps(v: unknown, db: Db): SequenceStep[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 20).map((x) => ({
    id: typeof x?.id === "string" && x.id ? x.id.slice(0, 20) : Math.random().toString(36).slice(2, 10),
    amount: typeof x?.amount === "number" && x.amount >= 0 ? Math.min(365, Math.round(x.amount)) : 1,
    unit: UNITS.includes(x?.unit) ? x.unit : "days",
    templateId: db.templates.some((t) => t.id === x?.templateId) ? x.templateId : (db.templates[0]?.id ?? ""),
  }));
}

export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => {
    const db = readDb();
    return db.sequences.map((s) => view(db, s));
  });
}

/** Create (no id) or save a sequence. Switching it on starts counting tags from now. */
export async function POST(req: Request) {
  const body = await readJson<Partial<Sequence>>(req);
  if (!body) return invalidJson();
  const saved = updateDb((db) => {
    let s = body.id ? db.sequences.find((x) => x.id === body.id) : undefined;
    if (!s) {
      s = newSequence(db.templates[0]?.id ?? "");
      db.sequences.unshift(s);
    }
    if (typeof body.name === "string") s.name = body.name.trim().slice(0, 100) || "Untitled sequence";
    if (typeof body.startTag === "string") s.startTag = body.startTag.trim().toLowerCase().slice(0, 40);
    if (body.stopOn) s.stopOn = { reply: body.stopOn.reply !== false, booked: body.stopOn.booked !== false, won: body.stopOn.won !== false };
    const steps = cleanSteps(body.steps, db);
    if (steps) s.steps = steps;
    if (typeof body.enabled === "boolean") {
      if (body.enabled) rememberSite(db, req);
      if (body.enabled && !s.enabled) s.activeSince = new Date().toISOString();
      s.enabled = body.enabled;
    }
    return view(db, s);
  });
  return Response.json(saved);
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  updateDb((db) => {
    db.sequences = db.sequences.filter((s) => s.id !== id);
    for (const a of db.automations) for (const st of a.steps) if (st.type === "sequence" && st.sequenceId === id) st.sequenceId = "";
  });
  return Response.json({ ok: true });
}
