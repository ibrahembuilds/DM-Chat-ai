import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { graphFromSteps, newStep, STEP_META } from "@/lib/flows";
import { readDb, uid, updateDb } from "@/lib/store";
import type { Automation, Channel } from "@/lib/types";
import { CHANNELS, TRIGGER_LABEL } from "@/lib/types";

export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => readDb().automations);
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * Only the fields the editor may change. `fired` isn't one of them: the engine counts runs while the editor is open,
 * so saving must not put an old number back.
 */
function clean(input: Partial<Automation>): Partial<Automation> {
  const out: Partial<Automation> = {};
  if (typeof input.name === "string") out.name = input.name.trim() || "Automation";
  if (typeof input.enabled === "boolean") out.enabled = input.enabled;
  if (input.trigger && input.trigger in TRIGGER_LABEL) out.trigger = input.trigger;
  if (input.channels !== undefined) out.channels = strings(input.channels).filter((c): c is Channel => (CHANNELS as string[]).includes(c));
  if (input.keywords !== undefined) out.keywords = [...new Set(strings(input.keywords).map((k) => k.trim()).filter(Boolean))];
  if (Array.isArray(input.steps)) out.steps = input.steps.filter((s) => s && typeof s.id === "string" && s.type in STEP_META);
  if (Array.isArray(input.edges)) {
    // A connection to a deleted step would silently end the automation there.
    const ids = new Set(["trigger", ...(out.steps ?? []).map((s) => s.id)]);
    out.edges = input.edges.filter((e) => e && ids.has(e.from) && ids.has(e.to));
  }
  if (input.layout && typeof input.layout === "object") out.layout = input.layout;
  return out;
}

/** Create (no id) or update (with id) one automation. */
export async function POST(req: Request) {
  const body = await readJson<Partial<Automation>>(req);
  if (!body) return invalidJson();
  const input = clean(body);
  // Steps and their connections belong together.
  if (Boolean(input.steps) !== Boolean(input.edges) && body.id) return invalidJson();
  const saved = updateDb((db) => {
    const existing = body.id ? db.automations.find((a) => a.id === body.id) : undefined;
    if (existing) return Object.assign(existing, input);
    // A new automation starts as trigger → one message. Lists of steps without edges get wired in order.
    const graph = input.steps && input.edges && input.layout ? {} : graphFromSteps(input.steps ?? [newStep("message")]);
    const created = {
      name: "New automation",
      enabled: true,
      trigger: "comment",
      keywords: [],
      ...input,
      ...graph,
      id: uid(),
      fired: 0,
    } as Automation;
    db.automations.unshift(created);
    return created;
  });
  return Response.json(saved);
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  updateDb((db) => {
    db.automations = db.automations.filter((a) => a.id !== id);
    // Chats paused on this automation's question just continue with their agent.
    for (const c of db.conversations) if (c.flow?.automationId === id) c.flow = null;
  });
  return Response.json({ ok: true });
}
