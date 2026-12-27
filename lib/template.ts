import type { Channel, Contact } from "./types";
import { CHANNEL_LABEL } from "./types";

// Placeholders in messages and emails: {name}, {first name}, {email}, {phone}, {channel}, any saved answer like {goal},
// and extra values the caller passes (e.g. {business}).

/**
 * Until we learn someone's name we store what we have ("Visitor a1b2", an email, a phone number, a username like
 * "maya.fit" or "sam_92"). Nobody wants to be greeted by that.
 */
const realName = (name: string) => (/^visitor [a-z0-9]{1,8}$|@|^\+?[\d\s().-]+$|^\S*[._\d]\S+$/i.test(name.trim()) ? "" : name.trim());

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function fillTemplate(text: string, contact: Contact, channel?: Channel, extra: Record<string, string> = {}): string {
  const fields = new Map(Object.entries(contact.fields).map(([k, v]) => [key(k), v]));
  const more = new Map(Object.entries(extra).map(([k, v]) => [key(k), v]));
  return text.replace(/\{([^{}]{1,40})\}/g, (_, raw: string) => {
    const k = key(raw);
    if (k === "name") return realName(contact.name) || "there";
    if (k === "first name" || k === "first_name") return realName(contact.name).split(/\s+/)[0] || "there";
    if (k === "email") return contact.email;
    if (k === "phone") return contact.phone;
    if (k === "channel") return channel ? CHANNEL_LABEL[channel] : "";
    return more.get(k) ?? fields.get(k) ?? "";
  });
}
