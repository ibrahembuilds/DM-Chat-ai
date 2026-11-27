"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BookingSettingsCard } from "@/components/booking/booking-settings";
import { GoogleSettings } from "@/components/booking/google-settings";
import { EmailSettings } from "@/components/email/email-settings";
import { SecuritySettings } from "@/components/security-settings";
import { ProviderLogo } from "@/components/logos";
import { Button, Card, Field, Input, PageHeader, Switch, Textarea, cx } from "@/components/ui";
import { api, errorText, usePoll } from "@/lib/client";
import type { ProviderKind, PublicProvider, Settings } from "@/lib/types";

type Preset = { label: string; keyUrl: string; envVar: string; models: string[]; needsBaseURL?: boolean };
type ProvidersRes = { providers: PublicProvider[]; presets: Record<ProviderKind, Preset> };

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <PageHeader title="Settings" description="Your business details, the AI models your agents use, and booking." />
      <div className="space-y-6">
        <SecuritySettings />
        <Providers />
        <GoogleSettings />
        <EmailSettings />
        <BookingSettingsCard />
        <Business />
        <GuideCard />
      </div>
    </div>
  );
}

/** Brings back the Get started guide after it was hidden. */
function GuideCard() {
  const router = useRouter();
  return (
    <Card
      title="Get started guide"
      description="The step-by-step setup list, and the button to remove the sample chats."
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            await api("/api/setup", { method: "POST", json: { action: "show" } });
            router.push("/start");
          }}
        >
          Open guide
        </Button>
      }
    />
  );
}

function Business() {
  const [s, setS] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    api<Settings>("/api/settings").then(setS);
  }, []);
  if (!s) return <Card>Loading…</Card>;

  const set = (patch: Partial<Settings>) => {
    setS({ ...s, ...patch });
    setSaved(false);
  };
  async function save(next = s!) {
    // Only this card's fields, so it never overwrites changes made in the other cards.
    const { autopilot, businessName, businessInfo } = next;
    setS(await api<Settings>("/api/settings", { method: "PUT", json: { autopilot, businessName, businessInfo } }));
    setSaved(true);
  }

  return (
    <>
      <Card
        title="Autopilot"
        description="When off, agents stop replying on their own. They still write drafts for you."
        actions={
          <Switch
            label="Autopilot"
            checked={s.autopilot}
            onChange={(autopilot) => {
              const next = { ...s, autopilot };
              setS(next);
              save(next);
            }}
          />
        }
      />
      <div id="business" className="scroll-mt-6" />
      <Card title="Business info" description="Every agent can use these facts. Write one fact per line.">
        <div className="space-y-4">
          <Field label="Business name" htmlFor="biz">
            <Input id="biz" value={s.businessName} onChange={(e) => set({ businessName: e.target.value })} />
          </Field>
          <Field label="Facts" htmlFor="info" hint="Prices, products, hours, shipping, refunds, links. Agents never invent anything that isn't here.">
            <Textarea id="info" rows={10} value={s.businessInfo} onChange={(e) => set({ businessInfo: e.target.value })} />
          </Field>
          <div className="flex justify-end">
            <Button onClick={() => save()} disabled={saved}>
              {saved ? "Saved" : "Save"}
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}

function Providers() {
  const { data, refresh } = usePoll<ProvidersRes>("/api/providers", 60000);
  const [adding, setAdding] = useState(false);
  if (!data) return <Card title="AI providers">Loading…</Card>;

  return (
    <Card
      title="AI providers"
      description="Bring your own API keys. Keys are stored only on this server and never shown again."
      actions={
        !adding && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            Add provider
          </Button>
        )
      }
    >
      <div className="space-y-3">
        {data.providers.length === 0 && !adding && (
          <p className="text-[13px] text-muted">No providers yet. Your agents are in demo mode until you add one.</p>
        )}
        {data.providers.map((p) => (
          <ProviderRow key={p.id} p={p} preset={data.presets[p.kind]} onChange={refresh} />
        ))}
        {adding && <AddProvider presets={data.presets} onDone={() => (setAdding(false), refresh())} />}
      </div>
    </Card>
  );
}

