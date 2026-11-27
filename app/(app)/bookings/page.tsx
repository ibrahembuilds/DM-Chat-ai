"use client";

import { ExternalLink, Mail, MessageSquare, Video } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { dayKey, timeLabel } from "@/components/booking/format";
import { Button, DemoNote, Empty, PageHeader, Tabs, cx } from "@/components/ui";
import { api, errorText, usePoll } from "@/lib/client";
import type { Booking, Settings } from "@/lib/types";

type Row = Omit<Booking, "manageToken" | "tries">;
type Tab = "upcoming" | "past" | "cancelled";

const SOURCE = { chat: "In a chat", page: "Booking page" };

export default function BookingsPage() {
  const { data, refresh } = usePoll<Row[]>("/api/bookings", 5000);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [google, setGoogle] = useState<{ connected: boolean } | null>(null);
  const [tab, setTab] = useState<Tab>("upcoming");
  const [problem, setProblem] = useState<string | null>(null);
  // When the page opened: decides which tab a call is in. Set in the browser, not while prerendering.
  const [now, setNow] = useState(0);

  useEffect(() => {
    api<Settings>("/api/settings").then((s) => {
      setSettings(s);
      setNow(Date.now());
    });
    api<{ connected: boolean }>("/api/google").then(setGoogle);
  }, []);

  const zone = settings?.booking.timeZone ?? "UTC";

  const rows = (data ?? []).filter((b) =>
    tab === "cancelled" ? b.status === "cancelled" : b.status === "confirmed" && (tab === "upcoming" ? Date.parse(b.end) > now : Date.parse(b.end) <= now),
  );
  if (tab === "upcoming") rows.reverse(); // soonest first

  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <PageHeader
        title="Bookings"
        description="Calls your agents booked in chats and people booked on your booking page."
        actions={
          settings?.booking.enabled && (
            <a href={`/book/${settings.booking.slug}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3.5 text-sm font-medium hover:bg-hover">
              Booking page <ExternalLink size={14} />
            </a>
          )
        }
      />

      {settings && !settings.booking.enabled && (
        <div className="mb-6 rounded-xl border border-line bg-panel px-4 py-3 text-[13px]">
          Booking is off. Turn it on in{" "}
          <Link href="/settings#booking" className="font-medium underline">
            Settings → Booking
          </Link>{" "}
          so setters can book calls in the chat.
        </div>
      )}
      {google && !google.connected && (
        <div className="mb-6">
          <DemoNote>
            Google isn&rsquo;t connected, so calls are booked on a sample calendar and emails are shown here instead of sent.{" "}
            <Link href="/settings#google" className="font-medium underline">
              Connect Google
            </Link>
          </DemoNote>
        </div>
      )}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "upcoming", label: "Upcoming" },
          { id: "past", label: "Past" },
          { id: "cancelled", label: "Cancelled" },
        ]}
      />

      <div className="pt-5">
        {problem && <p className="mb-3 text-[13px] text-danger">{problem}</p>}
        {!data && <p className="text-faint">Loading…</p>}
        {data && rows.length === 0 && <Empty title={tab === "upcoming" ? "No upcoming calls" : tab === "past" ? "No past calls yet" : "Nothing cancelled"} />}
        <ul className="space-y-2">
          {rows.map((b) => (
            <BookingRow
              key={b.id}
              b={b}
              zone={zone}
              now={now}
              questions={Object.fromEntries((settings?.booking.questions ?? []).map((q) => [q.id, q.label]))}
              onCancel={async () => {
                if (!window.confirm(`Cancel the call with ${b.name}? They'll get an email.`)) return;
                setProblem(null);
                try {
                  await api("/api/bookings", { method: "POST", json: { id: b.id } });
                  refresh();
                } catch (e) {
                  setProblem(errorText(e));
                }
              }}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}

function BookingRow({ b, zone, now, questions, onCancel }: { b: Row; zone: string; now: number; questions: Record<string, string>; onCancel: () => void }) {
  const [open, setOpen] = useState(false);
  const [, month, day] = dayKey(b.start, zone).split("-");
  const monthName = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, Number(month) - 1, 1)));
  const emails = b.previews ?? [];
  return (
    <li className={cx("rounded-xl border border-line bg-bg", b.status === "cancelled" && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-4 px-4 py-3">
        <div className="grid w-12 shrink-0 place-items-center rounded-lg border border-line py-1 text-center">
          <span className="text-[11px] font-medium text-muted uppercase">{monthName}</span>
          <span className="text-lg leading-tight font-semibold tabular-nums">{Number(day)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {b.name}
            {b.test && <span className="ml-2 rounded bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-muted uppercase">Test</span>}
          </p>
          <p className="truncate text-[13px] text-muted">
            {timeLabel(b.start, zone)}–{timeLabel(b.end, zone)} · {b.email} · {SOURCE[b.source]}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {b.meetUrl && b.status === "confirmed" && (
            <a href={b.meetUrl} target="_blank" rel="noreferrer" title="Google Meet" className="rounded-md p-2 text-muted hover:bg-hover hover:text-text">
              <Video size={16} />
            </a>
          )}
          {b.conversationId && (
            <Link href={`/?chat=${b.conversationId}`} title="Open the chat" className="rounded-md p-2 text-muted hover:bg-hover hover:text-text">
              <MessageSquare size={16} />
            </Link>
          )}
          <button onClick={() => setOpen(!open)} title="Emails" aria-expanded={open} className="rounded-md p-2 text-muted hover:bg-hover hover:text-text">
            <Mail size={16} />
          </button>
          {b.status === "confirmed" && Date.parse(b.start) > now && (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </div>
      {open && (
        <div className="space-y-2 border-t border-line px-4 py-3 text-[13px]">
          {Object.keys(b.answers).length > 0 && (
            <dl className="space-y-1">
              {Object.entries(b.answers).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{questions[k] ?? k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {emails.length > 0 ? (
            emails.map((e, i) => (
              <details key={i} className="rounded-lg border border-line px-3 py-2">
                <summary className="cursor-pointer">
                  <span className="font-medium">{e.subject}</span> <span className="text-muted">to {e.to}</span>
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-muted">{e.text}</p>
              </details>
            ))
          ) : (
            <p className="text-muted">{b.sent.length ? `Sent from your Gmail: ${b.sent.join(", ")}.` : "No emails yet."}</p>
          )}
        </div>
      )}
    </li>
  );
}
