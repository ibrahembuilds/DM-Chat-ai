"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Icon } from "@/components/shell";
import { Button, ChannelIcon, Empty, Field, Input, PageHeader, PersonAvatar, Select, Textarea, cx } from "@/components/ui";
import type { ContactRow } from "@/lib/contacts";
import { api, errorText, timeAgo, usePoll } from "@/lib/client";
import type { Contact } from "@/lib/types";
import { CHANNEL_LABEL, STAGE_LABEL } from "@/lib/types";

export default function ContactsPage() {
  return (
    <Suspense>
      <Contacts />
    </Suspense>
  );
}

function Contacts() {
  const params = useSearchParams();
  const { data, refresh } = usePoll<ContactRow[]>("/api/contacts", 10000);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [open, setOpen] = useState<string | "new" | null>(params.get("id"));

  const rows = (data ?? []).filter((c) => {
    const q = query.toLowerCase();
    const hit = !q || [c.name, c.email, c.phone, ...Object.values(c.handles)].some((v) => v?.toLowerCase().includes(q));
    return hit && (!tag || c.tags.includes(tag));
  });
  const tags = [...new Set((data ?? []).flatMap((c) => c.tags))].sort();
  const selected = open === "new" ? null : data?.find((c) => c.id === open);

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <PageHeader
        title="Contacts"
        description="Everyone who has messaged you. Automations and agents fill in emails, phone numbers and tags automatically."
        actions={
          <>
            <a href="/api/contacts/export" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3.5 text-sm font-medium hover:bg-hover">
              <Icon d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" size={14} /> Export CSV
            </a>
            <Button onClick={() => setOpen("new")}>
              <Icon d="M12 5v14M5 12h14" size={14} /> Add contact
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <span className="absolute top-2.5 left-2.5 text-faint">
            <Icon d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4" size={15} />
          </span>
          <Input aria-label="Search contacts" placeholder="Search name, email, phone or handle" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
        </div>
        <Select aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} className="w-auto">
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </Select>
      </div>

      {data && rows.length === 0 && <Empty title={data.length ? "No contacts match" : "No contacts yet"}>{data.length ? "Try another search." : "They appear here as soon as someone messages you."}</Empty>}

      {rows.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-line">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-line bg-panel text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Email</th>
                <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Phone</th>
                <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Tags</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Stage</th>
                <th className="px-4 py-2.5 text-right font-medium">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} onClick={() => setOpen(c.id)} className={cx("cursor-pointer border-b border-line last:border-0 hover:bg-panel", open === c.id && "bg-hover")}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <PersonAvatar name={c.name || "?"} size={30} />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{c.name || "Unnamed"}</p>
                        <p className="flex items-center gap-1.5 text-xs text-faint">
                          {c.channels.map((ch) => (
                            <span key={ch} title={`${CHANNEL_LABEL[ch]}: ${c.handles[ch] ?? ""}`}>
                              <ChannelIcon channel={ch} size={11} />
                            </span>
                          ))}
                          <span className="truncate">{Object.values(c.handles)[0]}</span>
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 text-muted md:table-cell">{c.email || <span className="text-faint">—</span>}</td>
                  <td className="hidden px-4 py-3 text-muted lg:table-cell">{c.phone || <span className="text-faint">—</span>}</td>
                  <td className="hidden px-4 py-3 sm:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {c.tags.map((t) => (
                        <span key={t} className="rounded-md bg-subtle px-1.5 py-0.5 text-xs text-muted">
                          #{t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 text-muted md:table-cell">{c.stage ? STAGE_LABEL[c.stage] : "—"}</td>
                  <td className="px-4 py-3 text-right text-xs text-faint">{timeAgo(c.lastSeen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <p className="mt-3 text-xs text-faint">{data.length} contacts</p>}

      {open && (open === "new" || selected) && (
        <ContactDrawer key={open} contact={selected ?? null} onClose={() => setOpen(null)} onSaved={() => (refresh(), setOpen(null))} onDeleted={() => (setOpen(null), refresh())} />
      )}
    </div>
  );
}

