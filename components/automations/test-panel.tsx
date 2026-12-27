"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/shell";
import { Button, Input, Select, cx } from "@/components/ui";
import { api, errorText, type AgentWithStats } from "@/lib/client";
import type { TraceKind, TraceLine } from "@/lib/engine";
import { TRIGGER_CHANNELS } from "@/lib/flows";
import type { Automation, Channel, Contact, Conversation } from "@/lib/types";
import { CHANNEL_LABEL, STAGE_LABEL } from "@/lib/types";

// Chat as a customer against the automation you're editing (even unsaved), and see every step it runs.
// Nothing is saved: the server runs the engine on a throwaway copy.

type Sandbox = { conversation: Conversation; contact: Contact } | null;
type Turn = { text: string; trace: TraceLine[]; newMessages: Conversation["messages"] };

const TRACE_ICON: Record<TraceKind, string> = {
  match: "M13 3 5 14h6l-1 7 8-11h-6z",
  message: "M4 5h16v11H8l-4 4z",
  ask: "M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V14m0 3h.01",
  branch: "M6 3v12m12-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm12-12a9 9 0 0 1-9 9",
  wait: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  webhook: "M5 12h14M13 6l6 6-6 6",
  google: "M4 6h16v12H4zM4 7l8 6 8-6",
  saved: "M5 12l5 5L20 7",
  tag: "M3 12V4h8l9 9-8 8z",
  stage: "M4 19V9m6 10V5m6 14v-7",
  agent: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 20c.8-3.5 4-6 8-6s7.2 2.5 8 6",
  reply: "M4 5h16v11H8l-4 4z",
  human: "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9",
  info: "M12 8h.01M11 12h1v4h1",
  error: "M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
};

