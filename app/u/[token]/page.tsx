"use client";

import { MailX } from "lucide-react";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui";

/** The page behind "Unsubscribe" in bulk emails. */
export default function UnsubscribePage() {
  return (
    <Suspense>
      <Unsubscribe />
    </Suspense>
  );
}

function Unsubscribe() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<{ business: string; email: string; unsubscribed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/u/${token}`).then(async (r) => {
      const d = await r.json();
      if (r.ok) setInfo(d);
      else setError(d.error);
    });
  }, [token]);

  async function confirm() {
    setBusy(true);
    const r = await fetch(`/api/u/${token}`, { method: "POST" });
    setBusy(false);
    if (r.ok) setInfo((i) => i && { ...i, unsubscribed: true });
    else setError("Something went wrong. Try again.");
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-panel px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-bg p-8 text-center shadow-soft">
        <MailX size={32} className="mx-auto text-muted" />
        {error ? (
          <p className="mt-4 text-muted">{error}</p>
        ) : !info ? (
          <p className="mt-4 text-faint">Loading…</p>
        ) : info.unsubscribed ? (
          <>
            <h1 className="mt-4 text-lg font-semibold">You&rsquo;re unsubscribed</h1>
            <p className="mt-1 text-[13px] text-muted">
              {info.business} won&rsquo;t send newsletters to {info.email} any more. You&rsquo;ll still get replies to messages you send them.
            </p>
          </>
        ) : (
          <>
            <h1 className="mt-4 text-lg font-semibold">Unsubscribe from {info.business}?</h1>
            <p className="mt-1 text-[13px] text-muted">You won&rsquo;t get their newsletters at {info.email} any more.</p>
            <Button className="mt-5 w-full" onClick={confirm} disabled={busy}>
              {busy ? "Unsubscribing…" : "Unsubscribe"}
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
