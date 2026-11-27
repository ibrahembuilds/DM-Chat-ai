"use client";

import { Clock, Mail, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, Empty, Field, Input, Select, Switch, cx } from "@/components/ui";
import { api, errorText, usePoll } from "@/lib/client";
import type { EmailTemplate, Enrollment, Sequence } from "@/lib/types";

type Row = Omit<Sequence, "enrollments"> & { enrollments: (Enrollment & { name: string; email: string })[] };

const STATUS = { active: "In it", done: "Finished", stopped: "Stopped" } as const;

/** Email → Sequences: a series of emails with waits in between. */
export function Sequences() {
  const { data, refresh } = usePoll<Row[]>("/api/email/sequences", 5000);
  const { data: templates } = usePoll<EmailTemplate[]>("/api/email/templates", 30000);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = data?.find((s) => s.id === openId);

  if (open) return <Editor key={open.id} s={open} templates={templates ?? []} onBack={() => setOpenId(null)} onChange={refresh} />;

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button
          disabled={!templates?.length}
          onClick={async () => {
            const s = await api<Row>("/api/email/sequences", { method: "POST", json: {} });
            await refresh();
            setOpenId(s.id);
          }}
        >
          <Plus size={15} /> New sequence
        </Button>
      </div>
      {data?.length === 0 && <Empty title="No sequences yet">Welcome new leads with a series of emails, e.g. welcome → tips two days later → an offer.</Empty>}
      <ul className="space-y-2">
        {data?.map((s) => {
          const active = s.enrollments.filter((e) => e.status === "active").length;
          return (
            <li key={s.id}>
              <button onClick={() => setOpenId(s.id)} className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-line bg-bg px-4 py-3 text-left hover:border-line-strong">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{s.name}</span>
                  <span className="text-[13px] text-muted">
                    {s.steps.length} email{s.steps.length === 1 ? "" : "s"} · {s.startTag ? `starts with #${s.startTag}` : "starts from an automation"} · {active} in it now
                  </span>
                </span>
                <span className={cx("text-xs font-medium", s.enabled ? "text-success" : "text-faint")}>{s.enabled ? "On" : "Off"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Editor({ s, templates, onBack, onChange }: { s: Row; templates: EmailTemplate[]; onBack: () => void; onChange: () => void }) {
  const [draft, setDraft] = useState(s);
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<Row>) => (setDraft((d) => ({ ...d, ...patch })), setDirty(true));
  const setStep = (i: number, patch: Partial<Row["steps"][number]>) => set({ steps: draft.steps.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  async function save(extra: Partial<Row> = {}) {
    try {
      const { enrollments, ...rest } = { ...draft, ...extra };
      void enrollments;
      await api("/api/email/sequences", { method: "POST", json: rest });
      setDirty(false);
      onChange();
      setNote({ ok: true, text: "Saved." });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    }
  }

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="text-[13px] text-muted hover:text-text">
        ← All sequences
      </button>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Sequence name" htmlFor="sq-name">
          <Input id="sq-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} className="w-72" />
        </Field>
        <label className="mb-2 flex items-center gap-2 text-[13px]">
          <Switch
            label="Sequence on"
            checked={draft.enabled}
            onChange={(enabled) => {
              setDraft((d) => ({ ...d, enabled }));
              save({ enabled });
            }}
          />
          {draft.enabled ? "On" : "Off"}
        </label>
      </div>

      <Field label="Starts when someone gets the tag" htmlFor="sq-tag" hint="Leave empty to start it only from an automation's “Add to sequence” step. Tags added before you switch it on don't count.">
        <Input id="sq-tag" value={draft.startTag} onChange={(e) => set({ startTag: e.target.value })} placeholder="e.g. lead" className="w-72" />
      </Field>

      <div className="space-y-2">
        <p className="text-[13px] font-medium">Emails</p>
        <ol className="space-y-2">
          {draft.steps.map((st, i) => (
            <li key={st.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3 text-[13px]">
              <Clock size={14} className="text-muted" />
              Wait
              <Input type="number" min={0} aria-label="Wait" value={st.amount} onChange={(e) => setStep(i, { amount: Math.max(0, Number(e.target.value) || 0) })} className="h-8 w-20" />
              <Select aria-label="Unit" value={st.unit} onChange={(e) => setStep(i, { unit: e.target.value as "minutes" | "hours" | "days" })} className="h-8 w-auto">
                <option value="minutes">minutes</option>
                <option value="hours">hours</option>
                <option value="days">days</option>
              </Select>
              {i === 0 ? "after they join, then send" : "after the last email, then send"}
              <Mail size={14} className="text-muted" />
              <Select aria-label="Email" value={st.templateId} onChange={(e) => setStep(i, { templateId: e.target.value })} className="h-8 w-auto">
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
              <button onClick={() => set({ steps: draft.steps.filter((_, j) => j !== i) })} aria-label="Remove email" className="ml-auto rounded-md p-1.5 text-faint hover:bg-danger-soft hover:text-danger">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ol>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => set({ steps: [...draft.steps, { id: Math.random().toString(36).slice(2, 10), amount: 2, unit: "days", templateId: templates[0]?.id ?? "" }] })}
        >
          <Plus size={14} /> Add an email
        </Button>
      </div>

      <div className="space-y-1.5 text-[13px]">
        <p className="font-medium">Stop when they…</p>
        {(
          [
            ["reply", "reply to you on any channel"],
            ["booked", "book a call"],
            ["won", "buy (lead stage Won)"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2">
            <input type="checkbox" checked={draft.stopOn[k]} onChange={(e) => set({ stopOn: { ...draft.stopOn, [k]: e.target.checked } })} className="accent-[var(--text)]" />
            {label}
          </label>
        ))}
        <p className="text-xs text-muted">Unsubscribing always stops it.</p>
      </div>

      {note && <p className={cx("text-[13px]", note.ok ? "text-muted" : "text-danger")}>{note.text}</p>}
      <div className="flex items-center gap-2">
        <Button onClick={() => save()} disabled={!dirty}>
          {dirty ? "Save" : "Saved"}
        </Button>
        <button
          className="ml-auto text-[13px] text-muted hover:text-danger"
          onClick={async () => {
            if (!window.confirm(`Delete “${s.name}”? People in it stop getting its emails.`)) return;
            await api(`/api/email/sequences?id=${s.id}`, { method: "DELETE" });
            onBack();
            onChange();
          }}
        >
          Delete
        </button>
      </div>

      <div>
        <p className="mb-2 text-[13px] font-medium">People ({s.enrollments.length})</p>
        {s.enrollments.length === 0 ? (
          <p className="text-[13px] text-muted">Nobody yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {s.enrollments.map((e) => (
              <li key={e.contactId} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{e.name}</span> <span className="text-muted">{e.email}</span>
                </span>
                <span className="text-muted">
                  {STATUS[e.status]}
                  {e.status === "active" ? ` · email ${e.step + 1} of ${s.steps.length}, ${new Date(e.nextAt).toLocaleString()}` : e.reason ? ` · ${e.reason}` : ""}
                </span>
                {e.status === "active" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await api(`/api/email/sequences/${s.id}`, { method: "POST", json: { action: "stop", contactId: e.contactId } });
                      onChange();
                    }}
                  >
                    Stop
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
