import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { contactRows, emptyContact } from "@/lib/contacts";
import { readDb, updateDb } from "@/lib/store";
import type { Contact } from "@/lib/types";

export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => contactRows(readDb()));
}

/** Create (no id) or update (with id) a contact. */
export async function POST(req: Request) {
  const input = await readJson<Partial<Contact>>(req);
  if (!input) return invalidJson();
  const clean = {
    ...input,
    ...(input.tags && { tags: [...new Set(input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))] }),
    updatedAt: new Date().toISOString(),
  };
  const saved = updateDb((db) => {
    const existing = input.id ? db.contacts.find((c) => c.id === input.id) : undefined;
    if (existing) return Object.assign(existing, clean);
    const created = { ...emptyContact(), ...clean, id: emptyContact().id };
    db.contacts.unshift(created);
    return created;
  });
  return Response.json(saved);
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  updateDb((db) => {
    db.contacts = db.contacts.filter((c) => c.id !== id);
    for (const c of db.conversations) if (c.contactId === id) c.contactId = null;
  });
  return Response.json({ ok: true });
}
