import type { Channel, Contact } from "./types";
import { CHANNEL_LABEL } from "./types";

// Placeholders in messages and emails: {name}, {email}, {phone}, {channel}, any saved answer like {goal},
// and extra values the caller passes (e.g. {business}).

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function fillTemplate(text: string, contact: Contact, channel?: Channel, extra: Record<string, string> = {}): string {
  const fields = new Map(Object.entries(contact.fields).map(([k, v]) => [key(k), v]));
  const more = new Map(Object.entries(extra).map(([k, v]) => [key(k), v]));
  return text.replace(/\{([^{}]{1,40})\}/g, (_, raw: string) => {
    const k = key(raw);
    if (k === "name") return contact.name || "there";
    if (k === "email") return contact.email;
    if (k === "phone") return contact.phone;
    if (k === "channel") return channel ? CHANNEL_LABEL[channel] : "";
    return more.get(k) ?? fields.get(k) ?? "";
  });
}
