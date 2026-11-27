"use client";

import { ExternalLink, Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, Field, Input, Select, Switch } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import type { BookingSettings, Settings, Weekday } from "@/lib/types";
import { CopyBox } from "./google-settings";

const DAYS: { d: Weekday; label: string }[] = [
  { d: 1, label: "Monday" },
  { d: 2, label: "Tuesday" },
  { d: 3, label: "Wednesday" },
  { d: 4, label: "Thursday" },
  { d: 5, label: "Friday" },
  { d: 6, label: "Saturday" },
  { d: 0, label: "Sunday" },
];

/** Settings → Booking: when people can book, how long calls are, and the booking page. */
export function BookingSettingsCard() {
  const [b, setB] = useState<BookingSettings | null>(null);
  const [saved, setSaved] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const zones = useMemo(() => (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []), []);

  useEffect(() => {
    api<Settings>("/api/settings").then((s) => setB(s.booking));
  }, []);
  if (!b) return <Card title="Booking">Loading…</Card>;

  const set = (patch: Partial<BookingSettings>) => {
    setB({ ...b, ...patch });
    setSaved(false);
  };
  async function save(next = b!) {
    setProblem(null);
    try {
      const s = await api<Settings>("/api/settings", { method: "PUT", json: { booking: next } });
      setB(s.booking);
      setSaved(true);
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  const pageUrl = `${b.siteUrl || window.location.origin}/book/${b.slug}`;
  const setDay = (d: Weekday, hours: BookingSettings["hours"][Weekday]) => set({ hours: { ...b.hours, [d]: hours } });

  return (
    <Card
      title="Booking"
      description="Setters offer free times in the chat and book the call themselves. You also get a booking page to share anywhere."
      actions={
        <Switch
          label="Booking"
          checked={b.enabled}
          onChange={(enabled) => {
            const next = { ...b, enabled };
            setB(next);
            save(next);
          }}
        />
      }
    >
      <div id="booking" className="scroll-mt-6 space-y-5">
        {b.enabled && (
          <div>
            <p className="text-[13px] font-medium">Your booking page</p>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <CopyBox text={pageUrl} />
              </div>
              <a href={`/book/${b.slug}`} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-text">
                Open <ExternalLink size={13} />
              </a>
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name of the call" htmlFor="b-title">
            <Input id="b-title" value={b.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Page address" htmlFor="b-slug" hint={`/book/${b.slug}`}>
            <Input id="b-slug" value={b.slug} onChange={(e) => set({ slug: e.target.value })} />
          </Field>
          <Field label="Call length" htmlFor="b-len">
            <Select id="b-len" value={b.lengthMin} onChange={(e) => set({ lengthMin: Number(e.target.value) })}>
              {[15, 20, 30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Break between calls" htmlFor="b-gap">
            <Select id="b-gap" value={b.gapMin} onChange={(e) => set({ gapMin: Number(e.target.value) })}>
              {[0, 5, 10, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? "None" : `${m} minutes`}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Shortest notice" htmlFor="b-notice" hint="Nobody can book sooner than this.">
            <Select id="b-notice" value={b.noticeHours} onChange={(e) => set({ noticeHours: Number(e.target.value) })}>
              {[0, 1, 2, 4, 12, 24, 48].map((h) => (
                <option key={h} value={h}>
                  {h === 0 ? "None" : h < 24 ? `${h} hour${h > 1 ? "s" : ""}` : `${h / 24} day${h > 24 ? "s" : ""}`}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Book up to" htmlFor="b-ahead">
            <Select id="b-ahead" value={b.daysAhead} onChange={(e) => set({ daysAhead: Number(e.target.value) })}>
              {[7, 14, 30, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d} days ahead
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[13px] font-medium">Hours you take calls</p>
            <Select aria-label="Time zone" value={b.timeZone} onChange={(e) => set({ timeZone: e.target.value })} className="h-8 w-auto text-xs">
              {(zones.includes(b.timeZone) ? zones : [b.timeZone, ...zones]).map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </Select>
          </div>
          <div className="divide-y divide-line rounded-lg border border-line">
            {DAYS.map(({ d, label }) => {
              const w = b.hours[d][0];
              return (
                <div key={d} className="flex flex-wrap items-center gap-3 px-3 py-2 text-[13px]">
                  <label className="flex w-32 items-center gap-2">
                    <input type="checkbox" checked={Boolean(w)} onChange={(e) => setDay(d, e.target.checked ? [{ start: "09:00", end: "17:00" }] : [])} className="accent-[var(--text)]" />
                    {label}
                  </label>
                  {w ? (
                    <span className="flex items-center gap-2">
                      <Input type="time" aria-label={`${label} from`} value={w.start} onChange={(e) => setDay(d, [{ ...w, start: e.target.value }, ...b.hours[d].slice(1)])} className="h-8 w-28" />
                      <span className="text-muted">to</span>
                      <Input type="time" aria-label={`${label} until`} value={w.end} onChange={(e) => setDay(d, [{ ...w, end: e.target.value }, ...b.hours[d].slice(1)])} className="h-8 w-28" />
                    </span>
                  ) : (
                    <span className="text-faint">Closed</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-medium">Questions on the booking page</p>
          <div className="space-y-2">
            {b.questions.map((q, i) => (
              <div key={q.id} className="flex items-center gap-2">
                <Input
                  aria-label={`Question ${i + 1}`}
                  value={q.label}
                  onChange={(e) => set({ questions: b.questions.map((x) => (x.id === q.id ? { ...x, label: e.target.value } : x)) })}
                  className="flex-1"
                />
                <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={q.required}
                    onChange={(e) => set({ questions: b.questions.map((x) => (x.id === q.id ? { ...x, required: e.target.checked } : x)) })}
                    className="accent-[var(--text)]"
                  />
                  Required
                </label>
                <button onClick={() => set({ questions: b.questions.filter((x) => x.id !== q.id) })} aria-label="Remove question" className="rounded-md p-1.5 text-faint hover:bg-hover hover:text-text">
                  <X size={15} />
                </button>
              </div>
            ))}
            {b.questions.length < 10 && (
              <Button variant="ghost" size="sm" onClick={() => set({ questions: [...b.questions, { id: `q${Date.now().toString(36)}`, label: "", required: false }] })}>
                <Plus size={14} /> Add question
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <label className="flex items-center justify-between gap-4 text-[13px]">
            <span>
              <span className="font-medium">Reminder emails</span>
              <span className="block text-muted">24 hours and 1 hour before the call.</span>
            </span>
            <Switch label="Reminder emails" checked={b.reminders} onChange={(reminders) => set({ reminders })} />
          </label>
          <label className="flex items-center justify-between gap-4 text-[13px]">
            <span>
              <span className="font-medium">Email me about bookings</span>
              <span className="block text-muted">When someone books or cancels.</span>
            </span>
            <Switch label="Email me about bookings" checked={b.notifyMe} onChange={(notifyMe) => set({ notifyMe })} />
          </label>
        </div>

        <Field label="This app's web address" htmlFor="b-site" hint="Used for links in emails. Change it if people reach this app on another address.">
          <Input id="b-site" value={b.siteUrl} onChange={(e) => set({ siteUrl: e.target.value })} placeholder="https://chat.yoursite.com" />
        </Field>

        {problem && <p className="text-[13px] text-danger">{problem}</p>}
        <div className="flex justify-end">
          <Button onClick={() => save()} disabled={saved}>
            {saved ? "Saved" : "Save"}
          </Button>
        </div>
      </div>
    </Card>
  );
}
