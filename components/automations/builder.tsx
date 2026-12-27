"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/shell";
import { ModelField, useModels } from "@/components/ai/model-field";
import { Button, Drawer, Select, Textarea } from "@/components/ui";
import type { BuilderResult, DraftAutomation } from "@/lib/ai/builder";
import { api, errorText, usePoll, type AgentWithStats } from "@/lib/client";
import { STEP_META, describeStep, outputsOf, problemsOf } from "@/lib/flows";
import { NodeIcon } from "./node-icons";
import type { Automation, PublicProvider, Settings } from "@/lib/types";
import { TRIGGER_LABEL } from "@/lib/types";

// "Build with AI": describe an automation in plain words, get complete flows back, save them in one click.

type Turn = { role: "user" | "assistant"; text: string; automations?: DraftAutomation[]; demo?: boolean };

const IDEAS = [
  "When someone comments LINK on my post, DM them https://example.com/shop, ask for their email, tag them lead, then Leo takes over",
  "When someone mentions me in a story, thank them and tag them fan",
  "When someone DMs “price”, ask their name, then Sam books a call",
];

export function Builder({ agents, onClose, onSaved }: { agents: AgentWithStats[]; onClose: () => void; onSaved: (a: Automation, open: boolean) => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Drafts saved so far, and whether they were switched on. */
  const [saved, setSaved] = useState<Map<string, boolean>>(new Map());
  const endRef = useRef<HTMLDivElement>(null);
  const agentName = (id: string | null) => agents.find((a) => a.id === id)?.name ?? "Channel's agent";

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns.length, busy]);

  async function ask(q: string) {
    if (!q.trim()) return;
    const next: Turn[] = [...turns, { role: "user", text: q.trim() }];
    setTurns(next);
    setText("");
    setBusy(true);
    setProblem(null);
    try {
      // Proposals are sent back as JSON so the AI can edit them on the next turn.
      const payload = next.map((t) => ({ role: t.role, text: t.automations?.length ? `${t.text}\n\nProposed automations: ${JSON.stringify(t.automations)}` : t.text }));
      const r = await api<BuilderResult>("/api/automations/build", { method: "POST", json: { turns: payload } });
      setTurns([...next, { role: "assistant", text: r.reply, automations: r.automations, demo: r.demo }]);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  /** Saved switched off unless you say otherwise: once a channel is connected, an automation that's on writes to real people. */
  async function save(d: DraftAutomation, key: string, then: "edit" | "turn on") {
    setProblem(null);
    try {
      const enabled = then === "turn on";
      const a = await api<Automation>("/api/automations", { method: "POST", json: { ...d, enabled } });
      setSaved(new Map(saved).set(key, enabled));
      onSaved(a, then === "edit");
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  return (
    <Drawer
      title="Build with AI"
      description="Describe what should happen. Review, then save."
      icon={
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-text">
          <Icon d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z" size={16} />
        </span>
      }
      onClose={onClose}
      flush
    >
        <ModelPicker />

        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
          {turns.length === 0 && (
            <div className="space-y-2">
              <p className="text-[13px] text-muted">Try one of these, or write your own:</p>
              {IDEAS.map((i) => (
                <button key={i} onClick={() => ask(i)} className="block w-full rounded-xl border border-line p-3 text-left text-[13px] transition hover:border-text">
                  {i}
                </button>
              ))}
            </div>
          )}
          {turns.map((t, i) =>
            t.role === "user" ? (
              <div key={i} className="rise flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-[13px] text-primary-text">{t.text}</p>
              </div>
            ) : (
              <div key={i} className="rise space-y-3">
                <p className="text-[13px] leading-relaxed">{t.text}</p>
                {t.automations?.map((d, j) => {
                  const key = `${i}-${j}`;
                  const fixes = [...new Set(problemsOf(d, agents.length ? agents : undefined).filter((p) => p.level === "fix").map((p) => p.text))];
                  return (
                    <div key={key} className="rounded-xl border border-line">
                      <div className="border-b border-line px-4 py-3">
                        <p className="font-medium">{d.name}</p>
                        <p className="text-xs text-muted">
                          When someone {TRIGGER_LABEL[d.trigger]}
                          {d.keywords.length ? ` with “${d.keywords.join("”, “")}”` : ""}
                        </p>
                      </div>
                      <ol className="space-y-1.5 px-4 py-3">
                        {d.steps.map((s, k) => (
                          <li key={s.id} className="flex items-start gap-2 text-[13px]">
                            <span className="mt-0.5 text-faint">{k + 1}.</span>
                            <NodeIcon type={s.type} size={20} />
                            <span className="min-w-0">
                              <span className="font-medium">{STEP_META[s.type].label}</span> <span className="text-muted">{describeStep(s, agentName)}</span>
                              {s.type === "message" && s.link && <span className="block truncate text-xs text-faint">{s.link}</span>}
                              {outputsOf(s).length > 1 && <span className="block text-xs text-faint">Paths: {outputsOf(s).map((o) => o.label).join(" · ")}</span>}
                            </span>
                          </li>
                        ))}
                      </ol>
                      <div className="space-y-2 border-t border-line px-4 py-2.5">
                        {fixes.map((p) => (
                          <p key={p} className="text-xs text-warn">
                            {p}
                          </p>
                        ))}
                        {saved.has(key) ? (
                          <span className="text-[13px] text-ok">{saved.get(key) ? "Saved and on ✓" : "Saved ✓ It's off until you turn it on."}</span>
                        ) : (
                          <div className="flex gap-2">
                            <Button size="sm" onClick={() => save(d, key, "edit")}>
                              Save and test it
                            </Button>
                            <Button size="sm" variant="secondary" disabled={fixes.length > 0} title={fixes.length ? "Fix the points above first" : undefined} onClick={() => save(d, key, "turn on")}>
                              Save and turn on
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ),
          )}
          {busy && <p className="text-[13px] text-faint">Building…</p>}
          {problem && <p className="text-[13px] text-danger">{problem}</p>}
          <div ref={endRef} />
        </div>

        <form
          className="border-t border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            ask(text);
          }}
        >
          <div className="rounded-xl border border-line-strong focus-within:border-text">
            <Textarea
              aria-label="Describe your automation"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(text);
                }
              }}
              placeholder={turns.length ? "Ask for changes, e.g. “also ask for their phone”" : "When someone comments… send… then…"}
              className="resize-none border-0 bg-transparent focus:border-0"
            />
            <div className="flex justify-end px-2 pb-2">
              <Button type="submit" size="sm" disabled={busy || !text.trim()}>
                Build
              </Button>
            </div>
          </div>
        </form>
    </Drawer>
  );
}

/** Which model the builder uses. Saved in settings so it's remembered. */
function ModelPicker() {
  const { data } = usePoll<{ providers: PublicProvider[]; presets: Record<string, { models: string[] }> }>("/api/providers", 60000);
  const [s, setS] = useState<Settings["assistant"] | null>(null);
  useEffect(() => {
    api<Settings>("/api/settings").then((r) => setS(r.assistant), () => {});
  }, []);
  const provider = data?.providers.find((p) => p.id === s?.providerId);
  const { models, loading } = useModels(provider?.id, provider ? (data?.presets[provider.kind]?.models ?? []) : []);
  if (!data || !s) return null;

  const save = (assistant: Settings["assistant"]) => {
    setS(assistant);
    api("/api/settings", { method: "PUT", json: { assistant } }).catch(() => {});
  };
  // Your own agent answers customers. Building automations needs a model.
  const usable = data.providers.filter((p) => p.kind !== "webhook");

  if (usable.length === 0) {
    return (
      <p className="border-b border-line bg-panel px-5 py-2 text-xs text-muted">
        Simple builder: it understands plain requests like the ones below.{" "}
        <Link href="/settings#ai" className="text-text underline underline-offset-2">
          Connect your AI
        </Link>{" "}
        for anything bigger.
      </p>
    );
  }
  return (
    <div className="flex items-center gap-2 border-b border-line bg-panel px-5 py-2.5">
      <span className="shrink-0 text-xs text-muted">Built by</span>
      <Select
        aria-label="Builder provider"
        className={provider ? "min-w-0 flex-1" : "w-auto"}
        value={s.providerId ?? ""}
        onChange={(e) => {
          const p = data.providers.find((x) => x.id === e.target.value);
          save({ providerId: p?.id ?? null, model: p ? (data.presets[p.kind]?.models[0] ?? "") : "" });
        }}
      >
        <option value="">Auto (first live agent)</option>
        {usable.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
      {provider && (
        <div className="min-w-0 flex-1" onBlur={() => save(s)}>
          <ModelField
            id="builder-model"
            label="Builder model"
            value={s.model}
            models={models}
            loading={loading}
            onChange={(model) => (models.some((m) => m.id === model) ? save({ ...s, model }) : setS({ ...s, model }))}
          />
        </div>
      )}
    </div>
  );
}
