"use client";

import { ArrowRight, CircleCheck, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ProviderLogo } from "@/components/logos";
import { AgentAvatar, Button, Card, Field, Input, cx } from "@/components/ui";
import type { ModelInfo } from "@/lib/ai/connect";
import { api, ApiError, errorText, plural, useAgents, usePoll } from "@/lib/client";
import type { ProviderKind, PublicProvider } from "@/lib/types";
import { ConnectChatGpt, ManageUsage, PlanInUse } from "./chatgpt-plan";
import { ModelField, rememberModels, useModels } from "./model-field";

// Settings → AI. Two steps: sign in with ChatGPT or paste a key (checked with the provider right away), then pick a model and the agents
// that use it (tested with a real message). Nothing says "connected" before the provider has answered.

export type Preset = { label: string; keyUrl: string; envVar: string; models: string[]; needsBaseURL?: boolean };
export type ProvidersRes = { providers: PublicProvider[]; presets: Record<ProviderKind, Preset> };

const KINDS: ProviderKind[] = ["chatgpt", "openai", "anthropic", "openrouter", "deepseek", "compatible", "webhook"];
const SHORT: Partial<Record<ProviderKind, string>> = { compatible: "Other AI", webhook: "My own agent" };

export function AiSettings() {
  const { data, refresh } = usePoll<ProvidersRes>("/api/providers", 60000);
  const { data: agents, refresh: refreshAgents } = useAgents();
  const [adding, setAdding] = useState(false);
  const [using, setUsing] = useState<string | null>(null);
  /** The ChatGPT plan that was just connected. */
  const [newPlan, setNewPlan] = useState<string | null>(null);
  if (!data || !agents) return <Card title="Your AI">Loading…</Card>;
  const demo = agents.filter((a) => a.enabled && !a.live);
  const open = adding || data.providers.length === 0;

  return (
    <Card
      title="Your AI"
      description="Connect the AI that writes your agents' replies. Keys stay on this server and are never shown again."
      actions={
        !open && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            Add another
          </Button>
        )
      }
    >
      <div className="space-y-3">
        {data.providers.length > 0 && demo.length > 0 && (
          <p className="rounded-lg bg-panel px-3 py-2 text-[13px] text-warn">
            {demo.map((a) => a.name).join(", ")} {demo.length === 1 ? "still gives" : "still give"} demo replies. Click “Use with agents” to connect {demo.length === 1 ? "it" : "them"}.
          </p>
        )}
        {data.providers.map((p) => (
          <ProviderRow
            key={p.id}
            p={p}
            preset={data.presets[p.kind]}
            usedBy={agents.filter((a) => a.providerId === p.id).map((a) => a.name)}
            using={using === p.id}
            setUsing={(on) => setUsing(on ? p.id : null)}
            onChange={() => (refresh(), refreshAgents())}
            isNew={newPlan === p.id}
            onSeen={() => setNewPlan(null)}
          />
        ))}
        {open && (
          <AddProvider
            presets={data.presets}
            onCancel={data.providers.length ? () => setAdding(false) : undefined}
            onAdded={(id, kind) => {
              setAdding(false);
              if (kind === "chatgpt") setNewPlan(id);
              setUsing(id);
              refresh();
            }}
          />
        )}
      </div>
    </Card>
  );
}

