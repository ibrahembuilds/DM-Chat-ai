"use client";

import { ArrowLeft, CalendarCheck, Clock, LoaderCircle, Video } from "lucide-react";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { fullLabel, viewerZone } from "@/components/booking/format";
import { TimePicker } from "@/components/booking/time-picker";
import { Button, Field, Input, Textarea } from "@/components/ui";

type Page = { business: string; title: string; lengthMin: number; timeZone: string; daysAhead: number; questions: { id: string; label: string; required: boolean }[] };
type Done = { token: string; start: string; meetUrl: string | null };

/** The public booking page: pick a time, say who you are, book. */
export default function BookPage() {
  return (
    <Suspense>
      <Booking />
    </Suspense>
  );
}

function Booking() {
  const { slug } = useParams<{ slug: string }>();
  const [page, setPage] = useState<Page | null>(null);
  const [missing, setMissing] = useState(false);
  const [zone, setZone] = useState("UTC");
  const [time, setTime] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", website: "" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    fetch(`/api/book/${slug}`).then(async (r) => {
      if (!r.ok) return setMissing(true);
      setPage(await r.json());
      setZone(viewerZone());
    });
  }, [slug]);

  async function book() {
    setBusy(true);
    setProblem(null);
    const r = await fetch(`/api/book/${slug}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...form, start: time, answers, timeZone: zone }),
    }).catch(() => null);
    const data = r ? ((await r.json()) as Done & { error?: string }) : { error: "Couldn't reach the server. Check your connection." };
    setBusy(false);
    if (!r?.ok || data.error) {
      setProblem(data.error ?? "Couldn't book that time.");
      if (data.error?.includes("taken")) setTime(null);
      return;
    }
    setDone(data as Done);
  }

  if (missing) return <Shell><p className="py-16 text-center text-muted">This booking page isn&rsquo;t available.</p></Shell>;
  if (!page) return <Shell><p className="flex justify-center py-16 text-muted"><LoaderCircle className="animate-spin" size={20} /></p></Shell>;

  return (
    <Shell>
      <header className="border-b border-line px-6 py-5">
        <p className="text-[13px] text-muted">{page.business}</p>
        <h1 className="text-xl font-semibold tracking-tight">{page.title}</h1>
        <p className="mt-1 flex items-center gap-3 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1"><Clock size={14} /> {page.lengthMin} min</span>
          <span className="inline-flex items-center gap-1"><Video size={14} /> Google Meet</span>
        </p>
      </header>

      <div className="px-6 py-6">
        {done ? (
          <div className="py-6 text-center">
            <CalendarCheck size={36} className="mx-auto text-success" />
            <h2 className="mt-3 text-lg font-semibold">You&rsquo;re booked!</h2>
            <p className="mt-1 text-muted">{fullLabel(done.start, zone)}</p>
            <p className="mt-4 text-[13px] text-muted">We&rsquo;ve emailed the details to {form.email}.</p>
            {done.meetUrl && (
              <a href={done.meetUrl} className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium underline">
                <Video size={14} /> Google Meet link
              </a>
            )}
            <p className="mt-6">
              <a href={`/book/manage/${done.token}`} className="text-[13px] text-muted underline">
                Change or cancel
              </a>
            </p>
          </div>
        ) : !time ? (
          <TimePicker slug={slug} zone={zone} daysAhead={page.daysAhead} selected={time} onPick={setTime} />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              book();
            }}
          >
            <button type="button" onClick={() => setTime(null)} className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-text">
              <ArrowLeft size={14} /> {fullLabel(time, zone)}
            </button>
            <Field label="Your name" htmlFor="name">
              <Input id="name" required autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Email" htmlFor="email" hint="We'll send the invite and a reminder here.">
              <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            {page.questions.map((q) => (
              <Field key={q.id} label={`${q.label}${q.required ? "" : " (optional)"}`} htmlFor={`q-${q.id}`}>
                <Textarea id={`q-${q.id}`} rows={2} required={q.required} value={answers[q.id] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
              </Field>
            ))}
            {/* Only bots fill this in. */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="hidden" />
            {problem && <p className="text-[13px] text-danger">{problem}</p>}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? "Booking…" : "Book the call"}
            </Button>
          </form>
        )}
        {problem && !time && <p className="mt-3 text-center text-[13px] text-danger">{problem}</p>}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-panel px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-lg overflow-hidden rounded-2xl border border-line bg-bg shadow-soft">{children}</div>
      <p className="mt-6 text-center text-xs text-faint">Booked with DM AI CHAT</p>
    </main>
  );
}
