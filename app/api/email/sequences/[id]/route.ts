import { enroll } from "@/lib/email/sequences";
import { invalidJson, readJson } from "@/lib/http";
import { updateDb } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/** Take someone out of a sequence, or add a contact by hand. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await readJson<{ action?: "stop" | "add"; contactId?: string }>(req);
  if (!body) return invalidJson();
  const result = updateDb((db) => {
    const s = db.sequences.find((x) => x.id === id);
    if (!s) return "Sequence not found.";
    if (body.action === "stop") {
      const e = s.enrollments.find((x) => x.contactId === body.contactId && x.status === "active");
      if (e) Object.assign(e, { status: "stopped", reason: "Stopped by you" });
      return null;
    }
    if (body.action === "add") return enroll(db, s, String(body.contactId ?? "")) ? null : "They can't be added (no email, unsubscribed, or already in it).";
    return "Unknown action.";
  });
  if (result) return Response.json({ error: result }, { status: 400 });
  return Response.json({ ok: true });
}
