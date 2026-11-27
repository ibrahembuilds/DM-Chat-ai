"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button, Card, ChannelIcon, Field, Input, PageHeader, Select } from "@/components/ui";
import { api, errorText, useAgents, type AgentWithStats } from "@/lib/client";
import type { Channel, Conversation, Settings, Trigger } from "@/lib/types";
import { CHANNELS, CHANNEL_LABEL, TRIGGER_LABEL } from "@/lib/types";

export default function ChannelsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const { data: agents } = useAgents();
  const [google, setGoogle] = useState<{ connected: boolean; canReadMail: boolean } | null>(null);
  useEffect(() => {
    api<Settings>("/api/settings").then(setS);
    api<{ connected: boolean; canReadMail: boolean }>("/api/google").then(setGoogle);
  }, []);

  async function setAgent(channel: Channel, agentId: string) {
    setS(await api<Settings>("/api/settings", { method: "PUT", json: { channelAgents: { [channel]: agentId || null } } }));
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <PageHeader title="Channels" description="Where customers reach you, and which agent answers first on each." />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CHANNELS.map((c) => (
          <div key={c} className="rounded-xl border border-line p-4">
            <div className="flex items-center gap-2">
              <ChannelIcon channel={c} size={16} />
              <span className="font-medium">{CHANNEL_LABEL[c]}</span>
              {(() => {
                const live = c === "website" || (c === "email" && google?.connected && google.canReadMail);
                return <span className={live ? "ml-auto text-xs text-success" : "ml-auto text-xs text-faint"}>{live ? "Live" : "Not connected"}</span>;
              })()}
            </div>
            <Select
              aria-label={`Agent for ${CHANNEL_LABEL[c]}`}
              className="mt-3"
              value={s?.channelAgents[c] ?? ""}
              onChange={(e) => setAgent(c, e.target.value)}
              disabled={!s}
            >
              <option value="">No agent: send to me</option>
              {agents?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} answers
                </option>
              ))}
            </Select>
            {c === "email" ? (
              !(google?.connected && google.canReadMail) && (
                <p className="mt-2 text-xs text-muted">
                  Customer emails to your Gmail show up in the Inbox.{" "}
                  <Link href="/settings#google" className="underline">
                    {google?.connected ? "Reconnect Google" : "Connect Google"}
                  </Link>{" "}
                  to turn it on.
                </p>
              )
            ) : (
              c !== "website" && <p className="mt-2 text-xs text-muted">Needs a Meta app. See README → Channels.</p>
            )}
          </div>
        ))}
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        {s && <Widget initial={s} />}
        <TestConsole agents={agents ?? []} settings={s} />
      </div>
    </div>
  );
}

function Widget({ initial }: { initial: Settings }) {
  const [color, setColor] = useState(initial.widgetColor);
  const [greeting, setGreeting] = useState(initial.widgetGreeting);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState(0);
  const origin = useSyncExternalStore(
    () => () => {},
    () => location.origin,
    () => "",
  );
  const code = `<script src="${origin}/widget.js" async></script>`;
  const [saved, setSaved] = useState({ color: initial.widgetColor, greeting: initial.widgetGreeting });
  const dirty = color !== saved.color || greeting !== saved.greeting;

  return (
    <Card title="Website chat" description="Paste one line before </body> on your site.">
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-lg border border-line bg-panel p-1.5 pl-3">
          <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted">{code}</code>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              navigator.clipboard.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <div className="grid grid-cols-[auto_1fr] gap-4">
          <Field label="Color" htmlFor="wcolor">
            <input id="wcolor" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-14 cursor-pointer rounded-lg border border-line bg-bg p-1" />
          </Field>
          <Field label="Greeting" htmlFor="wgreet">
            <Input id="wgreet" value={greeting} onChange={(e) => setGreeting(e.target.value)} />
          </Field>
        </div>
        {dirty && (
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={async () => {
                await api("/api/settings", { method: "PUT", json: { widgetColor: color, widgetGreeting: greeting } });
                setSaved({ color, greeting });
                setPreview((k) => k + 1);
              }}
            >
              Save widget
            </Button>
          </div>
        )}
        <iframe key={preview} title="Widget preview" src="/w?v=preview0000" className="h-[400px] w-full rounded-xl border border-line bg-white" />
      </div>
    </Card>
  );
}

const TRIGGERS_FOR: Record<Channel, Trigger[]> = {
  instagram: ["comment", "dm", "story_reply", "mention"],
  messenger: ["comment", "dm"],
  whatsapp: ["dm"],
  website: ["dm"],
  email: ["dm"],
};

function TestConsole({ agents, settings }: { agents: AgentWithStats[]; settings: Settings | null }) {
  const [channel, setChannel] = useState<Channel>("instagram");
  const [trigger, setTrigger] = useState<Trigger>("dm");
  const [customer, setCustomer] = useState("test.customer");
  const [text, setText] = useState("Hey! I'm interested in coaching");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Conversation | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const firstAgent = agents.find((a) => a.id === settings?.channelAgents[channel]);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      setResult(await api<Conversation>("/api/simulate", { method: "POST", json: { channel, trigger, customer, text } }));
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const lastTurn = result ? result.messages.slice(result.messages.findLastIndex((m) => m.author === "customer")) : [];
  const nameOf = (id?: string) => agents.find((a) => a.id === id)?.name ?? "Agent";

  return (
    <Card title="Test console" description="Pretend to be a customer and see exactly what happens.">
      <form id="test" onSubmit={run} className="scroll-mt-8 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Channel" htmlFor="tch" hint={firstAgent ? `${firstAgent.name} answers here` : "No agent: goes to you"}>
            <Select
              id="tch"
              value={channel}
              onChange={(e) => {
                const c = e.target.value as Channel;
                setChannel(c);
                if (!TRIGGERS_FOR[c].includes(trigger)) setTrigger("dm");
              }}
            >
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABEL[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="The customer…" htmlFor="ttr">
            <Select id="ttr" value={trigger} onChange={(e) => setTrigger(e.target.value as Trigger)}>
              {TRIGGERS_FOR[channel].map((t) => (
                <option key={t} value={t}>
                  {TRIGGER_LABEL[t]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Customer name" htmlFor="tname" hint="Use the same name to continue a conversation.">
          <Input id="tname" value={customer} onChange={(e) => setCustomer(e.target.value)} />
        </Field>
        <Field label="Message" htmlFor="tmsg">
          <Input id="tmsg" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : "Send test"}
        </Button>
      </form>

      {problem && <p className="mt-3 text-[13px] text-danger">{problem}</p>}
      {result && (
        <div className="rise mt-5 space-y-2 rounded-lg bg-panel p-4 text-[13px]">
          {lastTurn.map((m) => (
            <p key={m.id}>
              <span className="font-medium">
                {m.author === "customer" ? customer : m.author === "agent" ? nameOf(m.agentId) : m.author === "automation" ? "Automation" : m.author === "you" ? "You" : "Note"}
              </span>{" "}
              <span className="whitespace-pre-wrap text-muted">{m.text}</span>
            </p>
          ))}
          <Link href="/" className="inline-block pt-1 font-medium hover:underline">
            Open in inbox →
          </Link>
        </div>
      )}
    </Card>
  );
}
