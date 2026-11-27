"use client";

import { Search } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Select } from "@/components/ui";
import type { AgentWithStats } from "@/lib/client";
import { usePoll } from "@/lib/client";
import type { Passage } from "@/lib/knowledge/types";
import { LANGUAGE_NAME } from "./shared";

// Passages keep "## " heading marks for the AI; hide them when showing text to people.
const plain = (text: string) => text.replace(/^#{1,6}\s+/gm, "");

type Result = { passages: Passage[]; languages: string[]; queryLanguage: string | null };

/** Type a customer question and see exactly which passages an agent would get. */
export function TryQuestion({ agents }: { agents: AgentWithStats[] }) {
  const [q, setQ] = useState("");
  const [agentId, setAgentId] = useState("");
  const query = useDeferredValue(q.trim());
  const params = new URLSearchParams({ q: query, ...(agentId && { agentId }) }).toString();
  const { data } = usePoll<Result>(query ? `/api/knowledge/search?${params}` : null, 60000);
  const other = data?.queryLanguage && data.languages.length > 0 && !data.languages.includes(data.queryLanguage);

  return (
    <section className="rounded-xl border border-line bg-bg">
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="absolute top-2.5 left-2.5 text-faint" />
          <input
            aria-label="Try a customer question"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Try a question, e.g. “Do you ship to Canada?”"
            className="h-9 w-full rounded-lg bg-subtle pr-3 pl-8 text-sm placeholder:text-faint focus:ring-1 focus:ring-line-strong focus:outline-none"
          />
        </div>
        <Select aria-label="As which agent" value={agentId} onChange={(e) => setAgentId(e.target.value)} className="w-auto">
          <option value="">Whole library</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              As {a.name}
            </option>
          ))}
        </Select>
      </div>
      {query && data && (
        <div className="space-y-2 p-3">
          {other && (
            <p className="rounded-lg bg-subtle px-3 py-2 text-xs text-muted">
              Your library is in {data.languages.map((l) => LANGUAGE_NAME[l] ?? l).join(" and ")}. Demo mode only finds passages in the same language; connected AI models
              search across languages.
            </p>
          )}
          {data.passages.length === 0 ? (
            <p className="px-1 py-3 text-[13px] text-muted">Nothing found. The agent would hand this question to you.</p>
          ) : (
            data.passages.map((p, i) => (
              <div key={p.chunkId} className="rounded-lg border border-line p-3">
                <div className="flex items-center gap-2 text-xs">
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-subtle font-medium text-muted">{i + 1}</span>
                  {p.url ? (
                    <a href={p.url} target="_blank" rel="noreferrer" className="truncate font-medium hover:underline">
                      {p.title}
                    </a>
                  ) : (
                    <span className="truncate font-medium">{p.title}</span>
                  )}
                  <span className="ml-auto shrink-0 text-faint tabular-nums">match {p.score.toFixed(1)}</span>
                </div>
                <p className="mt-1.5 line-clamp-3 text-[13px] text-muted">{plain(p.text)}</p>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
