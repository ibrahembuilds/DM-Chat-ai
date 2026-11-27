"use client";

import { ArrowDown, ArrowUp, Heading, Image as ImageIcon, Minus, MousePointerClick, Plus, Trash2, Type } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Empty, Field, Input, Textarea, cx } from "@/components/ui";
import { api, errorText, usePoll } from "@/lib/client";
import { emptyContact } from "@/lib/contacts";
import { renderTemplate } from "@/lib/email/render";
import type { EmailBlock, EmailTemplate } from "@/lib/types";

const BLOCKS: { type: EmailBlock["type"]; label: string; icon: typeof Type }[] = [
  { type: "heading", label: "Heading", icon: Heading },
  { type: "text", label: "Text", icon: Type },
  { type: "button", label: "Button", icon: MousePointerClick },
  { type: "image", label: "Image", icon: ImageIcon },
  { type: "divider", label: "Line", icon: Minus },
];

const rid = () => Math.random().toString(36).slice(2, 10);
function blank(type: EmailBlock["type"]): EmailBlock {
  if (type === "heading") return { id: rid(), type, text: "A heading" };
  if (type === "text") return { id: rid(), type, text: "" };
  if (type === "button") return { id: rid(), type, text: "Learn more", url: "https://" };
  if (type === "image") return { id: rid(), type, url: "", alt: "" };
  return { id: rid(), type };
}

const SAMPLE = emptyContact({ name: "Jess", email: "jess@example.com", fields: { goal: "get stronger" } });

/** Email → Templates: a list of saved emails and a block editor with a live preview. */
export function Templates({ business }: { business: string }) {
  const { data, refresh } = usePoll<EmailTemplate[]>("/api/email/templates", 30000);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = data?.find((t) => t.id === openId) ?? data?.[0];

  async function create() {
    const t = await api<EmailTemplate>("/api/email/templates", { method: "POST", json: { name: "New email" } });
    await refresh();
    setOpenId(t.id);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
      <div className="space-y-1">
        <Button size="sm" onClick={create} className="mb-2 w-full">
          <Plus size={14} /> New template
        </Button>
        {data?.map((t) => (
          <button
            key={t.id}
            onClick={() => setOpenId(t.id)}
            className={cx("block w-full truncate rounded-lg px-3 py-2 text-left text-[13px]", open?.id === t.id ? "bg-hover font-medium" : "text-muted hover:bg-hover hover:text-text")}
          >
            {t.name}
          </button>
        ))}
      </div>
      {!data ? (
        <p className="text-faint">Loading…</p>
      ) : !open ? (
        <Empty title="No templates yet">Make one email you can reuse in automations, campaigns and sequences.</Empty>
      ) : (
        <Editor key={open.id} initial={open} business={business} onSaved={refresh} onDeleted={() => (setOpenId(null), refresh())} />
      )}
    </div>
  );
}

