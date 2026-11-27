"use client";

import { Pause, Play, Plus, Send, Trash2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { ChannelLogo } from "@/components/logos";
import { Button, Empty, Field, Input, Select, cx } from "@/components/ui";
import { api, errorText, usePoll } from "@/lib/client";
import type { Audience, Campaign, Channel, EmailTemplate, Stage } from "@/lib/types";
import { CHANNELS, CHANNEL_LABEL, STAGES, STAGE_LABEL } from "@/lib/types";

type Stats = { total: number; sent: number; failed: number; queued: number; opened: number; clicked: number; unsubscribed: number };
type Row = Omit<Campaign, "recipients"> & { stats: Stats };

const STATUS: Record<Campaign["status"], string> = { draft: "Draft", scheduled: "Scheduled", sending: "Sending", sent: "Sent", paused: "Paused" };
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "–");

/** Email → Campaigns: one email to a group of contacts. */
export function Campaigns() {
  const { data, refresh } = usePoll<Row[]>("/api/email/campaigns", 5000);
  const { data: templates } = usePoll<EmailTemplate[]>("/api/email/templates", 30000);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = data?.find((c) => c.id === openId);

  async function create(copy?: Row) {
    const r = await api<{ campaign: Row }>("/api/email/campaigns", {
      method: "POST",
      json: copy ? { name: `Copy of ${copy.name}`, templateId: copy.templateId, audience: copy.audience } : {},
    });
    await refresh();
    setOpenId(r.campaign.id);
  }

  if (open) return <Editor key={open.id} c={open} templates={templates ?? []} onBack={() => setOpenId(null)} onChange={refresh} onDuplicate={() => create(open)} />;

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => create()} disabled={!templates?.length}>
          <Plus size={15} /> New campaign
        </Button>
      </div>
      {data?.length === 0 && <Empty title="No campaigns yet">Send one email to a group of contacts, like everyone tagged &ldquo;lead&rdquo;.</Empty>}
      <ul className="space-y-2">
        {data?.map((c) => (
          <li key={c.id}>
            <button onClick={() => setOpenId(c.id)} className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-line bg-bg px-4 py-3 text-left hover:border-line-strong">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="text-[13px] text-muted">
                  {c.status === "draft"
                    ? "Not sent yet"
                    : `Sent ${c.stats.sent} of ${c.stats.total} · Opened ${pct(c.stats.opened, c.stats.sent)} · Clicked ${pct(c.stats.clicked, c.stats.sent)}`}
                  {c.status === "scheduled" && c.scheduledAt && ` · Goes out ${new Date(c.scheduledAt).toLocaleString()}`}
                </span>
              </span>
              <span className={cx("rounded-full px-2 py-0.5 text-xs font-medium", c.status === "sending" ? "bg-subtle text-text" : "text-muted")}>{STATUS[c.status]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Editor({ c, templates, onBack, onChange, onDuplicate }: { c: Row; templates: EmailTemplate[]; onBack: () => void; onChange: () => void; onDuplicate: () => void }) {
  const [name, setName] = useState(c.name);
  const [templateId, setTemplateId] = useState(c.templateId);
  const [audience, setAudience] = useState<Audience>(c.audience);
  const [reach, setReach] = useState<{ count: number; sample: string[]; tags: string[] } | null>(null);
  const [at, setAt] = useState("");
  const [testTo, setTestTo] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const draft = c.status === "draft";

  useEffect(() => {
    let live = true;
    api<{ count: number; sample: string[]; tags: string[] }>("/api/email/audience", { method: "POST", json: { audience } }).then((r) => live && setReach(r));
    return () => {
      live = false;
    };
  }, [audience]);

  const save = () => api("/api/email/campaigns", { method: "POST", json: { id: c.id, name, ...(draft ? { templateId, audience } : {}) } });
  async function act(action: "send" | "schedule" | "pause" | "resume") {
    setNote(null);
    try {
      if (action === "send" && !window.confirm(`Send this email to ${reach?.count ?? 0} people now?`)) return;
      await save();
      await api(`/api/email/campaigns/${c.id}`, { method: "POST", json: { action, ...(action === "schedule" ? { at: new Date(at).toISOString() } : {}) } });
      onChange();
      setNote({ ok: true, text: action === "send" ? "Sending now. It goes out in small batches." : action === "schedule" ? "Scheduled." : action === "pause" ? "Paused." : "Sending again." });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    }
  }
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="text-[13px] text-muted hover:text-text">
        ← All campaigns
      </button>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Campaign name" htmlFor="c-name">
          <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => save().then(onChange)} />
        </Field>
        <Field label="Email" htmlFor="c-tpl" hint="Edit it in the Templates tab.">
          <Select id="c-tpl" value={templateId} disabled={!draft} onChange={(e) => setTemplateId(e.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {draft ? (
        <div className="space-y-3 rounded-xl border border-line p-4">
          <p className="flex items-center gap-2 font-medium">
            <Users size={15} /> Who gets it
          </p>
          <Chips label="Tagged" options={reach?.tags ?? []} selected={audience.tags} render={(t) => `#${t}`} onToggle={(t) => setAudience({ ...audience, tags: toggle(audience.tags, t) })} />
          <Chips<Stage> label="Lead stage" options={STAGES} selected={audience.stages} render={(s) => STAGE_LABEL[s]} onToggle={(s) => setAudience({ ...audience, stages: toggle(audience.stages, s) })} />
          <Chips<Channel>
            label="Talked to you on"
            options={CHANNELS}
            selected={audience.channels}
            render={(ch) => (
              <span className="inline-flex items-center gap-1">
                <ChannelLogo channel={ch} size={12} /> {CHANNEL_LABEL[ch]}
              </span>
            )}
            onToggle={(ch) => setAudience({ ...audience, channels: toggle(audience.channels, ch) })}
          />
          <label className="flex items-center gap-2 text-[13px]">
            People who match
            <Select value={audience.match} onChange={(e) => setAudience({ ...audience, match: e.target.value as "any" | "all" })} className="h-8 w-auto">
              <option value="any">any of these</option>
              <option value="all">all of these</option>
            </Select>
          </label>
          <p className="rounded-lg bg-subtle px-3 py-2 text-[13px]">
            <b>{reach?.count ?? "…"} people</b> {reach?.sample.length ? `(${reach.sample.join(", ")}${reach.count > reach.sample.length ? ", …" : ""})` : ""}. People without an email or who
            unsubscribed are left out automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            ["Sent", `${c.stats.sent}/${c.stats.total}`],
            ["Opened", pct(c.stats.opened, c.stats.sent)],
            ["Clicked", pct(c.stats.clicked, c.stats.sent)],
            ["Unsubscribed", String(c.stats.unsubscribed)],
            ["Failed", String(c.stats.failed)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-line p-3">
              <p className="text-xs text-muted">{k}</p>
              <p className="text-lg font-semibold tabular-nums">{v}</p>
            </div>
          ))}
        </div>
      )}

      {note && <p className={cx("text-[13px]", note.ok ? "text-muted" : "text-danger")}>{note.text}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {draft && (
          <>
            <Button onClick={() => act("send")} disabled={!reach?.count}>
              <Send size={14} /> Send now
            </Button>
            <Input type="datetime-local" aria-label="Send at" value={at} onChange={(e) => setAt(e.target.value)} className="h-9 w-auto" />
            <Button variant="ghost" onClick={() => act("schedule")} disabled={!at || !reach?.count}>
              Schedule
            </Button>
          </>
        )}
        {(c.status === "sending" || c.status === "scheduled") && (
          <Button variant="ghost" onClick={() => act("pause")}>
            <Pause size={14} /> Pause
          </Button>
        )}
        {c.status === "paused" && (
          <Button onClick={() => act("resume")}>
            <Play size={14} /> Resume
          </Button>
        )}
        {!draft && (
          <Button variant="ghost" onClick={onDuplicate}>
            Duplicate
          </Button>
        )}
        <span className="ml-auto flex items-center gap-2">
          <Input type="email" aria-label="Send a test to" placeholder="Send a test to…" value={testTo} onChange={(e) => setTestTo(e.target.value)} className="h-9 w-48" />
          <Button
            variant="ghost"
            disabled={!testTo}
            onClick={() =>
              api("/api/email/test", { method: "POST", json: { to: testTo, templateId } }).then(
                () => setNote({ ok: true, text: `Test sent to ${testTo}.` }),
                (err) => setNote({ ok: false, text: errorText(err) }),
              )
            }
          >
            Test
          </Button>
          <button
            aria-label="Delete campaign"
            className="rounded-md p-2 text-faint hover:bg-danger-soft hover:text-danger"
            onClick={async () => {
              if (!window.confirm(`Delete “${c.name}”?`)) return;
              await api(`/api/email/campaigns?id=${c.id}`, { method: "DELETE" });
              onBack();
              onChange();
            }}
          >
            <Trash2 size={15} />
          </button>
        </span>
      </div>
    </div>
  );
}

function Chips<T extends string>({ label, options, selected, render, onToggle }: { label: string; options: readonly T[]; selected: T[]; render: (v: T) => React.ReactNode; onToggle: (v: T) => void }) {
  if (!options.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="w-32 shrink-0 text-muted">{label}</span>
      {options.map((o) => (
        <button
          key={o}
          aria-pressed={selected.includes(o)}
          onClick={() => onToggle(o)}
          className={cx("rounded-full border px-2.5 py-0.5 text-xs transition", selected.includes(o) ? "border-text bg-hover font-medium" : "border-line text-muted hover:border-line-strong")}
        >
          {render(o)}
        </button>
      ))}
    </div>
  );
}
