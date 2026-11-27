"use client";

import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { cx } from "@/components/ui";
import { dayKey, dayLabel, timeLabel } from "./format";

const DAY = 24 * 60 * 60_000;

/** Free times for one week at a time, grouped by day in the visitor's time zone. */
export function TimePicker({ slug, zone, daysAhead, selected, onPick }: { slug: string; zone: string; daysAhead: number; selected: string | null; onPick: (iso: string) => void }) {
  const [week, setWeek] = useState(0);
  const [state, setState] = useState<{ week: number; times: string[] | null; error: string | null }>({ week: -1, times: null, error: null });
  const lastWeek = Math.max(0, Math.ceil(daysAhead / 7) - 1);

  useEffect(() => {
    let live = true;
    const from = Date.now() + week * 7 * DAY;
    const q = new URLSearchParams({ from: new Date(from).toISOString(), to: new Date(from + 7 * DAY).toISOString() });
    fetch(`/api/book/${slug}/times?${q}`)
      .then(async (r) => {
        const data = (await r.json()) as { times?: string[]; error?: string };
        if (live) setState({ week, times: data.times ?? [], error: data.error ?? null });
      })
      .catch(() => live && setState({ week, times: [], error: "Couldn't load times. Check your connection." }));
    return () => {
      live = false;
    };
  }, [slug, week]);

  const loading = state.week !== week;
  const days = new Map<string, string[]>();
  for (const t of state.times ?? []) days.set(dayKey(t, zone), [...(days.get(dayKey(t, zone)) ?? []), t]);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <button
          onClick={() => setWeek((w) => w - 1)}
          disabled={week === 0}
          aria-label="Earlier times"
          className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-text disabled:opacity-30"
        >
          <ChevronLeft size={18} />
        </button>
        <p className="text-[13px] text-muted">Times in {zone.replace(/_/g, " ")}</p>
        <button
          onClick={() => setWeek((w) => w + 1)}
          disabled={week >= lastWeek}
          aria-label="Later times"
          className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-text disabled:opacity-30"
        >
          <ChevronRight size={18} />
        </button>
      </div>
      {loading ? (
        <p className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
          <LoaderCircle size={15} className="animate-spin" /> Finding free times…
        </p>
      ) : state.error ? (
        <p className="py-10 text-center text-[13px] text-danger">{state.error}</p>
      ) : days.size === 0 ? (
        <p className="py-10 text-center text-[13px] text-muted">No free times this week. Try the next one.</p>
      ) : (
        <div className="space-y-4">
          {[...days].map(([key, times]) => (
            <div key={key}>
              <p className="mb-1.5 text-[13px] font-medium">{dayLabel(times[0], zone)}</p>
              <div className="flex flex-wrap gap-1.5">
                {times.map((t) => (
                  <button
                    key={t}
                    onClick={() => onPick(t)}
                    aria-pressed={selected === t}
                    className={cx(
                      "h-9 min-w-[84px] rounded-lg border px-3 text-[13px] font-medium tabular-nums transition",
                      selected === t ? "border-text bg-primary text-primary-text" : "border-line hover:border-text",
                    )}
                  >
                    {timeLabel(t, zone)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
