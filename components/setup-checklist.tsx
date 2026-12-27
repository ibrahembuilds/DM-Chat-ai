"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { cx } from "@/components/ui";
import { usePoll } from "@/lib/client";
import type { SetupStatus } from "@/lib/setup";

/** The "Get started" steps. `compact` is the short version shown in the Inbox. */
export function SetupChecklist({ compact = false }: { compact?: boolean }) {
  const { data } = usePoll<SetupStatus>("/api/setup", 10000);
  if (!data) return <p className="text-[13px] text-faint">Loading…</p>;
  const steps = compact ? data.steps.filter((s) => !s.done).slice(0, 3) : data.steps;

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="font-medium">
            {data.doneRequired === data.required ? "You're ready to go 🎉" : `${data.doneRequired} of ${data.required} steps done`}
          </span>
          {compact && (
            <Link href="/start" className="text-muted hover:text-text hover:underline">
              See all
            </Link>
          )}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={data.required} aria-valuenow={data.doneRequired}>
          <div className="h-full rounded-full bg-success transition-all" style={{ width: `${(data.doneRequired / data.required) * 100}%` }} />
        </div>
      </div>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={s.id}>
            <Link
              href={s.href}
              className={cx("group flex items-start gap-3 rounded-xl border border-line p-3.5 transition hover:border-text", s.done && "opacity-60")}
            >
              <span
                className={cx(
                  "mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold",
                  s.done ? "bg-success text-white" : "border border-line-strong text-muted",
                )}
              >
                {s.done ? <Check size={14} strokeWidth={3} /> : compact ? "" : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {s.title}
                  {s.optional && <span className="rounded bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-muted uppercase">Optional</span>}
                </span>
                {!s.done && <span className="mt-0.5 block text-[13px] text-muted">{s.body}</span>}
                {!s.done && compact && (
                  <span className="mt-2 flex items-center gap-1 text-[13px] font-medium group-hover:underline">
                    {s.action} <ArrowRight size={14} />
                  </span>
                )}
              </span>
              {!s.done && !compact && (
                <span className="hidden shrink-0 items-center gap-1 self-center text-[13px] font-medium text-muted group-hover:text-text sm:flex">
                  {s.action} <ArrowRight size={14} />
                </span>
              )}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
