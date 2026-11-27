"use client";

import { ChevronLeft, Copy, GitBranch, Plus, Sparkles, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { Builder } from "@/components/automations/builder";
import { NodeIcon } from "@/components/automations/node-icons";
import { ChannelLogo } from "@/components/logos";
import { Button, Empty, Input, PageHeader, Switch, cx } from "@/components/ui";
import { api, useAgents, type AgentWithStats } from "@/lib/client";
import { duplicateAutomation, newStep, outputsOf, TRIGGER_CHANNELS } from "@/lib/flows";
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
  const { data: agents } = useAgents();

  const load = () => api<Automation[]>("/api/automations").then(setItems);
  useEffect(() => {
    load();
  }, []);

  async function create() {
    const a = await api<Automation>("/api/automations", { method: "POST", json: { name: "New automation", steps: [newStep("message")] } });
    await load();
    setEditing(a.id);
  }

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
            <Button variant="secondary" onClick={create}>
              <Plus size={15} /> New
            </Button>
            <Button onClick={() => setBuilding(true)}>
              <Sparkles size={15} /> Build with AI
            </Button>
          </>
        }
      />

      {!items && <p className="text-faint">Loading…</p>}
      {items?.length === 0 && (
        <Empty title="No automations yet">
          Click <b>Build with AI</b> and describe what you want, or start from a blank canvas.
        </Empty>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {items?.map((a) => (
          <Card
            key={a.id}
            a={a}
            agents={agents ?? []}
            onOpen={() => setEditing(a.id)}
            onToggle={async (enabled) => {
              const saved = await api<Automation>("/api/automations", { method: "POST", json: { id: a.id, enabled } });
              setItems((xs) => xs!.map((x) => (x.id === a.id ? saved : x)));
            }}
            onDuplicate={async () => {
              const copy = await api<Automation>("/api/automations", { method: "POST", json: duplicateAutomation(a) });
              setItems((xs) => [copy, ...xs!]);
            }}
            onDelete={async () => {
              if (!window.confirm(`Delete “${a.name}”? This can't be undone.`)) return;
              await api(`/api/automations?id=${a.id}`, { method: "DELETE" });
              setItems((xs) => xs!.filter((x) => x.id !== a.id));
            }}
          />
        ))}
      </div>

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
  onOpen,
  onToggle,
  onDuplicate,
  onDelete,
}: {
  a: Automation;
  agents: AgentWithStats[];
  onOpen: () => void;
  onToggle: (v: boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const paths = a.steps.filter((s) => outputsOf(s).length > 1).length;
  const types = [...new Set(a.steps.map((s) => s.type))];
  return (
    <div className={cx("group flex flex-col rounded-xl border border-line bg-bg p-4 transition hover:border-line-strong hover:shadow-soft", !a.enabled && "opacity-60")}>
      <div className="flex items-start gap-3">
        <NodeIcon type="trigger" size={32} />
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <p className="truncate font-medium group-hover:underline">{a.name}</p>
          <p className="text-[13px] text-muted">
            When someone {TRIGGER_LABEL[a.trigger]}
            {a.keywords.length ? ` with “${a.keywords.join("”, “")}”` : ""}
          </p>
        </button>
        <Switch label={a.enabled ? "Turn off" : "Turn on"} checked={a.enabled} onChange={onToggle} />
      </div>
      <div className="mt-2 flex gap-1 text-xs">
        <button onClick={onDuplicate} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-muted hover:bg-hover hover:text-text">
          <Copy size={13} /> Duplicate
        </button>
        <button onClick={onDelete} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-muted hover:bg-danger-soft hover:text-danger">
          <Trash2 size={13} /> Delete
        </button>
      </div>
      <button onClick={onOpen} className="mt-4 flex items-center gap-1.5 text-left">
        <span className="flex -space-x-1.5">
          {types.map((t) => (
            <span key={t} className="rounded-lg ring-2 ring-bg">
              <NodeIcon type={t} size={24} />
            </span>
          ))}
        </span>
        <span className="ml-2 text-xs text-muted">
          {a.steps.length} nodes{paths > 0 && ` · ${paths} branch${paths > 1 ? "es" : ""}`}
        </span>
        {paths > 0 && <GitBranch size={13} className="text-faint" />}
        <span className="ml-auto flex items-center gap-1.5">
          {(a.channels?.length ? a.channels : TRIGGER_CHANNELS[a.trigger]).map((c) => (
            <ChannelLogo key={c} channel={c} size={14} />
          ))}
          <span className="ml-1 text-xs text-faint">{a.fired}×</span>
        </span>
      </button>
    </div>
  );
}

/** Compares automations ignoring key order in the layout, so opening a flow never looks "unsaved". */
const canon = (a: Automation) => JSON.stringify({ ...a, layout: Object.fromEntries(Object.entries(a.layout).sort(([x], [y]) => x.localeCompare(y))) });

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
  const dirty = canon(a) !== canon(base);
  const onChange = useCallback((next: Automation) => setA((prev) => ({ ...next, name: prev.name, enabled: prev.enabled })), []);

  async function save() {
    setSaving(true);
    const saved = await api<Automation>("/api/automations", { method: "POST", json: a });
    setA(saved);
    setBase(saved);
    setSaving(false);
    onSaved(saved);
  }

  // Full screen, like n8n: the canvas gets all the room.
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-bg">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line bg-bg px-4 py-2.5">
        <Button variant="ghost" size="sm" onClick={() => (!dirty || window.confirm("Leave without saving?")) && onBack()}>
          <ChevronLeft size={15} /> Automations
        </Button>
        <span className="h-5 w-px bg-line" />
        <Input
          aria-label="Automation name"
          value={a.name}
          onChange={(e) => setA({ ...a, name: e.target.value })}
          className="h-8 max-w-xs border-transparent font-semibold hover:border-line"
        />
        {dirty && <span className="text-xs text-warn">Unsaved changes</span>}
        <div className="ml-auto flex items-center gap-2">
          <label className="mr-1 flex items-center gap-2 text-[13px] text-muted">
            {a.enabled ? "Active" : "Off"}
            <Switch label="Automation on" checked={a.enabled} onChange={(enabled) => setA({ ...a, enabled })} />
          </label>
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              if (!window.confirm(`Delete “${a.name}”?`)) return;
              await api(`/api/automations?id=${a.id}`, { method: "DELETE" });
              onDeleted();
            }}
          >
            Delete
          </Button>
          {dirty && (
            <Button variant="ghost" size="sm" onClick={() => (setA(base), setCanvasStart(base), setVersion((v) => v + 1))}>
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
