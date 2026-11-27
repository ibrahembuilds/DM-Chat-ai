import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { newTemplate } from "@/lib/email/defaults";
import { readDb, updateDb } from "@/lib/store";
import type { EmailBlock, EmailTemplate } from "@/lib/types";

const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Keeps only well-formed blocks with sane lengths. */
function cleanBlocks(v: unknown): EmailBlock[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 40).flatMap((b): EmailBlock[] => {
    const id = s(b?.id, 20) || Math.random().toString(36).slice(2, 10);
    switch (b?.type) {
      case "heading":
      case "text":
        return [{ id, type: b.type, text: s(b.text, 5000) }];
      case "button":
        return [{ id, type: "button", text: s(b.text, 100), url: s(b.url, 2000) }];
      case "image":
        return [{ id, type: "image", url: s(b.url, 2000), alt: s(b.alt, 200) }];
      case "divider":
        return [{ id, type: "divider" }];
      default:
        return [];
    }
  });
}

export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => readDb().templates);
}

/** Create (no id) or save a template. */
export async function POST(req: Request) {
  const body = await readJson<Partial<EmailTemplate>>(req);
  if (!body) return invalidJson();
  const saved = updateDb((db) => {
    const existing = body.id ? db.templates.find((t) => t.id === body.id) : undefined;
    const t = existing ?? newTemplate();
    if (body.name !== undefined) t.name = s(body.name, 100) || "Untitled email";
    if (body.subject !== undefined) t.subject = s(body.subject, 200);
    if (body.preview !== undefined) t.preview = s(body.preview, 200);
    if (body.blocks !== undefined) t.blocks = cleanBlocks(body.blocks);
    t.updatedAt = new Date().toISOString();
    if (!existing) db.templates.unshift(t);
    return t;
  });
  return Response.json(saved);
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  updateDb((db) => {
    db.templates = db.templates.filter((t) => t.id !== id);
    // Steps that used it fall back to their own subject and text.
    for (const a of db.automations) for (const st of a.steps) if (st.type === "gmail" && st.templateId === id) delete st.templateId;
  });
  return Response.json({ ok: true });
}
