"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SetupChecklist } from "@/components/setup-checklist";
import { Button, Card, PageHeader } from "@/components/ui";
import { api, errorText } from "@/lib/client";

/** Get started: the setup checklist, plus "Start fresh" to clear the sample chats. */
export default function StartPage() {
  const router = useRouter();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function startFresh() {
    if (!window.confirm("Remove all chats, contacts and bookings? Your agents, automations, settings and AI keys stay. A backup copy is saved first.")) return;
    setBusy(true);
    try {
      const r = await api<{ backup: string }>("/api/setup", { method: "POST", json: { action: "start-fresh" } });
      setNote({ ok: true, text: `Done. A backup was saved as ${r.backup}.` });
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <PageHeader title="Get started" description="A few steps and your agents are answering real customers. Each step ticks itself off when it's done." />
      <div className="space-y-6">
        <SetupChecklist />

        <Card
          title="Start fresh"
          description="The app comes with sample chats and contacts so you can look around. Remove them when you're ready for real customers."
          actions={
            <Button variant="ghost" onClick={startFresh} disabled={busy}>
              {busy ? "Clearing…" : "Remove sample chats"}
            </Button>
          }
        >
          {note ? <p className={`text-[13px] ${note.ok ? "text-muted" : "text-danger"}`}>{note.text}</p> : undefined}
        </Card>

        <p className="text-center text-[13px] text-muted">
          All set?{" "}
          <button
            className="font-medium underline hover:text-text"
            onClick={async () => {
              await api("/api/setup", { method: "POST", json: { action: "dismiss" } });
              router.push("/");
            }}
          >
            Hide this guide
          </button>{" "}
          (you can find it again in Settings).
        </p>
      </div>
    </div>
  );
}