function ContactDrawer({ contact, onClose, onSaved, onDeleted }: { contact: ContactRow | null; onClose: () => void; onSaved: () => void; onDeleted: () => void }) {
  const [c, setC] = useState({
    name: contact?.name ?? "",
    email: contact?.email ?? "",
    phone: contact?.phone ?? "",
    tags: contact?.tags.join(", ") ?? "",
    notes: contact?.notes ?? "",
    fields: Object.entries(contact?.fields ?? {}),
  });
  const [problem, setProblem] = useState<string | null>(null);
  const set = (p: Partial<typeof c>) => setC({ ...c, ...p });

  async function save() {
    try {
      await api<Contact>("/api/contacts", {
        method: "POST",
        json: {
          ...(contact && { id: contact.id }),
          name: c.name.trim(),
          email: c.email.trim(),
          phone: c.phone.trim(),
          tags: c.tags.split(",").map((t) => t.trim()).filter(Boolean),
          notes: c.notes,
          fields: Object.fromEntries(c.fields.filter(([k]) => k.trim()).map(([k, v]) => [k.trim().toLowerCase(), v])),
        },
      });
      onSaved();
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/20" onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} className="rise flex h-full w-full max-w-[440px] flex-col border-l border-line bg-bg shadow-soft">
        <header className="flex items-center gap-3 border-b border-line px-5 py-4">
          <PersonAvatar name={c.name || "?"} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{contact ? c.name || "Unnamed" : "New contact"}</p>
            {contact && <p className="text-xs text-muted">Added {timeAgo(contact.createdAt) === "now" ? "just now" : `${timeAgo(contact.createdAt)} ago`}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted hover:bg-hover">
            <Icon d="M18 6 6 18M6 6l12 12" size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-5">
          <Field label="Name" htmlFor="cname">
            <Input id="cname" value={c.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email" htmlFor="cemail">
              <Input id="cemail" type="email" value={c.email} onChange={(e) => set({ email: e.target.value })} />
            </Field>
            <Field label="Phone" htmlFor="cphone">
              <Input id="cphone" value={c.phone} onChange={(e) => set({ phone: e.target.value })} />
            </Field>
          </div>
          <Field label="Tags" htmlFor="ctags" hint="Separate with commas.">
            <Input id="ctags" value={c.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="lead, vip" />
          </Field>

          <div className="space-y-1.5">
            <p className="text-[13px] font-medium">Custom fields</p>
            {c.fields.map(([k, v], i) => (
              <div key={i} className="flex gap-2">
                <Input aria-label="Field name" value={k} placeholder="budget" onChange={(e) => set({ fields: c.fields.map((f, j) => (j === i ? [e.target.value, f[1]] : f)) })} className="w-32" />
                <Input aria-label="Field value" value={v} onChange={(e) => set({ fields: c.fields.map((f, j) => (j === i ? [f[0], e.target.value] : f)) })} />
                <button aria-label="Remove field" onClick={() => set({ fields: c.fields.filter((_, j) => j !== i) })} className="rounded-md px-2 text-faint hover:bg-hover hover:text-text">
                  <Icon d="M18 6 6 18M6 6l12 12" size={14} />
                </button>
              </div>
            ))}
            <Button variant="ghost" size="sm" onClick={() => set({ fields: [...c.fields, ["", ""]] })}>
              + Add field
            </Button>
          </div>

          <Field label="Notes" htmlFor="cnotes">
            <Textarea id="cnotes" rows={4} value={c.notes} onChange={(e) => set({ notes: e.target.value })} />
          </Field>

          {contact && contact.channels.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[13px] font-medium">Channels</p>
              {contact.channels.map((ch) => (
                <p key={ch} className="flex items-center gap-2 text-[13px] text-muted">
                  <ChannelIcon channel={ch} size={13} /> {CHANNEL_LABEL[ch]} <span className="text-faint">{contact.handles[ch]}</span>
                </p>
              ))}
            </div>
          )}
          {contact && contact.chatIds.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[13px] font-medium">Conversations</p>
              {contact.chatIds.map((id, i) => (
                <Link key={id} href={`/?chat=${id}`} className="block text-[13px] font-medium hover:underline">
                  Open chat {contact.chatIds.length > 1 ? i + 1 : ""} →
                </Link>
              ))}
            </div>
          )}
          {problem && <p className="text-[13px] text-danger">{problem}</p>}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-5 py-3">
          {contact && (
            <Button
              variant="danger"
              size="sm"
              onClick={async () => {
                if (!window.confirm(`Delete ${contact.name || "this contact"}? Their chats stay in the inbox.`)) return;
                await api(`/api/contacts?id=${contact.id}`, { method: "DELETE" });
                onDeleted();
              }}
            >
              Delete
            </Button>
          )}
          <Button variant="ghost" size="sm" className="ml-auto" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={save}>
            {contact ? "Save" : "Add contact"}
          </Button>
        </footer>
      </aside>
    </div>
  );
}
