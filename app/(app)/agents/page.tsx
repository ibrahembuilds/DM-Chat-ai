"use client";

import Link from "next/link";
import { BookOpen } from "lucide-react";
import { useState } from "react";
import { Icon } from "@/components/shell";
import { ManageUsage } from "@/components/ai/chatgpt-plan";
import { ModelField, useModels } from "@/components/ai/model-field";
import { AGENT_HEX, AgentAvatar, Button, DemoNote, Empty, Field, Input, Select, Switch, Tabs, Textarea, cx } from "@/components/ui";
import { count, type SourceRow } from "@/components/knowledge/shared";
import { ROLE_TEMPLATES } from "@/lib/agents/templates";
import { OWN_AGENT_MODEL } from "@/lib/types";
import type { CoachReport, Suggestion } from "@/lib/ai/coach";
import type { AgentResult } from "@/lib/ai/run-agent";
import { api, errorText, plural, useAgents, usePoll, type AgentWithStats } from "@/lib/client";
import type { Agent, AgentColor, AgentRole, PublicProvider, Stage, Tone } from "@/lib/types";
import { STAGE_LABEL } from "@/lib/types";

type ProvidersRes = { providers: PublicProvider[]; presets: Record<string, { label: string; models: string[] }> };
type Tab = "setup" | "model" | "test" | "improve";

const ROLE_ORDER: AgentRole[] = ["setter", "support", "sales", "custom"];
const COLORS = Object.keys(AGENT_HEX) as AgentColor[];
const TONES: { id: Tone; label: string }[] = [
  { id: "friendly", label: "Friendly" },
  { id: "professional", label: "Professional" },
  { id: "playful", label: "Playful" },
];

