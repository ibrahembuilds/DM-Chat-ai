import crypto from "node:crypto";
import type { Contact, Db } from "../types";

// Signed links in emails (unsubscribe, open and click tracking). Nobody can make or change one without the secret.

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const mac = (db: Pick<Db, "secret">, payload: string) => crypto.createHmac("sha256", db.secret).update(payload).digest("base64url").slice(0, 22);

export function sign(db: Pick<Db, "secret">, payload: string) {
  const p = b64(payload);
  return `${p}.${mac(db, p)}`;
}

/** The payload, or null if the token was made up or changed. */
export function verify(db: Pick<Db, "secret">, token: string): string | null {
  const [p, m] = token.split(".");
  if (!p || !m) return null;
  const expected = mac(db, p);
  if (m.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(expected))) return null;
  return Buffer.from(p, "base64url").toString("utf8");
}

export const siteOf = (db: Db) => (db.settings.booking.siteUrl || process.env.DMAICHAT_URL || "http://localhost:3000").replace(/\/+$/, "");

export const unsubscribeUrl = (db: Db, contactId: string) => `${siteOf(db)}/u/${sign(db, `u:${contactId}`)}`;

/** Marks the contact as unsubscribed. Returns them, or null for a bad link. */
export function unsubscribeContact(db: Db, token: string): Contact | null {
  const payload = verify(db, token);
  if (!payload?.startsWith("u:")) return null;
  const contact = db.contacts.find((c) => c.id === payload.slice(2));
  if (!contact) return null;
  contact.emailStatus = "unsubscribed";
  contact.updatedAt = new Date().toISOString();
  return contact;
}