function ProviderRow({ p, preset, onChange }: { p: PublicProvider; preset: Preset; onChange: () => void }) {
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState("");
  return (
    <div className="rounded-lg border border-line p-4">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-panel">
          <ProviderLogo kind={p.kind} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{p.name}</p>
          <p className="text-xs text-muted">
            {preset.label}
            {p.baseURL && ` · ${p.baseURL}`} · {p.hasKey ? `Key ${p.keyHint}` : <span className="text-danger">No key</span>}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setEditing(!editing)}>
          {editing ? "Cancel" : "Change key"}
        </Button>
        <Button
          size="sm"
          variant="danger"
          onClick={async () => {
            if (!window.confirm(`Remove ${p.name}? Agents using it switch to demo mode.`)) return;
            await api(`/api/providers?id=${p.id}`, { method: "DELETE" });
            onChange();
          }}
        >
          Remove
        </Button>
      </div>
      {editing && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            await api("/api/providers", { method: "POST", json: { id: p.id, kind: p.kind, apiKey: key } });
            setEditing(false);
            setKey("");
            onChange();
          }}
        >
          <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste a new key" aria-label="New API key" />
          <Button type="submit" disabled={!key}>
            Save
          </Button>
        </form>
      )}
    </div>
  );
}

const KINDS: ProviderKind[] = ["openai", "anthropic", "openrouter", "deepseek", "compatible"];

function AddProvider({ presets, onDone }: { presets: Record<ProviderKind, Preset>; onDone: () => void }) {
  const [kind, setKind] = useState<ProviderKind>("openai");
  const [name, setName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const preset = presets[kind];

  return (
    <form
      className="space-y-4 rounded-lg border border-line-strong p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api("/api/providers", { method: "POST", json: { kind, name, apiKey, baseURL: preset.needsBaseURL ? baseURL : undefined } });
          onDone();
        } catch (err) {
          setProblem(errorText(err));
        }
      }}
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {KINDS.map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={cx("flex flex-col items-center gap-1.5 rounded-lg border px-3 py-3 text-[13px] font-medium", kind === k ? "border-text bg-hover" : "border-line text-muted hover:text-text")}
          >
            <ProviderLogo kind={k} size={20} />
            {k === "compatible" ? "Other" : presets[k].label}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="pname" hint="Only you see this.">
          <Input id="pname" value={name} onChange={(e) => setName(e.target.value)} placeholder={preset.label} />
        </Field>
        <Field
          label="API key"
          htmlFor="pkey"
          hint={
            preset.keyUrl ? (
              <>
                Get one at{" "}
                <a href={preset.keyUrl} target="_blank" rel="noreferrer" className="underline">
                  {new URL(preset.keyUrl).host}
                </a>
                {preset.envVar && <> · or set {preset.envVar}</>}
              </>
            ) : (
              "Leave empty if your server doesn't need one."
            )
          }
        >
          <Input id="pkey" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-…" />
        </Field>
      </div>
      {preset.needsBaseURL && (
        <Field label="Base URL" htmlFor="purl" hint="Ollama: http://localhost:11434/v1 · Groq: https://api.groq.com/openai/v1 · LM Studio: http://localhost:1234/v1">
          <Input id="purl" value={baseURL} onChange={(e) => setBaseURL(e.target.value)} placeholder="https://…/v1" />
        </Field>
      )}
      {problem && <p className="text-[13px] text-danger">{problem}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit">Add {preset.label.split(" ")[0]}</Button>
      </div>
      <p className="text-xs text-muted">
        Next: open an agent → Model, pick this provider and a model, then click Test connection.
      </p>
    </form>
  );
}