export function TestPanel({ automation, agents, onRan }: { automation: Automation; agents: AgentWithStats[]; onRan: (nodes: string[]) => void }) {
  const [sandbox, setSandbox] = useState<Sandbox>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [channel, setChannel] = useState<Channel>(automation.channels?.[0] ?? TRIGGER_CHANNELS[automation.trigger][0]);
  const [text, setText] = useState(automation.keywords[0]?.toUpperCase() ?? "Hi!");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const first = turns.length === 0;
  const nameOf = (id?: string) => agents.find((a) => a.id === id)?.name ?? "Agent";

  // Keep the newest answer in view (only this box moves, not the page around it).
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [turns, busy, problem]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const before = sandbox?.conversation.messages.length ?? 0;
      const r = await api<{ sandbox: NonNullable<Sandbox>; trace: TraceLine[] }>("/api/automations/test", {
        method: "POST",
        json: {
          automation,
          sandbox,
          // The first message uses the automation's trigger; follow-ups are normal DMs.
          input: { channel, trigger: first ? automation.trigger : "dm", customer: "test.customer", text },
        },
      });
      setSandbox(r.sandbox);
      onRan(r.trace.flatMap((l) => l.node ?? []));
      setTurns((t) => [...t, { text, trace: r.trace, newMessages: r.sandbox.conversation.messages.slice(before + 1) }]);
      setText("");
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setSandbox(null);
    setTurns([]);
    onRan([]);
    setText(automation.keywords[0]?.toUpperCase() ?? "Hi!");
  }

  const contact = sandbox?.contact;
  const savedFields = contact
    ? [
        ["Name", contact.name !== "test.customer" ? contact.name : ""],
        ["Email", contact.email],
        ["Phone", contact.phone],
        ...Object.entries(contact.fields),
      ].filter(([, v]) => v)
    : [];

  return (
    <section className="flex flex-col rounded-xl border border-line bg-panel">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <div>
          <p className="font-medium">Test</p>
          <p className="text-xs text-muted">Chat as a customer. Nothing is saved.</p>
        </div>
        {turns.length > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={reset}>
            Start over
          </Button>
        )}
      </header>

      <div ref={list} className="max-h-[520px] min-h-[220px] flex-1 space-y-4 overflow-auto p-4">
        {first && (
          <p className="text-[13px] text-muted">
            Your first message acts as the trigger ({automation.trigger === "comment" ? "a comment" : automation.trigger === "mention" ? "a story mention" : automation.trigger === "story_reply" ? "a story reply" : "a DM"}).
            {automation.keywords.length > 0 && ` Include “${automation.keywords[0]}” to match.`}
          </p>
        )}
        {turns.map((t, i) => (
          <div key={i} className="rise space-y-2">
            <div className="flex justify-start">
              <span className="max-w-[85%] rounded-2xl rounded-bl-md bg-bg px-3 py-1.5 text-[13px] shadow-soft">{t.text}</span>
            </div>
            {t.newMessages
              .filter((m) => m.author !== "customer" && m.author !== "system")
              .map((m) => (
                <div key={m.id} className="flex flex-col items-end">
                  <span className="mb-0.5 text-[11px] text-faint">{m.author === "agent" ? nameOf(m.agentId) : "Automation"}</span>
                  <span dir="auto" className={cx("max-w-[85%] rounded-2xl rounded-br-md border px-3 py-1.5 text-[13px] whitespace-pre-wrap", m.author === "agent" ? "border-line bg-bg" : "border-dashed border-line-strong")}>
                    {m.text}
                  </span>
                  {m.options && m.options.length > 0 && (
                    <span className="mt-1 flex max-w-[85%] flex-wrap justify-end gap-1">
                      {m.options.map((o) => (
                        <button
                          key={o}
                          type="button"
                          onClick={() => send(o)}
                          disabled={busy || i < turns.length - 1}
                          className="rounded-full border border-line-strong bg-bg px-2.5 py-0.5 text-xs hover:border-text disabled:pointer-events-none disabled:opacity-50"
                        >
                          {o}
                        </button>
                      ))}
                    </span>
                  )}
                </div>
              ))}
            <ol className="space-y-1 rounded-lg border border-line bg-bg p-2.5">
              {t.trace.map((l, j) => (
                <li key={j} className={cx("flex gap-2 text-xs", l.kind === "error" ? "text-danger" : l.kind === "human" ? "text-danger" : "text-muted")}>
                  <span className="mt-px shrink-0">
                    <Icon d={TRACE_ICON[l.kind]} size={12} />
                  </span>
                  <span className="min-w-0 break-words">{l.text}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
        {busy && <p className="text-right text-xs text-faint">Running…</p>}
        {problem && <p className="text-[13px] text-danger">{problem}</p>}
      </div>

      {contact && (savedFields.length > 0 || contact.tags.length > 0 || sandbox?.conversation.stage !== "new") && (
        <div className="border-t border-line px-4 py-3 text-xs">
          <p className="mb-1.5 font-medium text-muted">Contact after this test</p>
          <div className="flex flex-wrap gap-1.5">
            {savedFields.map(([k, v]) => (
              <span key={k} className="rounded-md bg-bg px-2 py-0.5 shadow-soft">
                <span className="text-faint">{k}:</span> {v}
              </span>
            ))}
            {contact.tags.map((t) => (
              <span key={t} className="rounded-md bg-hover px-2 py-0.5">
                #{t}
              </span>
            ))}
            {sandbox && sandbox.conversation.stage !== "new" && <span className="rounded-md bg-hover px-2 py-0.5">{STAGE_LABEL[sandbox.conversation.stage]}</span>}
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
        className="space-y-2 border-t border-line p-3">
        {first && (
          <Select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as Channel)} className="h-8 text-[13px]">
            {(automation.channels?.length ? automation.channels : TRIGGER_CHANNELS[automation.trigger]).map((c) => (
              <option key={c} value={c}>
                Test on {CHANNEL_LABEL[c]}
              </option>
            ))}
          </Select>
        )}
        <div className="flex gap-2">
          <Input aria-label="Test message" value={text} onChange={(e) => setText(e.target.value)} placeholder={first ? "First message" : "Reply as the customer…"} />
          <Button type="submit" disabled={busy || !text.trim()}>
            Send
          </Button>
        </div>
      </form>
    </section>
  );
}