export default function AgentsPage() {
  const { data: agents, refresh } = useAgents();
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const current = agents?.find((a) => a.id === selected) ?? (creating ? undefined : agents?.[0]);

  async function create(role: AgentRole) {
    const used = new Set(agents?.map((a) => a.color));
    const color = COLORS.find((c) => !used.has(c)) ?? "slate";
    setProblem(null);
    try {
      const a = await api<Agent>("/api/agents", { method: "POST", json: { role, color, name: ROLE_TEMPLATES[role].label } });
      setCreating(false);
      setSelected(a.id);
      refresh();
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="shrink-0 border-b border-line md:w-[280px] md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-4 pt-5 pb-3">
          <h1 className="text-lg font-semibold tracking-tight">Agents</h1>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Icon d="M12 5v14M5 12h14" size={14} />
            New
          </Button>
        </div>
        <ul className="flex gap-1 overflow-auto p-2 md:block md:space-y-0.5">
          {agents?.map((a) => (
            <li key={a.id}>
              <button
                onClick={() => {
                  setCreating(false);
                  setSelected(a.id);
                }}
                className={cx(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition",
                  !creating && current?.id === a.id ? "bg-hover" : "hover:bg-panel",
                  !a.enabled && "opacity-50",
                )}
              >
                <AgentAvatar name={a.name} color={a.color} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{a.name}</span>
                    {!a.live && <span className="rounded bg-subtle px-1 text-[10px] font-medium text-muted uppercase">Demo</span>}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {ROLE_TEMPLATES[a.role].label} · {plural(a.stats.chats, "chat")} · {plural(a.stats.wins, "win")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="min-w-0 flex-1 overflow-auto">
        {problem && <p className="px-6 pt-6 text-[13px] text-danger">{problem}</p>}
        {creating || (agents && agents.length === 0) ? (
          <NewAgent onPick={create} onCancel={agents?.length ? () => setCreating(false) : undefined} />
        ) : current ? (
          <Editor key={current.id} agent={current} onSaved={refresh} onDeleted={() => (setSelected(null), refresh())} />
        ) : (
          <p className="p-8 text-faint">Loading…</p>
        )}
      </section>
    </div>
  );
}

function NewAgent({ onPick, onCancel }: { onPick: (r: AgentRole) => void; onCancel?: () => void }) {
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <h2 className="text-xl font-semibold tracking-tight">What should this agent do?</h2>
      <p className="mt-1 text-muted">Pick a starting point. You can change everything afterwards.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {ROLE_ORDER.map((r) => (
          <button key={r} onClick={() => onPick(r)} className="rounded-xl border border-line p-5 text-left transition hover:border-text hover:shadow-soft">
            <p className="font-medium">{ROLE_TEMPLATES[r].label}</p>
            <p className="mt-1 text-[13px] text-muted">{ROLE_TEMPLATES[r].blurb}</p>
          </button>
        ))}
      </div>
      {onCancel && (
        <Button variant="ghost" className="mt-4" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </div>
  );
}

function Editor({ agent, onSaved, onDeleted }: { agent: AgentWithStats; onSaved: () => void; onDeleted: () => void }) {
  const [draft, setDraft] = useState<Agent>(agent);
  const [tab, setTab] = useState<Tab>("setup");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = JSON.stringify(strip(draft)) !== JSON.stringify(strip(agent));
  const set = (patch: Partial<Agent>) => setDraft((d) => ({ ...d, ...patch }));

  async function save(next = draft) {
    setSaving(true);
    setProblem(null);
    try {
      await api("/api/agents", { method: "POST", json: strip(next) });
      onSaved();
    } catch (e) {
      setProblem(`Not saved: ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-6 pt-8 pb-24">
      <div className="mb-6 flex items-center gap-4">
        <AgentAvatar name={draft.name || "?"} color={draft.color} size={48} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-semibold tracking-tight">{draft.name || "Untitled agent"}</h2>
          <p className="text-[13px] text-muted">
            {ROLE_TEMPLATES[draft.role].label} · {agent.live ? "Live" : "Demo mode"} · {plural(agent.stats.chats, "chat")}
            {agent.stats.handedOff > 0 && ` · ${agent.stats.handedOff} ${agent.stats.handedOff === 1 ? "needs" : "need"} you`}
          </p>
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted">
          {draft.enabled ? "On" : "Off"}
          <Switch
            label={draft.enabled ? "Turn agent off" : "Turn agent on"}
            checked={draft.enabled}
            onChange={(enabled) => {
              const next = { ...draft, enabled };
              setDraft(next);
              save(next);
            }}
          />
        </label>
      </div>

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "setup", label: "Setup" },
          { id: "model", label: "Model" },
          { id: "test", label: "Test" },
          { id: "improve", label: "Improve" },
        ]}
      />

      <div className="pt-6">
        {tab === "setup" && <Setup draft={draft} set={set} onDelete={onDeleted} />}
        {tab === "model" && <ModelTab draft={draft} set={set} />}
        {tab === "test" && <TestChat agent={agent} dirty={dirty} />}
        {tab === "improve" && (
          <Improve
            agent={agent}
            dirty={dirty}
            onApply={(s) => {
              const next = { ...draft, [s.field]: [draft[s.field], s.addText].filter(Boolean).join("\n") };
              setDraft(next);
              save(next);
            }}
          />
        )}
      </div>

      {dirty && (
        <div className="fixed right-6 bottom-20 left-6 z-10 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-line bg-bg px-4 py-2.5 shadow-soft md:bottom-6 md:left-[256px]">
          <span className={cx("text-[13px]", problem ? "text-danger" : "text-muted")}>{problem ?? "Unsaved changes"}</span>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setDraft(agent)}>
            Discard
          </Button>
          <Button size="sm" onClick={() => save()} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Removes the read-only fields the API adds, so drafts compare and save cleanly. */
function strip(a: Agent | AgentWithStats): Agent {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { live, stats, ...rest } = a as AgentWithStats;
  return rest;
}

function Setup({ draft, set, onDelete }: { draft: Agent; set: (p: Partial<Agent>) => void; onDelete: () => void }) {
  const t = ROLE_TEMPLATES[draft.role];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="name" hint="Customers may see this name.">
          <Input id="name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Role" htmlFor="role" hint={t.blurb}>
          <Select id="role" value={draft.role} onChange={(e) => set({ role: e.target.value as AgentRole })}>
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {ROLE_TEMPLATES[r].label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="flex flex-wrap items-start gap-8">
        <Field label="Color">
          <div className="flex gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                aria-label={c}
                aria-pressed={draft.color === c}
                onClick={() => set({ color: c })}
                className={cx("h-6 w-6 rounded-full ring-offset-2 ring-offset-bg", draft.color === c && "ring-2 ring-text")}
                style={{ background: AGENT_HEX[c] }}
              />
            ))}
          </div>
        </Field>
        <Field label="Tone">
          <div className="flex rounded-lg border border-line p-0.5">
            {TONES.map((tn) => (
              <button
                key={tn.id}
                onClick={() => set({ tone: tn.id })}
                aria-pressed={draft.tone === tn.id}
                className={cx("rounded-md px-3 py-1 text-[13px]", draft.tone === tn.id ? "bg-primary text-primary-text" : "text-muted hover:text-text")}
              >
                {tn.label}
              </button>
            ))}
          </div>
        </Field>
      </div>

      <Field label="Goal" htmlFor="goal" hint="One sentence. What does a win look like?">
        <Input id="goal" value={draft.goal} onChange={(e) => set({ goal: e.target.value })} placeholder={ROLE_TEMPLATES.setter.goal} />
      </Field>

      <Field label="Instructions" htmlFor="instructions" hint="The steps the agent follows. Numbered steps work best.">
        <Textarea id="instructions" rows={9} value={draft.instructions} onChange={(e) => set({ instructions: e.target.value })} className="font-mono text-[13px]" />
      </Field>

      <Field
        label={t.linkLabel}
        htmlFor="link"
        hint={
          draft.role === "setter" ? (
            <>
              The agent shares this at the right moment. With{" "}
              <Link href="/settings#booking" className="underline">
                booking
              </Link>{" "}
              on, it offers free times and books the call itself instead.
            </>
          ) : (
            "The agent shares this at the right moment."
          )
        }
      >
        <Input id="link" value={draft.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" />
      </Field>

      <Field
        label="Extra knowledge"
        htmlFor="knowledge"
        hint={
          <>
            Facts only this agent needs. Shared facts (prices, hours, policies) go in{" "}
            <Link href="/settings" className="underline">
              Settings → Business info
            </Link>
            .
          </>
        }
      >
        <Textarea id="knowledge" rows={5} value={draft.knowledge} onChange={(e) => set({ knowledge: e.target.value })} />
      </Field>

      <LibraryLine agentId={draft.id} />

      <div className="border-t border-line pt-6">
        <Button
          variant="danger"
          onClick={async () => {
            if (!window.confirm(`Delete ${draft.name}? Its chats will be left without an agent.`)) return;
            try {
              await api(`/api/agents?id=${draft.id}`, { method: "DELETE" });
              onDelete();
            } catch (e) {
              window.alert(errorText(e));
            }
          }}
        >
          Delete agent
        </Button>
      </div>
    </div>
  );
}

function ModelTab({ draft, set }: { draft: Agent; set: (p: Partial<Agent>) => void }) {
  const { data } = usePoll<ProvidersRes>("/api/providers", 30000);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const provider = data?.providers.find((p) => p.id === draft.providerId);
  const own = provider?.kind === "webhook";
  const { models, loading } = useModels(own ? null : provider?.id, provider ? (data?.presets[provider.kind]?.models ?? []) : []);

  async function runTest() {
    setTesting(true);
    setTest(null);
    const r = await api<{ ok: boolean; ms?: number; error?: string }>("/api/providers/test", {
      method: "POST",
      json: { providerId: draft.providerId, model: draft.model },
    }).catch((e) => ({ ok: false, error: errorText(e) }) as { ok: boolean; error?: string; ms?: number });
    setTest(r.ok ? { ok: true, text: `Connected in ${(r.ms! / 1000).toFixed(1)}s` } : { ok: false, text: r.error ?? "Failed" });
    setTesting(false);
  }

  if (!data) return <p className="text-faint">Loading…</p>;
  return (
    <div className="space-y-6">
      {data.providers.length === 0 && (
        <Empty title="No AI connected yet">
          This agent runs in demo mode.{" "}
          <Link href="/settings#ai" className="font-medium text-text underline">
            Connect OpenAI, Anthropic, OpenRouter, DeepSeek or your own agent
          </Link>{" "}
          to make it live.
        </Empty>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="AI" htmlFor="provider" hint={own ? "Your own agent decides what to say. The setup tab is sent along so it can use it." : undefined}>
          <Select
            id="provider"
            value={draft.providerId ?? ""}
            onChange={(e) => {
              const p = data.providers.find((x) => x.id === e.target.value);
              set({ providerId: p?.id ?? null, model: !p ? "" : p.kind === "webhook" ? OWN_AGENT_MODEL : (data.presets[p.kind]?.models[0] ?? "") });
              setTest(null);
            }}
          >
            <option value="">Demo mode (no AI)</option>
            {data.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        {!own && (
          <Field label="Model" htmlFor="model" hint={provider?.plan ? <>Using ChatGPT plan · <ManageUsage /></> : provider ? "The models your key can use. Search, or type any model ID." : undefined}>
            <ModelField id="model" value={draft.model} disabled={!provider} models={models} loading={loading} onChange={(model) => (set({ model }), setTest(null))} />
          </Field>
        )}
      </div>
      {provider && (
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={runTest} disabled={testing || !draft.model}>
            {testing ? "Testing…" : "Test connection"}
          </Button>
          {test && <span className={cx("text-[13px]", test.ok ? "text-ok" : "text-danger")}>{test.text}</span>}
        </div>
      )}
      {!own && <p className="text-[13px] text-muted">Tip: small, fast models are great for DMs. Use a bigger one for sales agents that handle complex questions.</p>}
    </div>
  );
}

type TestMsg = { from: "customer" | "agent"; text: string; meta?: string };

function TestChat({ agent, dirty }: { agent: AgentWithStats; dirty: boolean }) {
  const [msgs, setMsgs] = useState<TestMsg[]>([]);
  const [stage, setStage] = useState<Stage>("new");
  const [notes, setNotes] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const starters =
    agent.role === "setter"
      ? ["Hey, saw your post about coaching", "How much is it?", "I just booked a call!"]
      : agent.role === "sales"
        ? ["Which option is best for beginners?", "Is it worth the price?", "Just bought it!"]
        : ["What are your support hours?", "Can I get a refund?", "I want to talk to a person"];

  async function ask(q: string) {
    if (!q.trim() || busy) return;
    const next = [...msgs, { from: "customer" as const, text: q.trim() }];
    setMsgs(next);
    setText("");
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<AgentResult>(`/api/agents/${agent.id}/try`, {
        method: "POST",
        json: { messages: next.map(({ from, text }) => ({ from, text })), stage, notes },
      });
      const meta = [r.stage && `Moved to ${STAGE_LABEL[r.stage]}`, r.handoff && `Handed off: ${r.handoffReason ?? "needs a human"}`].filter(Boolean).join(" · ");
      if (r.stage) setStage(r.stage);
      if (r.note) setNotes(r.note);
      setMsgs([...next, { from: "agent", text: r.text, meta }]);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {dirty && <p className="text-[13px] text-warn">Save your changes to test them.</p>}
      {!agent.live && <DemoNote />}
      <div className="flex h-[440px] flex-col rounded-xl border border-line">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[13px] text-muted">
          Stage: <span className="font-medium text-text">{STAGE_LABEL[stage]}</span>
          {msgs.length > 0 && (
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => (setMsgs([]), setStage("new"), setNotes(""))}>
              Start over
            </Button>
          )}
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
          {msgs.length === 0 && (
            <div className="flex flex-wrap gap-2">
              {starters.map((q) => (
                <button key={q} onClick={() => ask(q)} className="rounded-full border border-line px-3 py-1.5 text-[13px] hover:border-text">
                  {q}
                </button>
              ))}
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={cx("rise flex flex-col", m.from === "agent" ? "items-end" : "items-start")}>
              <div
                className={cx(
                  "max-w-[80%] rounded-2xl px-3.5 py-2 leading-relaxed",
                  m.from === "agent" ? "rounded-br-md border bg-bg" : "rounded-bl-md bg-subtle",
                )}
                style={m.from === "agent" ? { borderColor: `color-mix(in srgb, ${AGENT_HEX[agent.color]} 35%, var(--line))` } : undefined}
                dir="auto"
              >
                {m.text}
              </div>
              {m.meta && <span className="mt-1 text-xs text-muted">{m.meta}</span>}
            </div>
          ))}
          {busy && <p className="text-right text-[13px] text-faint">{agent.name} is typing…</p>}
          {problem && <p className="text-[13px] text-danger">{problem}</p>}
        </div>
        <form
          className="flex gap-2 border-t border-line p-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            ask(text);
          }}
        >
          <Input aria-label="Test message" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write as a customer…" className="border-0 bg-subtle" />
          <Button type="submit" disabled={busy || !text.trim()}>
            Send
          </Button>
        </form>
      </div>
    </div>
  );
}

function Improve({ agent, dirty, onApply }: { agent: AgentWithStats; dirty: boolean; onApply: (s: Suggestion) => void }) {
  const [report, setReport] = useState<CoachReport | null>(null);
  const [applied, setApplied] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setProblem(null);
    setApplied(new Set());
    try {
      setReport(await api<CoachReport>(`/api/agents/${agent.id}/coach`, { method: "POST" }));
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-5">
        <div className="min-w-0 flex-1">
          <p className="font-medium">AI coach</p>
          <p className="text-[13px] text-muted">Reads {agent.name}&apos;s recent chats and suggests exact changes to make it better. You approve each one.</p>
        </div>
        <Button onClick={run} disabled={busy || dirty}>
          {busy ? "Reviewing chats…" : report ? "Review again" : "Review recent chats"}
        </Button>
      </div>
      {dirty && <p className="text-[13px] text-warn">Save your changes first.</p>}
      {problem && <p className="text-[13px] text-danger">{problem}</p>}
      {report && (
        <>
          <p className="text-muted">{report.summary}</p>
          {report.suggestions.length === 0 && <Empty title="No suggestions right now">Come back after a few more chats.</Empty>}
          {report.suggestions.map((s, i) => (
            <div key={i} className="rise rounded-xl border border-line p-5">
              <div className="flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{s.title}</p>
                  <p className="mt-0.5 text-[13px] text-muted">{s.why}</p>
                </div>
                <Button
                  size="sm"
                  variant={applied.has(i) ? "ghost" : "secondary"}
                  disabled={applied.has(i)}
                  onClick={() => {
                    onApply(s);
                    setApplied(new Set(applied).add(i));
                  }}
                >
                  {applied.has(i) ? "Added" : `Add to ${s.field}`}
                </Button>
              </div>
              <pre className="mt-3 rounded-lg bg-subtle p-3 font-mono text-xs whitespace-pre-wrap text-muted">{s.addText}</pre>
            </div>
          ))}
          {report.demo && <DemoNote>The coach only spots unanswered questions right now. Connect a model for full reviews.</DemoNote>}
        </>
      )}
    </div>
  );
}

/** "Knowledge library: uses 3 sources · Manage" */
function LibraryLine({ agentId }: { agentId: string }) {
  const { data } = usePoll<SourceRow[]>("/api/knowledge", 30000);
  if (!data) return null;
  const mine = data.filter((s) => s.status === "ready" && (s.agentIds === "all" || s.agentIds.includes(agentId)));
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line px-4 py-3 text-[13px]">
      <BookOpen size={16} className="text-muted" />
      <span className="flex-1">
        <span className="font-medium">Knowledge library:</span>{" "}
        <span className="text-muted">
          {mine.length === 0 ? "no sources yet" : `uses ${mine.length} ${mine.length === 1 ? "source" : "sources"} (${count(mine.reduce((n, s) => n + s.chunks, 0), "passage")})`}
        </span>
      </span>
      <Link href="/knowledge" className="font-medium hover:underline">
        Manage
      </Link>
    </div>
  );
}
