import type { Channel, Contact, Db, Stage } from "./types";

const now = () => new Date().toISOString();
const rid = () => Math.random().toString(36).slice(2, 10);

export function emptyContact(partial: Partial<Contact> = {}): Contact {
  return { id: rid(), name: "", handles: {}, email: "", phone: "", tags: [], notes: "", fields: {}, createdAt: now(), updatedAt: now(), ...partial };
}

/** Someone's email address, in one spelling. */
export const addressOf = (c: Contact) => c.email.trim().toLowerCase();

/** Finds the contact behind a channel handle, or creates one the first time someone messages. */
export function findOrCreateContact(db: Db, channel: Channel, handle: string): Contact {
  const found = db.contacts.find((c) => c.handles[channel] === handle);
  if (found) return found;
  // An email from someone we already know (typed in, booked a call, gave it in a chat) belongs to them.
  const known = channel === "email" && db.contacts.find((c) => addressOf(c) === handle.toLowerCase());
  if (known) {
    known.handles.email = handle;
    return known;
  }
  const created = emptyContact({ name: handle, handles: { [channel]: handle } });
  db.contacts.push(created);
  return created;
}

/** Saves a value to a built-in field (email, phone, name) or a custom field. */
export function saveField(contact: Contact, field: string, value: string) {
  if (field === "email" || field === "phone" || field === "name") contact[field] = value;
  else contact.fields[field] = value;
  contact.updatedAt = now();
}

export function addTag(contact: Contact, tag: string) {
  const t = tag.trim().toLowerCase();
  if (t && !contact.tags.includes(t)) {
    contact.tags.push(t);
    // Sequences that start "when someone gets this tag" use this.
    contact.tagsAddedAt = { ...contact.tagsAddedAt, [t]: now() };
  }
  contact.updatedAt = now();
}

/** Finds an email address inside a message like "sure, it's jess@example.com". */
export const emailIn = (text: string) => text.match(/[^\s@<>(),;:"'،؛]+@[^\s@<>(),;:"'،؛]+\.[a-z]{2,}/i)?.[0] ?? null;

/** Finds a phone number inside a message, with Arabic and Persian digits written as 0-9. */
export function phoneIn(text: string) {
  const western = text.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
  const found = western.match(/(?:\+|\(?)\d[\d\s().-]{4,}\d/)?.[0].trim() ?? "";
  const digits = found.replace(/\D/g, "").length;
  return digits >= 6 && digits <= 15 ? found : null;
}

/** The value to save from someone's answer ("my email is jess@example.com" → the address), or null if it isn't there. */
export function answerFor(field: string, answer: string) {
  if (field === "email") return emailIn(answer);
  if (field === "phone") return phoneIn(answer);
  return answer.trim() || null;
}

/** Loose checks: good enough to catch typos and re-ask. */
export function validFor(field: string, value: string) {
  if (field === "email") return /^\S+@\S+\.\S+$/.test(value);
  if (field === "phone") return /^[+\d][\d\s().-]{5,}$/.test(value);
  return value.length > 0;
}

/** Contacts plus what we know from their chats, newest activity first. */
export type ContactRow = Contact & { channels: Channel[]; stage: Stage | null; lastSeen: string; chatIds: string[] };

export function contactRows(db: Db): ContactRow[] {
  const byContact = new Map<string, Db["conversations"]>();
  for (const x of db.conversations) {
    if (!x.contactId) continue;
    const list = byContact.get(x.contactId);
    if (list) list.push(x);
    else byContact.set(x.contactId, [x]);
  }
  return db.contacts
    .map((c) => {
      const chats = (byContact.get(c.id) ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        ...c,
        channels: [...new Set([...(Object.keys(c.handles) as Channel[]), ...chats.map((x) => x.channel)])],
        stage: chats[0]?.stage ?? null,
        lastSeen: chats[0]?.updatedAt ?? c.updatedAt,
        chatIds: chats.map((x) => x.id),
      };
    })
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
}
