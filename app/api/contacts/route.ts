import { connection } from "next/server";
import { cachedJson, invalidJson, readJson } from "@/lib/http";
import { contactRows, emptyContact, validFor } from "@/lib/contacts";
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
  // A typo here means campaigns and invites never reach them, so say it now.
  if (input.email && !validFor("email", input.email)) return Response.json({ error: "That email doesn't look right. Check it for typos." }, { status: 400 });
  const clean: Partial<Contact> & { updatedAt: string } = {
    ...input,
    ...(input.tags && { tags: [...new Set(input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))] }),
    updatedAt: new Date().toISOString(),
  };
  const saved = updateDb((db) => {
    const existing = input.id ? db.contacts.find((c) => c.id === input.id) : undefined;
    if (clean.tags) {
      // Sequences that start "when someone gets this tag" look at when it was added.
      const added = clean.tags.filter((t) => !existing?.tags.includes(t)).map((t) => [t, clean.updatedAt]);
      clean.tagsAddedAt = { ...existing?.tagsAddedAt, ...Object.fromEntries(added) };
    }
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