function ProviderRow({ p, preset, usedBy, using, setUsing, onChange, isNew, onSeen }: { p: PublicProvider; preset: Preset; usedBy: string[]; using: boolean; setUsing: (on: boolean) => void; onChange: () => void; isNew: boolean; onSeen: () => void }) {
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-panel">
          <ProviderLogo kind={p.kind} />
        </span>
        <div className="min-w-40 flex-1">
          <p className="font-medium">{p.name}</p>
          <p className="text-xs break-all text-muted">
            {[p.kind !== "webhook" && p.name !== preset.label && preset.label, p.baseURL, p.plan ? p.plan.email : p.keyHint ? `Key ${p.keyHint}` : !p.hasKey && "No key"].filter(Boolean).join(" · ")}
          </p>
          {p.plan && (
            <p className="text-xs text-muted">
              {p.plan.state === "ready" ? "Using ChatGPT plan" : <span className="text-warn">{p.plan.state === "limit" ? "Usage limit reached" : "Signed out. Agents can't answer until you sign in again"}</span>} · <ManageUsage />
            </p>
          )}
          <p className="text-xs text-muted">{usedBy.length ? `Used by ${usedBy.join(", ")}` : <span className="text-warn">No agent uses it yet</span>}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant={usedBy.length ? "ghost" : "primary"} onClick={() => (setUsing(!using), setEditing(false))} aria-expanded={using}>
            Use with agents
          </Button>
          <Button size="sm" variant="ghost" onClick={() => (setEditing(!editing), setUsing(false))} aria-expanded={editing}>
            {p.plan ? "Sign in again" : preset.needsBaseURL ? "Edit" : "Change key"}
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={async () => {
              if (!window.confirm(`Remove ${p.name}?${usedBy.length ? ` ${usedBy.join(", ")} will go back to demo replies.` : ""}`)) return;
              try {
                const { signedOut } = await api<{ signedOut: boolean }>(`/api/providers?id=${p.id}`, { method: "DELETE" });
                if (!signedOut) window.alert("Removed here, but ChatGPT couldn't confirm it. To be sure, also disconnect DM AI CHAT in ChatGPT → Settings.");
                onChange();
              } catch (e) {
                setProblem(errorText(e));
              }
            }}
          >
            Remove
          </Button>
        </div>
      </div>
      {problem && <p className="mt-2 text-[13px] text-danger">{problem}</p>}
      {isNew && <PlanInUse onClose={onSeen} />}
      {editing && p.plan && (
        <ConnectChatGpt
          className="mt-4 border-t border-line pt-4"
          account={p.id}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            onChange();
          }}
        />
      )}
      {editing && !p.plan && (
        <KeyForm
          className="mt-4 border-t border-line pt-4"
          kind={p.kind}
          preset={preset}
          existing={p}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChange();
          }}
        />
      )}
      {using && <UseWithAgents provider={p} preset={preset} onDone={onChange} onClose={() => setUsing(false)} />}
    </div>
  );
}

function AddProvider({ presets, onCancel, onAdded }: { presets: Record<ProviderKind, Preset>; onCancel?: () => void; onAdded: (id: string, kind: ProviderKind) => void }) {
  const [kind, setKind] = useState<ProviderKind>("chatgpt");
  return (
    <div className="space-y-4 rounded-lg border border-line-strong p-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Which AI">
        {KINDS.map((k) => (
          <button
            type="button"
            key={k}
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cx("flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-[13px] font-medium", k === "chatgpt" && "col-span-full", kind === k ? "border-text bg-hover" : "border-line text-muted hover:text-text")}
          >
            <ProviderLogo kind={k} size={18} />
            {k === "chatgpt" ? (
              <span className="flex flex-col sm:flex-row sm:gap-2.5">
                {presets[k].label} <span className="font-normal text-muted">Use your subscription, no API key</span>
              </span>
            ) : (
              (SHORT[k] ?? presets[k].label)
            )}
          </button>
        ))}
      </div>
      {kind === "chatgpt" ? (
        <ConnectChatGpt onCancel={onCancel} onDone={(id) => onAdded(id, kind)} />
      ) : (
        <KeyForm key={kind} kind={kind} preset={presets[kind]} onCancel={onCancel} onSaved={(id) => onAdded(id, kind)} />
      )}
    </div>
  );
}

const URL_HINT: Partial<Record<ProviderKind, string>> = {
  compatible: "Ollama: http://localhost:11434/v1 · Groq: https://api.groq.com/openai/v1 · LM Studio: http://localhost:1234/v1",
  webhook: "We send every customer message there and post back what it answers. Works with an n8n or Make webhook, or your own code. The format is in the README.",
};

