import { z } from "zod";
import { DELETE as deleteContact, GET as getContacts, POST as postContact } from "@/app/api/contacts/route";
import type { ContactRow } from "../../contacts";
import { readDb } from "../../store";
import type { Contact, Stage } from "../../types";
import { STAGES } from "../../types";
import { call, find, page, tool, type Tool } from "./kit";

const show = ({ id, name, email, phone, tags, notes, fields, handles, emailStatus, createdAt }: Contact) => ({ id, name, email, phone, tags, notes, fields, handles, emailStatus: emailStatus ?? "subscribed", createdAt });

export const contactTools: Tool[] = [
  tool({
    name: "list_contacts",
    title: "List contacts",
    kind: "read",
    description: "People who wrote to the business: name, email, phone, tags, notes, saved answers, lead stage and their chats.",
    input: z.strictObject({
      search: z.string().optional().describe("Part of a name, email, phone, handle, tag or note"),
      tag: z.string().optional(),
      stage: z.enum(STAGES as [Stage, ...Stage[]]).optional(),
      limit: z.number().int().min(1).max(100).default(25),
      offset: z.number().int().min(0).default(0),
    }),
    async run(i, ctx) {
      const q = i.search?.trim().toLowerCase();
      const tag = i.tag?.trim().toLowerCase();
      const rows = (await call<ContactRow[]>(ctx, getContacts)).filter(
        (c) =>
          (!tag || c.tags.includes(tag)) &&
          (!i.stage || c.stage === i.stage) &&
          (!q || [c.name, c.email, c.phone, c.notes, ...c.tags, ...Object.values(c.handles)].some((x) => x?.toLowerCase().includes(q))),
      );
      const p = page(rows, i);
      return { ...p, items: p.items.map((c) => ({ ...show(c), stage: c.stage, lastSeen: c.lastSeen, chatIds: c.chatIds })) };
    },
  }),
  tool({
    name: "save_contact",
    title: "Add or change a contact",
    kind: "write",
    description: "Without an id it adds a contact, with an id it changes that one. Send only what should change. A new tag can start an email sequence that listens for it.",
    input: z.strictObject({
      id: z.string().optional(),
      name: z.string().max(200).optional(),
      email: z.string().max(200).optional(),
      phone: z.string().max(50).optional(),
      tags: z.array(z.string().max(40)).max(50).optional().describe("The complete list of tags"),
      add_tags: z.array(z.string().max(40)).max(50).optional().describe("Tags to add to the ones already there"),
      notes: z.string().max(5000).optional(),
      fields: z.record(z.string().max(60), z.string().max(1000)).optional().describe('Extra details to add or change, e.g. { "budget": "2000" }'),
    }),
    async run({ add_tags, fields, ...rest }, ctx) {
      const existing = rest.id ? find(readDb().contacts, rest.id, "contact", "list_contacts") : undefined;
      const tags = add_tags ? [...(rest.tags ?? existing?.tags ?? []), ...add_tags] : rest.tags;
      return show(await call<Contact>(ctx, postContact, { body: { ...rest, ...(tags ? { tags } : {}), ...(fields ? { fields: { ...existing?.fields, ...fields } } : {}) } }));
    },
  }),
  tool({
    name: "delete_contact",
    title: "Delete a contact",
    kind: "delete",
    description: "Deletes a contact and what was saved about them. Their chats stay.",
    input: z.strictObject({ id: z.string().min(1) }),
    async run({ id }, ctx) {
      const c = find(readDb().contacts, id, "contact", "list_contacts");
      await call(ctx, deleteContact, { method: "DELETE", query: { id } });
      return { deleted: c.name || c.email || id };
    },
  }),
];
