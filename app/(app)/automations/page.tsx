"use client";

import { ChevronLeft, Copy, GitBranch, Plus, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Builder } from "@/components/automations/builder";
import { NodeIcon } from "@/components/automations/node-icons";
import { TemplatePicker } from "@/components/automations/template-picker";
import { ChannelLogo } from "@/components/logos";
import { Button, Empty, Input, PageHeader, Switch, cx } from "@/components/ui";
import { api, errorText, useAgents, type AgentWithStats } from "@/lib/client";
import { duplicateAutomation, newStep, outputsOf, problemsOf, shadowedBy, TRIGGER_CHANNELS } from "@/lib/flows";
import type { Automation } from "@/lib/types";
import { TRIGGER_LABEL } from "@/lib/types";

// The canvas (React Flow) is only downloaded when you open a flow, keeping the list page light.
const CanvasEditor = dynamic(() => import("@/components/automations/canvas").then((m) => m.CanvasEditor), {
  ssr: false,
  loading: () => <p className="m-auto text-faint">Loading canvas…</p>,
});

export default function AutomationsPage() {
  const [items, setItems] = useState<Automation[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { data: agents } = useAgents();

  /** Runs a change and says so when it didn't work, instead of failing silently. */
  const attempt = useCallback(async (change: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await change();
    } catch (e) {
      setProblem(errorText(e));
    }
  }, []);
  const load = useCallback(() => api<Automation[]>("/api/automations").then(setItems, (e) => setProblem(errorText(e))), []);
  useEffect(() => {
    load();
  }, [load]);

  const create = (json: Partial<Automation>) =>
    attempt(async () => {
      const a = await api<Automation>("/api/automations", { method: "POST", json });
      await load();
      setPicking(false);
      setEditing(a.id);
    });

  const current = items?.find((a) => a.id === editing);
  if (current) {
    return (
      <Editor
        key={current.id}
        initial={current}
        agents={agents ?? []}
        onBack={() => (setEditing(null), load())}
        onSaved={(a) => setItems((xs) => xs!.map((x) => (x.id === a.id ? a : x)))}
        onDeleted={() => (setEditing(null), load())}
      />
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <PageHeader
        title="Automations"
        description="Visual flows for comments, DMs and story mentions. Build them on a canvas, branch with choices and conditions, and test before going live."
        actions={
          <>
            <Button variant="secondary" onClick={() => setPicking(true)}>
              <Plus size={15} /> New
            </Button>
            <Button onClick={() => setBuilding(true)}>
              <Sparkles size={15} /> Build with AI
            </Button>
          </>
        }
      />

      {problem && <p className="mb-4 text-[13px] text-danger">{problem}</p>}
      {!items && !problem && <p className="text-faint">Loading…</p>}
      {items?.length === 0 && (
        <Empty title="No automations yet">
          Click <b>Build with AI</b> and describe what you want, or click <b>New</b> to start from a template.
        </Empty>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {items?.map((a) => (
          <Card
            key={a.id}
            a={a}
            agents={agents ?? []}
            first={shadowedBy(a, items)?.name}
            onOpen={() => setEditing(a.id)}
            onToggle={(enabled) => attempt(async () => {
              const saved = await api<Automation>("/api/automations", { method: "POST", json: { id: a.id, enabled } });
              setItems((xs) => xs!.map((x) => (x.id === a.id ? saved : x)));
            })}
            onDuplicate={() => attempt(async () => {
              const copy = await api<Automation>("/api/automations", { method: "POST", json: duplicateAutomation(a) });
              setItems((xs) => [copy, ...xs!]);
            })}
            onDelete={() => attempt(async () => {
              if (!window.confirm(`Delete “${a.name}”? This can't be undone.`)) return;
              await api(`/api/automations?id=${a.id}`, { method: "DELETE" });
              setItems((xs) => xs!.filter((x) => x.id !== a.id));
            })}
          />
        ))}
      </div>

      {picking && (
        <TemplatePicker
          onClose={() => setPicking(false)}
          onBlank={() => create({ name: "New automation", enabled: false, steps: [newStep("message")] })}
          onPick={(t) => create(t.build())}
        />
      )}
      {building && (
        <Builder
          agents={agents ?? []}
          onClose={() => (setBuilding(false), load())}
          onSaved={async (a, open) => {
            await load();
            if (open) {
              setBuilding(false);
              setEditing(a.id);
            }
          }}
        />
      )}
    </div>
  );
}

function Card({
  a,
  agents,
  first,
  onOpen,
  onToggle,
  onDuplicate,
  onDelete,
}: {
  a: Automation;
  agents: AgentWithStats[];
  /** Another automation that always answers before this one. */
  first?: string;
  onOpen: () => void;
  onToggle: (v: boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const paths = a.steps.filter((s) => outputsOf(s).length > 1).length;
  const types = [...new Set(a.steps.map((s) => s.type))];
  const fixes = problemsOf(a, agents.length ? agents : undefined).filter((p) => p.level === "fix");
  const warning = fixes.length === 1 ? fixes[0].text : fixes.length ? `${fixes.length} things to fix. Open it to see them.` : first ? `Never runs: “${first}” answers these messages first.` : null;
  return (
    <div className={cx("group flex min-w-0 flex-col rounded-xl border border-line p-4 transition hover:border-line-strong hover:shadow-soft", a.enabled ? "bg-bg" : "bg-panel")}>
      <div className="flex items-start gap-3">
        <NodeIcon type="trigger" size={32} />
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <p className="truncate font-medium group-hover:underline">{a.name}</p>
          <p className="text-[13px] text-muted">
            When someone {TRIGGER_LABEL[a.trigger]}
            {a.keywords.length ? ` with “${a.keywords.join("”, “")}”` : ""}
          </p>
        </button>
        {!a.enabled && <span className="text-xs text-faint">Off</span>}
        <Switch label={`${a.name}: ${a.enabled ? "turn off" : "turn on"}`} checked={a.enabled} onChange={onToggle} />
      </div>
      {warning && (
        <button onClick={onOpen} className="mt-3 flex gap-2 rounded-lg bg-panel px-3 py-2 text-left text-xs text-warn">
          <TriangleAlert size={14} className="mt-px shrink-0" /> {warning}
        </button>
      )}
      <button onClick={onOpen} className="mt-auto flex items-center gap-1.5 pt-4 text-left">
        <span className="flex shrink-0 -space-x-1.5">
          {types.slice(0, 6).map((t) => (
            <span key={t} className="rounded-lg ring-2 ring-bg">
              <NodeIcon type={t} size={24} />
            </span>
          ))}
        </span>
        <span className="ml-2 truncate text-xs text-muted">
          {a.steps.length} {a.steps.length === 1 ? "step" : "steps"}
          {paths > 0 && ` · ${paths} branch${paths > 1 ? "es" : ""}`}
        </span>
        {paths > 0 && <GitBranch size={13} className="hidden shrink-0 text-faint sm:block" />}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {(a.channels?.length ? a.channels : TRIGGER_CHANNELS[a.trigger]).map((c) => (
            <ChannelLogo key={c} channel={c} size={14} />
          ))}
          <span className="ml-1 text-xs whitespace-nowrap text-faint" title="How often it ran">
            ran {a.fired}×
          </span>
        </span>
      </button>
      <div className="-mx-1.5 -mb-1.5 mt-3 flex gap-1 border-t border-line pt-2 text-xs">
        <button onClick={onDuplicate} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted hover:bg-hover hover:text-text">
          <Copy size={13} /> Duplicate
        </button>
        <button onClick={onDelete} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted hover:bg-danger-soft hover:text-danger">
          <Trash2 size={13} /> Delete
        </button>
      </div>
    </div>
  );
}

/** Everything you can change in the editor, always written the same way, so just opening a flow never looks "unsaved". */
const canon = (a: Automation) =>
  JSON.stringify([
    a.name,
    a.enabled,
    a.trigger,
    a.channels ?? [],
    [...new Set(a.keywords)],
    a.steps,
    a.edges.map((e) => [e.id, e.from, e.handle, e.to]),
    Object.entries(a.layout)
      .map(([id, p]) => [id, Math.round(p.x), Math.round(p.y)])
      .sort(([x], [y]) => String(x).localeCompare(String(y))),
  ]);

function Editor({
  initial,
  agents,
  onBack,
  onSaved,
  onDeleted,
}: {
  initial: Automation;
  agents: AgentWithStats[];
  onBack: () => void;
  onSaved: (a: Automation) => void;
  onDeleted: () => void;
}) {
  const [a, setA] = useState(initial);
  const [base, setBase] = useState(initial);
  const [version, setVersion] = useState(0);
  const [canvasStart, setCanvasStart] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = canon(a) !== canon(base);
  const onChange = useCallback((next: Automation) => setA((prev) => ({ ...next, name: prev.name, enabled: prev.enabled })), []);

  async function save() {
    if (!dirty || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const sent = a;
      const saved = await api<Automation>("/api/automations", { method: "POST", json: sent });
      // Keep anything changed while it was saving.
      setA((now) => (now === sent ? saved : now));
      setBase(saved);
      onSaved(saved);
    } catch (e) {
      setProblem(`Not saved: ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  }

  // Ctrl/Cmd+S saves, and closing the tab with unsaved changes asks first.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  // Full screen, like n8n: the canvas gets all the room.
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-bg">
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line bg-bg px-2 py-2 sm:gap-3 sm:px-4">
        <Button variant="ghost" size="sm" onClick={() => (!dirty || window.confirm("Leave without saving?")) && onBack()}>
          <ChevronLeft size={15} /> <span className="hidden sm:inline">Automations</span>
        </Button>
        <span className="hidden h-5 w-px bg-line sm:block" />
        <Input
          aria-label="Automation name"
          value={a.name}
          onChange={(e) => setA({ ...a, name: e.target.value })}
          className="h-8 w-0 min-w-32 flex-1 border-transparent font-semibold hover:border-line sm:max-w-xs"
        />
        {problem ? <span className="text-xs text-danger">{problem}</span> : dirty && <span className="hidden text-xs text-warn md:inline">Unsaved changes</span>}
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <label className="mr-1 flex items-center gap-2 text-[13px] text-muted">
            {a.enabled ? "Active" : "Off"}
            <Switch label="Automation on" checked={a.enabled} onChange={(enabled) => setA({ ...a, enabled })} />
          </label>
          <Button
            variant="danger"
            size="sm"
            className="hidden sm:inline-flex"
            onClick={async () => {
              if (!window.confirm(`Delete “${a.name}”?`)) return;
              try {
                await api(`/api/automations?id=${a.id}`, { method: "DELETE" });
                onDeleted();
              } catch (e) {
                setProblem(errorText(e));
              }
            }}
          >
            Delete
          </Button>
          {dirty && (
            <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => (setA(base), setCanvasStart(base), setVersion((v) => v + 1))}>
              Discard
            </Button>
          )}
          <Button size="sm" onClick={save} disabled={!dirty || saving}>
            {saving ? "Saving…" : dirty ? "Save" : "Saved"}
          </Button>
        </div>
      </header>
      <CanvasEditor key={version} initial={canvasStart} agents={agents} onChange={onChange} />
    </div>
  );
}