function KeyForm({ kind, preset, existing, className, onCancel, onSaved }: { kind: ProviderKind; preset: Preset; existing?: PublicProvider; className?: string; onCancel?: () => void; onSaved: (id: string) => void }) {
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState(existing?.baseURL ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; canForce: boolean } | null>(null);
  const own = kind === "webhook";

  async function save(force = false) {
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<PublicProvider & { models: ModelInfo[] }>("/api/providers", {
        method: "POST",
        json: { id: existing?.id, kind, apiKey, ...(preset.needsBaseURL ? { baseURL } : {}), force },
      });
      rememberModels(r.id, r.models);
      onSaved(r.id);
    } catch (e) {
      setProblem({ text: errorText(e), canForce: e instanceof ApiError && Boolean(e.data?.canForce) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={cx("space-y-4", className)}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {preset.needsBaseURL && (
        <Field label={own ? "Your agent's web address" : "Base URL"} htmlFor="purl" hint={URL_HINT[kind]}>
          <Input id="purl" type="url" value={baseURL} onChange={(e) => setBaseURL(e.target.value)} placeholder={own ? "https://…/webhook/my-agent" : "https://…/v1"} />
        </Field>
      )}
      <Field
        label={own ? "Secret token (optional)" : preset.needsBaseURL ? "API key (optional)" : "API key"}
        htmlFor="pkey"
        hint={
          own ? (
            "Sent as “Authorization: Bearer …”, so your agent can check that the call comes from here."
          ) : preset.keyUrl ? (
            <>
              Get one at{" "}
              <a href={preset.keyUrl} target="_blank" rel="noreferrer" className="underline">
                {new URL(preset.keyUrl).host}
              </a>
              . We check it with {preset.label} before saving.
              {kind === "anthropic" && " A Claude Pro or Max plan can't be used here: Anthropic only allows that in its own apps. But Claude can run this app for you: see “Claude & ChatGPT” further down."}
            </>
          ) : (
            "Leave empty if your server doesn't need one."
          )
        }
      >
        <Input id="pkey" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={existing?.keyHint ? `Saved: ${existing.keyHint}` : "Paste it here"} />
      </Field>
      {problem && (
        <p role="alert" className="text-[13px] text-danger">
          {problem.text}{" "}
          {problem.canForce && (
            <button type="button" className="font-medium underline" onClick={() => save(true)}>
              Save it anyway
            </button>
          )}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy || (preset.needsBaseURL ? !baseURL.trim() : !apiKey.trim())}>
          {busy && <LoaderCircle size={14} className="animate-spin" />}
          {busy ? "Checking…" : existing ? "Save" : own ? "Continue" : `Connect ${SHORT[kind] ?? preset.label}`}
        </Button>
      </div>
    </form>
  );
}

/** Pick a model and the agents that use it. Sends a real test message first. */
function UseWithAgents({ provider, preset, onDone, onClose }: { provider: PublicProvider; preset: Preset; onDone: () => void; onClose: () => void }) {
  const { data: agents } = useAgents();
  const own = provider.kind === "webhook";
  const { models, loading } = useModels(own ? null : provider.id, preset.models);
  const current = agents?.find((a) => a.providerId === provider.id)?.model;
  const [typed, setTyped] = useState<string | null>(null);
  const model = typed ?? current ?? (loading ? "" : (models[0]?.id ?? ""));
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ ms: number; agents: string[] } | null>(null);
  const ids = (agents ?? []).map((a) => a.id).filter((id) => !off.includes(id));

  async function use() {
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      setDone(await api("/api/providers/use", { method: "POST", json: { providerId: provider.id, model, agentIds: ids } }));
      onDone();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4 text-[13px]">
        <CircleCheck size={18} className="shrink-0 text-ok" />
        <p className="min-w-48 flex-1">
          <span className="font-medium">It works.</span> It answered in {Math.max(0.1, done.ms / 1000).toFixed(1)}s. {done.agents.join(", ")} now {done.agents.length === 1 ? "uses" : "use"} it.
        </p>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Link href="/channels#test" className="inline-flex items-center gap-1 font-medium hover:underline">
          Send a test message <ArrowRight size={14} />
        </Link>
      </div>
    );
  }
  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      {!own && (
        <Field label="Model" htmlFor={`model-${provider.id}`} hint={loading ? "Asking which models you can use…" : provider.plan ? <>Using ChatGPT plan · <ManageUsage />. You can change the model per agent later.</> : "Small, fast models are great for DMs and cost the least. You can change this per agent later."}>
          <ModelField id={`model-${provider.id}`} value={model} onChange={setTyped} models={models} loading={loading} />
        </Field>
      )}
      <Field label="Which agents use it?">
        <div className="flex flex-wrap gap-2">
          {agents?.map((a) => {
            const on = !off.includes(a.id);
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={on}
                onClick={() => setOff(on ? [...off, a.id] : off.filter((x) => x !== a.id))}
                className={cx("flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-[13px] font-medium", on ? "border-text bg-hover" : "border-line text-faint")}
              >
                <AgentAvatar name={a.name} color={a.color} size={22} /> {a.name}
              </button>
            );
          })}
        </div>
      </Field>
      {problem && (
        <p role="alert" className="text-[13px] text-danger">
          {problem}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={use} disabled={busy || !ids.length || (!own && !model.trim())}>
          {busy && <LoaderCircle size={14} className="animate-spin" />}
          {busy ? "Sending a test message…" : `Test and use with ${plural(ids.length, "agent")}`}
        </Button>
      </div>
    </div>
  );
}
