"use client";

import { CircleAlert, LoaderCircle, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { AddSource } from "@/components/knowledge/add-source";
import { KIND, LANGUAGE_NAME, count, uploadPdf, type SourceRow } from "@/components/knowledge/shared";
import { SourceDrawer } from "@/components/knowledge/source-drawer";
import { TryQuestion } from "@/components/knowledge/try-question";
import { AgentAvatar, Button, Empty, PageHeader, cx } from "@/components/ui";
import { api, errorText, useAgents, usePoll } from "@/lib/client";

export default function KnowledgePage() {
  const [fast, setFast] = useState(false);
  const { data, refresh } = usePoll<SourceRow[]>("/api/knowledge", fast ? 1500 : 15000);
  const { data: agents } = useAgents();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pdfFor = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Poll quickly only while something is importing.
  const importing = Boolean(data?.some((s) => s.status === "importing"));
  if (importing !== fast) setFast(importing);

  const selected = data?.find((s) => s.id === open);
  const passages = (data ?? []).filter((s) => s.status === "ready").reduce((n, s) => n + s.chunks, 0);

  async function reimport(s: SourceRow) {
    setProblem(null);
    if (s.kind === "pdf") {
      pdfFor.current = s.id;
      fileRef.current?.click();
      return;
    }
    try {
      await api(`/api/knowledge/reimport?id=${s.id}`, { method: "POST" });
      setFast(true);
      refresh();
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <PageHeader
        title="Knowledge"
        description="Teach your agents from your website, PDFs and documents. They answer from these, and hand the chat to you when the answer isn't here."
        actions={
          !adding && (
            <Button onClick={() => setAdding(true)}>
              <Plus size={15} /> Add source
            </Button>
          )
        }
      />

      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file || !pdfFor.current) return;
          try {
            await uploadPdf(file, pdfFor.current);
            setFast(true);
            refresh();
          } catch (err) {
            setProblem(errorText(err));
          }
        }}
      />

      <div className="space-y-6">
        {adding && <AddSource onClose={() => setAdding(false)} onAdded={() => (setAdding(false), setFast(true), refresh())} />}

        <TryQuestion agents={agents ?? []} />

        {problem && <p className="text-[13px] text-danger">{problem}</p>}

        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-medium">Sources</h2>
            {data && data.length > 0 && (
              <span className="text-xs text-muted">
                {count(data.length, "source")} · {count(passages, "passage")}
              </span>
            )}
          </div>
          {!data && <p className="text-faint">Loading…</p>}
          {data?.length === 0 && !adding && (
            <Empty title="Your library is empty">
              Add your website or a PDF, and your agents will answer from it.{" "}
              <button onClick={() => setAdding(true)} className="font-medium text-text underline">
                Add a source
              </button>
            </Empty>
          )}
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-bg">
            {data?.map((s) => {
              const K = KIND[s.kind];
              const users = s.agentIds === "all" ? null : (agents ?? []).filter((a) => s.agentIds.includes(a.id));
              return (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3 hover:bg-panel">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-panel">
                    <K.icon size={17} />
                  </span>
                  <button onClick={() => setOpen(s.id)} className="min-w-0 flex-1 text-left">
                    <p className="truncate font-medium">{s.title}</p>
                    <p className={cx("truncate text-xs", s.status === "error" ? "text-danger" : "text-muted")}>
                      {s.status === "importing" ? (
                        <span className="inline-flex items-center gap-1">
                          <LoaderCircle size={12} className="animate-spin" /> Importing… {s.progress ?? ""}
                        </span>
                      ) : s.status === "error" ? (
                        <span className="inline-flex items-center gap-1">
                          <CircleAlert size={12} /> {s.error}
                        </span>
                      ) : (
                        <>
                          {s.url ?? s.fileName ?? K.label} · {s.kind === "website" || s.kind === "pdf" ? `${count(s.pages, "page")} · ` : ""}
                          {count(s.chunks, "passage")} · {LANGUAGE_NAME[s.language] ?? "Mixed language"}
                        </>
                      )}
                    </p>
                  </button>
                  <span className="hidden shrink-0 items-center gap-1 text-xs text-muted sm:flex">
                    {users === null ? (
                      "All agents"
                    ) : users.length === 0 ? (
                      <span className="text-warn">No agents</span>
                    ) : (
                      users.map((a) => <AgentAvatar key={a.id} name={a.name} color={a.color} size={20} />)
                    )}
                  </span>
                  <button
                    onClick={() => reimport(s)}
                    disabled={s.status === "importing"}
                    title={s.kind === "pdf" ? "Upload the PDF again" : "Import again"}
                    aria-label="Re-import"
                    className="rounded-md p-1.5 text-faint hover:bg-hover hover:text-text disabled:opacity-30"
                  >
                    <RefreshCw size={15} />
                  </button>
                  <button
                    onClick={async () => {
                      if (!window.confirm(`Delete “${s.title}”? Agents will stop using it.`)) return;
                      await api(`/api/knowledge?id=${s.id}`, { method: "DELETE" });
                      refresh();
                    }}
                    aria-label="Delete source"
                    className="rounded-md p-1.5 text-faint hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {selected && <SourceDrawer key={selected.id} source={selected} agents={agents ?? []} onClose={() => setOpen(null)} onSaved={() => (setFast(true), refresh())} />}
    </div>
  );
}
