import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { graphFromSteps, newStep } from "@/lib/flows";
import { readDb, uid, updateDb } from "@/lib/store";
import type { Automation } from "@/lib/types";

export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => readDb().automations);
}

/** Create (no id) or update (with id) one automation. */
export async function POST(req: Request) {
  const input = await readJson<Partial<Automation>>(req);
  if (!input) return invalidJson();
  const saved = updateDb((db) => {
    const existing = input.id ? db.automations.find((a) => a.id === input.id) : undefined;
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
