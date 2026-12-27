"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { MetaDrawer, metaStatus, TONE } from "@/components/channels/meta-drawer";
import { ChannelBadge } from "@/components/logos";
import { Button, Card, CopyLine, Field, Input, PageHeader, Select, cx } from "@/components/ui";
import type { PublicChannels } from "@/lib/channels/connect";
import { api, errorText, useAgents, useHashScroll, usePoll, type AgentWithStats } from "@/lib/client";
import { TRIGGER_CHANNELS } from "@/lib/flows";
import type { Channel, Conversation, MetaChannel, Settings, Trigger } from "@/lib/types";
import { CHANNELS, CHANNEL_LABEL, META_CHANNELS, TRIGGER_LABEL } from "@/lib/types";

export default function ChannelsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const { data: agents } = useAgents();
  const { data: meta, setData: setMeta, error: metaError } = usePoll<PublicChannels>("/api/channels", 5000);
  const [google, setGoogle] = useState<{ connected: boolean; canReadMail: boolean } | null>(null);
  const [open, setOpen] = useState<MetaChannel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useHashScroll();
  useEffect(() => {
    api<Settings>("/api/settings").then(setS, (e) => setProblem(errorText(e)));
    api<{ connected: boolean; canReadMail: boolean }>("/api/google").then(setGoogle, () => setGoogle({ connected: false, canReadMail: false }));
  }, []);

  async function setAgent(channel: Channel, agentId: string) {
    setProblem(null);
    try {
      setS(await api<Settings>("/api/settings", { method: "PUT", json: { channelAgents: { [channel]: agentId || null } } }));
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  const emailLive = Boolean(google?.connected && google.canReadMail);
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader title="Channels" description="Where customers reach you, and which agent answers first on each." />
      {(problem ?? metaError) && <p className="mb-4 text-[13px] text-danger">{problem ?? metaError}</p>}

      <ul className="divide-y divide-line rounded-xl border border-line">
        {CHANNELS.map((c) => {
          const m = isMeta(c) ? c : null;
          const status = m
            ? meta
              ? metaStatus(meta[m], meta)
              : { tone: "off" as const, text: "Loading…" }
            : c === "website"
              ? { tone: "ok" as const, text: "Ready. Paste the code below on your site" }
              : emailLive
                ? { tone: "ok" as const, text: "Live" }
                : { tone: "off" as const, text: google?.connected ? "Google needs one more permission" : "Not connected" };
          const name = m && meta?.[m]?.name;
          const first = agents?.find((a) => a.id === s?.channelAgents[c]);
          return (
            <li key={c} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <ChannelBadge channel={c} size={36} />
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate font-medium">
                  {CHANNEL_LABEL[c]}
                  {name && <span className="font-normal text-muted"> · {name}</span>}
                </p>
                <p className={cx("text-[13px]", TONE[status.tone])}>{status.text}</p>
                {name && first && !first.live && (
                  <p className="text-[13px] text-warn">
                    {first.name} has no AI yet, so chats go to you.{" "}
                    <Link href="/settings#ai" className="underline underline-offset-2">
                      Connect one
                    </Link>
                  </p>
                )}
              </div>
              <Select aria-label={`Who answers on ${CHANNEL_LABEL[c]}`} className="order-last w-full sm:order-none sm:w-52" value={s?.channelAgents[c] ?? ""} onChange={(e) => setAgent(c, e.target.value)} disabled={!s}>
                <option value="">No agent: send to me</option>
                {agents?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} answers{a.enabled ? "" : " (turned off)"}
                  </option>
                ))}
              </Select>
              <div className="flex w-24 justify-end">
                {m ? (
                  <Button size="sm" variant={meta?.[m] ? "secondary" : "primary"} disabled={!meta} onClick={() => setOpen(m)} aria-label={`${meta?.[m] ? "Manage" : "Connect"} ${CHANNEL_LABEL[c]}`}>
                    {meta?.[m] ? "Manage" : "Connect"}
                  </Button>
                ) : c === "website" ? (
                  <a href="#website" className="inline-flex h-7 items-center rounded-lg border border-line-strong px-2.5 text-xs font-medium hover:bg-hover">
                    Get code
                  </a>
                ) : (
                  <Link
                    href="/settings#google"
                    className={cx("inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-medium", emailLive ? "border border-line-strong hover:bg-hover" : "bg-primary text-primary-text hover:opacity-90")}
                    aria-label={`${emailLive ? "Manage" : "Connect"} Email`}
                  >
                    {emailLive ? "Manage" : "Connect"}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        {s && <Widget initial={s} />}
        <TestConsole agents={agents ?? []} settings={s} />
      </div>

      {open && meta && <MetaDrawer key={open} channel={open} data={meta} onData={setMeta} onClose={() => setOpen(null)} />}
    </div>
  );
}

const isMeta = (c: Channel): c is MetaChannel => META_CHANNELS.includes(c as MetaChannel);

function Widget({ initial }: { initial: Settings }) {
  const [color, setColor] = useState(initial.widgetColor);
  const [greeting, setGreeting] = useState(initial.widgetGreeting);
  const [problem, setProblem] = useState<string | null>(null);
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
    <Card id="website" title="Website chat" description="Paste one line before </body> on your site.">
      <div className="space-y-4">
        <CopyLine value={code} label="website code" />
        <div className="grid grid-cols-[auto_1fr] gap-4">
          <Field label="Color" htmlFor="wcolor">
            <input id="wcolor" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-14 cursor-pointer rounded-lg border border-line bg-bg p-1" />
          </Field>
          <Field label="Greeting" htmlFor="wgreet">
            <Input id="wgreet" value={greeting} onChange={(e) => setGreeting(e.target.value)} />
          </Field>
        </div>
        {problem && <p className="text-[13px] text-danger">{problem}</p>}
        {dirty && (
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={async () => {
                setProblem(null);
                try {
                  await api("/api/settings", { method: "PUT", json: { widgetColor: color, widgetGreeting: greeting } });
                  setSaved({ color, greeting });
                  setPreview((k) => k + 1);
                } catch (e) {
                  setProblem(errorText(e));
                }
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

const TRIGGERS_FOR = (c: Channel) => (Object.keys(TRIGGER_LABEL) as Trigger[]).filter((t) => TRIGGER_CHANNELS[t].includes(c));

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
    <Card id="test" title="Test console" description="Pretend to be a customer. Nothing is sent to Instagram, Messenger or WhatsApp.">
      <form onSubmit={run} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Channel" htmlFor="tch" hint={!firstAgent ? "No agent: goes to you" : !firstAgent.enabled ? `${firstAgent.name} is turned off` : `${firstAgent.name} answers here${firstAgent.live ? "" : " (demo replies)"}`}>
            <Select
              id="tch"
              value={channel}
              onChange={(e) => {
                const c = e.target.value as Channel;
                setChannel(c);
                if (!TRIGGERS_FOR(c).includes(trigger)) setTrigger("dm");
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
              {TRIGGERS_FOR(channel).map((t) => (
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
        <Button type="submit" disabled={busy || !text.trim()}>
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
          <Link href={`/?chat=${result.id}`} className="inline-block pt-1 font-medium hover:underline">
            Open in inbox →
          </Link>
        </div>
      )}
    </Card>
  );
}
