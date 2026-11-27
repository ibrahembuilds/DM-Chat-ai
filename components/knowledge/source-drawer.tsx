"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { AgentAvatar, Button, Field, Input, Textarea, cx } from "@/components/ui";
import type { AgentWithStats } from "@/lib/client";
import { api, errorText, usePoll } from "@/lib/client";
import type { Chunk, KnowledgeSource } from "@/lib/knowledge/types";
import { KIND, LANGUAGE_NAME, count, type SourceRow } from "./shared";

/** Details of one source: rename, choose which agents use it, edit pasted text, browse its passages. */
export function SourceDrawer({ source, agents, onClose, onSaved }: { source: SourceRow; agents: AgentWithStats[]; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(source.title);
  const [who, setWho] = useState<"all" | string[]>(source.agentIds);
  const [text, setText] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { data: chunks } = usePoll<Pick<Chunk, "id" | "title" | "url" | "text">[]>(`/api/knowledge/${source.id}/chunks`, 10000);
  const K = KIND[source.kind];

  // Pasted text isn't in the list response, so text sources load it separately. `text` stays null until edited.
  const { data: full } = usePoll<KnowledgeSource>(source.kind === "text" ? `/api/knowledge/${source.id}` : null, 60000);

  const shown = (chunks ?? []).filter((c) => !filter || c.text.toLowerCase().includes(filter.toLowerCase()));

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api("/api/knowledge", { method: "POST", json: { id: source.id, title, agentIds: who, ...(text !== null ? { text } : {}) } });
      onSaved();
      onClose();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/20" onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} className="rise flex h-full w-full max-w-[480px] flex-col border-l border-line bg-bg shadow-soft">
        <header className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-panel">
            <K.icon size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{source.title}</p>
            <p className="truncate text-xs text-muted">
              {K.label} · {count(source.chunks, "passage")} · {LANGUAGE_NAME[source.language] ?? "Mixed language"}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted hover:bg-hover">
            <X size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-auto px-5 py-5">
          <Field label="Title" htmlFor="s-title">
            <Input id="s-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>

          <div className="space-y-2">
            <p className="text-[13px] font-medium">Used by</p>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="radio" checked={who === "all"} onChange={() => setWho("all")} className="accent-[var(--text)]" /> All agents
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="radio" checked={who !== "all"} onChange={() => setWho([])} className="accent-[var(--text)]" /> Only these agents:
            </label>
            {who !== "all" && (
              <div className="ml-6 space-y-1.5">
                {agents.map((a) => (
                  <label key={a.id} className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={who.includes(a.id)}
                      onChange={(e) => setWho(e.target.checked ? [...who, a.id] : who.filter((x) => x !== a.id))}
                      className="accent-[var(--text)]"
                    />
                    <AgentAvatar name={a.name} color={a.color} size={18} /> {a.name}
                  </label>
                ))}
                {who.length === 0 && <p className="text-xs text-warn">No agent will use this source until you pick one.</p>}
              </div>
            )}
          </div>

          {source.kind === "text" && (
            <Field label="Text" htmlFor="s-text" hint="Saving changed text re-imports this source.">
              <Textarea
                id="s-text"
                rows={7}
                value={text ?? full?.text ?? ""}
                onChange={(e) => setText(e.target.value)}
              />
            </Field>
          )}

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <p className="text-[13px] font-medium">Passages</p>
              <Input aria-label="Filter passages" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="ml-auto h-8 w-40" />
            </div>
            {!chunks && <p className="text-[13px] text-faint">Loading…</p>}
            {chunks?.length === 0 && <p className="text-[13px] text-muted">No passages yet.</p>}
            {shown.slice(0, 100).map((c) => (
              <div key={c.id} className={cx("rounded-lg border border-line p-3 text-[13px]")}>
                <p className="mb-1 truncate text-xs font-medium text-muted">{c.title}</p>
                <p className="line-clamp-4 whitespace-pre-wrap">{c.text.replace(/^#{1,6}\s+/gm, "")}</p>
              </div>
            ))}
            {shown.length > 100 && <p className="text-xs text-faint">Showing 100 of {shown.length}. Use the filter to narrow down.</p>}
          </div>
          {problem && <p className="text-[13px] text-danger">{problem}</p>}
        </div>

        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </footer>
      </aside>
    </div>
  );
}