function Editor({ initial, business, onSaved, onDeleted }: { initial: EmailTemplate; business: string; onSaved: () => void; onDeleted: () => void }) {
  const [t, setT] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [testTo, setTestTo] = useState("");
  const set = (patch: Partial<EmailTemplate>) => (setT((x) => ({ ...x, ...patch })), setDirty(true));
  const setBlock = (id: string, patch: Partial<EmailBlock>) => set({ blocks: t.blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as EmailBlock) : b)) });
  const move = (i: number, d: -1 | 1) => {
    const blocks = [...t.blocks];
    [blocks[i], blocks[i + d]] = [blocks[i + d], blocks[i]];
    set({ blocks });
  };
  const preview = useMemo(() => renderTemplate(t, { contact: SAMPLE, business, footer: { address: "Your address", unsubscribeUrl: "#" } }), [t, business]);

  async function save() {
    try {
      await api("/api/email/templates", { method: "POST", json: t });
      setDirty(false);
      onSaved();
      setNote({ ok: true, text: "Saved." });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="space-y-4">
        <Field label="Template name" htmlFor="t-name">
          <Input id="t-name" value={t.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Subject" htmlFor="t-sub">
          <Input id="t-sub" value={t.subject} onChange={(e) => set({ subject: e.target.value })} />
        </Field>
        <Field label="Preview line" htmlFor="t-pre" hint="Shown next to the subject in most inboxes. Optional.">
          <Input id="t-pre" value={t.preview} onChange={(e) => set({ preview: e.target.value })} />
        </Field>

        <div className="space-y-2">
          <p className="text-[13px] font-medium">Content</p>
          {t.blocks.map((b, i) => (
            <div key={b.id} className="rounded-lg border border-line p-3">
              <div className="mb-2 flex items-center gap-1 text-xs font-medium text-muted">
                {BLOCKS.find((x) => x.type === b.type)?.label}
                <span className="ml-auto flex gap-0.5">
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="rounded p-1 hover:bg-hover disabled:opacity-30">
                    <ArrowUp size={13} />
                  </button>
                  <button onClick={() => move(i, 1)} disabled={i === t.blocks.length - 1} aria-label="Move down" className="rounded p-1 hover:bg-hover disabled:opacity-30">
                    <ArrowDown size={13} />
                  </button>
                  <button onClick={() => set({ blocks: t.blocks.filter((x) => x.id !== b.id) })} aria-label="Remove" className="rounded p-1 hover:bg-danger-soft hover:text-danger">
                    <Trash2 size={13} />
                  </button>
                </span>
              </div>
              {b.type === "heading" && <Input aria-label="Heading" value={b.text} onChange={(e) => setBlock(b.id, { text: e.target.value })} />}
              {b.type === "text" && <Textarea aria-label="Text" rows={4} value={b.text} onChange={(e) => setBlock(b.id, { text: e.target.value })} />}
              {b.type === "button" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input aria-label="Button text" value={b.text} onChange={(e) => setBlock(b.id, { text: e.target.value })} />
                  <Input aria-label="Button link" value={b.url} onChange={(e) => setBlock(b.id, { url: e.target.value })} placeholder="https://" />
                </div>
              )}
              {b.type === "image" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input aria-label="Image link" value={b.url} onChange={(e) => setBlock(b.id, { url: e.target.value })} placeholder="https://…/photo.jpg" />
                  <Input aria-label="Describe the image" value={b.alt} onChange={(e) => setBlock(b.id, { alt: e.target.value })} placeholder="What's in the picture" />
                </div>
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            {BLOCKS.map((x) => (
              <button key={x.type} onClick={() => set({ blocks: [...t.blocks, blank(x.type)] })} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium hover:border-text">
                <x.icon size={13} /> {x.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">
            Use <code>{"{name}"}</code>, <code>{"{email}"}</code>, <code>{"{business}"}</code> or any saved answer like <code>{"{goal}"}</code>.
          </p>
        </div>

        {note && <p className={cx("text-[13px]", note.ok ? "text-muted" : "text-danger")}>{note.text}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={save} disabled={!dirty}>
            {dirty ? "Save" : "Saved"}
          </Button>
          <Input aria-label="Send a test to" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="Send a test to…" className="h-9 w-52" />
          <Button
            variant="ghost"
            disabled={!testTo}
            onClick={async () => {
              try {
                if (dirty) await save();
                await api("/api/email/test", { method: "POST", json: { to: testTo, templateId: t.id } });
                setNote({ ok: true, text: `Test sent to ${testTo}.` });
              } catch (err) {
                setNote({ ok: false, text: errorText(err) });
              }
            }}
          >
            Send test
          </Button>
          <button
            className="ml-auto text-[13px] text-muted hover:text-danger"
            onClick={async () => {
              if (!window.confirm(`Delete “${t.name}”?`)) return;
              await api(`/api/email/templates?id=${t.id}`, { method: "DELETE" });
              onDeleted();
            }}
          >
            Delete
          </button>
        </div>
      </div>

      <div className="min-w-0">
        <p className="mb-2 text-[13px] font-medium">
          Preview <span className="font-normal text-muted">· {preview.subject}</span>
        </p>
        <iframe title="Email preview" srcDoc={preview.html} sandbox="" className="h-[640px] w-full rounded-xl border border-line bg-white" />
      </div>
    </div>
  );
}
