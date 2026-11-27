"use client";

import { ExternalLink, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { api, errorText, usePoll } from "@/lib/client";
import type { EmailTemplate, Sequence, Step } from "@/lib/types";

type GoogleStep = Extract<Step, { type: "gmail" | "book" | "sheet" | "event" }>;

const label = "mb-1.5 block text-[13px] font-medium";
const Placeholders = () => (
  <p className="text-xs text-muted">
    Use <code>{"{name}"}</code>, <code>{"{email}"}</code>, <code>{"{phone}"}</code> or any saved answer, like <code>{"{goal}"}</code>.
  </p>
);
const NeedsGoogle = () => (
  <p className="text-xs text-muted">
    Uses your Google account.{" "}
    <Link href="/settings#google" className="underline">
      Connect it in Settings
    </Link>{" "}
    if you haven&rsquo;t. Test runs never send anything.
  </p>
);

/** Panel fields for the Google steps on the automation canvas. */
export function GoogleStepFields({ step, onChange }: { step: GoogleStep; onChange: (p: Partial<Step>) => void }) {
  switch (step.type) {
    case "gmail":
      return <EmailFields step={step} onChange={onChange} />;
    case "book":
      return (
        <>
          <div>
            <label className={label} htmlFor="g-q">
              Message with the times
            </label>
            <Textarea id="g-q" rows={3} value={step.question} onChange={(e) => onChange({ question: e.target.value })} />
          </div>
          <p className="text-xs text-muted">
            Offers 3 free times from your calendar as buttons. If we don&rsquo;t have their email yet, it asks for it, then books the call with a Google Meet link.{" "}
            <b>Booked</b> continues when it&rsquo;s booked; <b>Anything else</b> when they write something else or nothing is free. Hours and call length are in{" "}
            <Link href="/settings#booking" className="underline">
              Settings → Booking
            </Link>
            .
          </p>
        </>
      );
    case "sheet":
      return <SheetFields step={step} onChange={onChange} />;
    case "event":
      return (
        <>
          <div>
            <label className={label} htmlFor="g-title">
              Event title
            </label>
            <Input id="g-title" value={step.title} onChange={(e) => onChange({ title: e.target.value })} />
          </div>
          <div>
            <span className={label}>Starts in</span>
            <div className="flex gap-2">
              <Input aria-label="Amount" type="number" min={0} className="w-24" value={step.amount} onChange={(e) => onChange({ amount: Math.max(0, Number(e.target.value) || 0) })} />
              <Select aria-label="Unit" value={step.unit} onChange={(e) => onChange({ unit: e.target.value as "minutes" | "hours" | "days" })}>
                <option value="minutes">minutes</option>
                <option value="hours">hours</option>
                <option value="days">days</option>
              </Select>
            </div>
          </div>
          <div>
            <label className={label} htmlFor="g-len">
              Length
            </label>
            <Select id="g-len" value={step.lengthMin} onChange={(e) => onChange({ lengthMin: Number(e.target.value) })}>
              {[5, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </Select>
          </div>
          <p className="text-xs text-muted">Goes on your own calendar as a reminder for you, with a link to the chat. The customer isn&rsquo;t invited.</p>
          <Placeholders />
          <NeedsGoogle />
        </>
      );
  }
}

function SheetFields({ step, onChange }: { step: Extract<Step, { type: "sheet" }>; onChange: (p: Partial<Step>) => void }) {
  const [title, setTitle] = useState(step.title || "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setProblem(null);
    try {
      const s = await api<{ id: string; url: string; title: string }>("/api/google/sheets", { method: "POST", json: { title } });
      onChange({ sheetId: s.id, sheetUrl: s.url, title: s.title });
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {step.sheetId ? (
        <div className="rounded-lg border border-line p-3 text-[13px]">
          <p className="font-medium">{step.title || "Your sheet"}</p>
          <a href={step.sheetUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-muted hover:text-text hover:underline">
            Open in Google Sheets <ExternalLink size={12} />
          </a>
        </div>
      ) : (
        <div className="space-y-2">
          <label className={label} htmlFor="g-sheet">
            Sheet name
          </label>
          <Input id="g-sheet" value={title} placeholder="e.g. Instagram leads" onChange={(e) => setTitle(e.target.value)} />
          <Button onClick={create} disabled={busy} className="w-full">
            {busy ? <LoaderCircle size={14} className="animate-spin" /> : null} Create sheet in my Google Drive
          </Button>
          {problem && <p className="text-xs text-danger">{problem}</p>}
        </div>
      )}
      <p className="text-xs text-muted">
        Each contact who reaches this step adds a row: date, name, email, phone, channel, handle, tags, stage and their other answers. The app can only open the sheets
        it creates.
      </p>
      {step.sheetId && (
        <button onClick={() => onChange({ sheetId: "", sheetUrl: "" })} className="text-xs text-muted underline hover:text-text">
          Use a new sheet instead
        </button>
      )}
      <NeedsGoogle />
    </>
  );
}

function EmailFields({ step, onChange }: { step: Extract<Step, { type: "gmail" }>; onChange: (p: Partial<Step>) => void }) {
  const { data: templates } = usePoll<EmailTemplate[]>("/api/email/templates", 60000);
  return (
    <>
      <div>
        <label className={label} htmlFor="g-to">
          Send to
        </label>
        <Select id="g-to" value={step.to} onChange={(e) => onChange({ to: e.target.value as "contact" | "me" })}>
          <option value="contact">The contact (needs their email)</option>
          <option value="me">Me</option>
        </Select>
      </div>
      <div>
        <label className={label} htmlFor="g-tpl">
          Email
        </label>
        <Select id="g-tpl" value={step.templateId ?? ""} onChange={(e) => onChange({ templateId: e.target.value || undefined })}>
          <option value="">Write it here</option>
          {(templates ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              Template: {t.name}
            </option>
          ))}
        </Select>
        <p className="mt-1.5 text-xs text-muted">
          Make designed emails in{" "}
          <Link href="/email" className="underline">
            Email → Templates
          </Link>
          .
        </p>
      </div>
      {!step.templateId && (
        <>
          <div>
            <label className={label} htmlFor="g-sub">
              Subject
            </label>
            <Input id="g-sub" value={step.subject} onChange={(e) => onChange({ subject: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="g-body">
              Message
            </label>
            <Textarea id="g-body" rows={7} value={step.body} onChange={(e) => onChange({ body: e.target.value })} />
          </div>
          <Placeholders />
        </>
      )}
      <p className="text-xs text-muted">
        Sent with the email service in{" "}
        <Link href="/settings#email" className="underline">
          Settings → Email
        </Link>
        . Test runs never send anything.
      </p>
    </>
  );
}

/** "Add to sequence": pick which email sequence they join. */
export function SequenceFields({ step, onChange }: { step: Extract<Step, { type: "sequence" }>; onChange: (p: Partial<Step>) => void }) {
  const { data: sequences } = usePoll<Sequence[]>("/api/email/sequences", 60000);
  return (
    <>
      <div>
        <label className={label} htmlFor="g-seq">
          Sequence
        </label>
        <Select id="g-seq" value={step.sequenceId} onChange={(e) => onChange({ sequenceId: e.target.value })}>
          <option value="">Pick a sequence…</option>
          {(sequences ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.enabled ? "" : " (off)"}
            </option>
          ))}
        </Select>
      </div>
      <p className="text-xs text-muted">
        They start getting its emails if they have an email address and haven&rsquo;t unsubscribed. Make sequences in{" "}
        <Link href="/email" className="underline">
          Email → Sequences
        </Link>
        . Test runs don&rsquo;t add anyone.
      </p>
    </>
  );
}
