"use client";

import { CalendarCheck, CalendarX, LoaderCircle, Video } from "lucide-react";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { fullLabel, viewerZone } from "@/components/booking/format";
import { TimePicker } from "@/components/booking/time-picker";
import { Button } from "@/components/ui";

type View = {
  business: string;
  title: string;
  slug: string;
  lengthMin: number;
  daysAhead: number;
  name: string;
  start: string;
  status: "confirmed" | "cancelled";
  meetUrl: string | null;
  movedTo: { token: string; start: string } | null;
  token?: string;
};

/** A customer's own booking (from the link in their email): cancel it or pick a new time. */
export default function ManagePage() {
  return (
    <Suspense>
      <Manage />
    </Suspense>
  );
}

function Manage() {
  const { token: linkToken } = useParams<{ token: string }>();
  // Moving a call makes a new booking with its own token: what they do next is about that one, not the link they opened.
  const [token, setToken] = useState(linkToken);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zone, setZone] = useState("UTC");
  const [moving, setMoving] = useState(false);
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/book/manage/${token}`).then(async (r) => {
      const data = await r.json();
      if (!r.ok) return setError(data.error);
      setView(data);
      setZone(viewerZone());
    });
  }, [token]);

  async function change(body: { action: "cancel" } | { action: "move"; start: string }) {
    setBusy(true);
    setError(null);
    const r = await fetch(`/api/book/manage/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json();
    setBusy(false);
    if (!r.ok) return setError(data.error);
    // A move creates a new booking with its own link.
    if (data.token && data.token !== token) {
      window.history.replaceState(null, "", `/book/manage/${data.token}`);
      setToken(data.token);
    }
    setView(data);
    setMoving(false);
    setTime(null);
  }

  return (
    <main className="min-h-dvh bg-panel px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-lg overflow-hidden rounded-2xl border border-line bg-bg shadow-soft">
        {!view ? (
          <p className="flex justify-center px-6 py-16 text-muted">{error ?? <LoaderCircle className="animate-spin" size={20} />}</p>
        ) : (
          <>
            <header className="border-b border-line px-6 py-5">
              <p className="text-[13px] text-muted">{view.business}</p>
              <h1 className="text-xl font-semibold tracking-tight">{view.title}</h1>
            </header>
            <div className="space-y-5 px-6 py-6">
              {view.status === "cancelled" ? (
                <div className="text-center">
                  <CalendarX size={32} className="mx-auto text-muted" />
                  <p className="mt-3 font-medium">{view.movedTo ? "This call was moved" : "This call is cancelled"}</p>
                  <p className="mt-1 text-[13px] text-muted line-through">{fullLabel(view.start, zone)}</p>
                  {view.movedTo ? (
                    <a href={`/book/manage/${view.movedTo.token}`} className="mt-4 inline-block text-[13px] font-medium underline">
                      See the new time: {fullLabel(view.movedTo.start, zone)}
                    </a>
                  ) : (
                    <a href={`/book/${view.slug}`} className="mt-4 inline-block text-[13px] font-medium underline">
                      Book a new time
                    </a>
                  )}
                </div>
              ) : moving ? (
                <>
                  <p className="text-[13px] text-muted">Pick a new time. Your current one stays booked until you confirm.</p>
                  <TimePicker slug={view.slug} zone={zone} daysAhead={view.daysAhead} selected={time} onPick={setTime} />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => (setMoving(false), setTime(null))}>
                      Keep my time
                    </Button>
                    <Button disabled={!time || busy} onClick={() => time && change({ action: "move", start: time })}>
                      {busy ? "Moving…" : time ? `Move to ${fullLabel(time, zone)}` : "Move"}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-center">
                    <CalendarCheck size={32} className="mx-auto text-success" />
                    <p className="mt-3 font-medium">See you then, {view.name}!</p>
                    <p className="mt-1 text-muted">{fullLabel(view.start, zone)}</p>
                    {view.meetUrl && (
                      <a href={view.meetUrl} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium underline">
                        <Video size={14} /> Google Meet link
                      </a>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                    <Button variant="ghost" onClick={() => setMoving(true)}>
                      Pick another time
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => window.confirm("Cancel this call?") && change({ action: "cancel" })}
                      className="text-danger"
                    >
                      Cancel the call
                    </Button>
                  </div>
                </>
              )}
              {error && <p className="text-center text-[13px] text-danger">{error}</p>}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
