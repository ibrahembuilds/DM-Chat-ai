"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { GmailLogo } from "@/components/logos";
import { Button, Card, Field, Input, Select, Switch, cx } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import type { PublicEmail } from "@/lib/email/public";
import type { EmailProvider } from "@/lib/types";

const PROVIDERS: { id: EmailProvider; label: string; blurb: string }[] = [
  { id: "gmail", label: "Gmail", blurb: "Your connected Google account. About 500 emails a day." },
  { id: "resend", label: "Resend", blurb: "Easy email service. Great for bigger lists." },
  { id: "brevo", label: "Brevo", blurb: "Email service with a free plan (300 a day)." },
  { id: "smtp", label: "SMTP", blurb: "Any other email server (Mailgun, Outlook, your host…)." },
];

/** Settings → Email: which service sends emails, the sender, and the footer address. */
export function EmailSettings() {
  const [e, setE] = useState<PublicEmail | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [testTo, setTestTo] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<PublicEmail>("/api/email").then((x) => {
      setE(x);
      setTestTo(x.gmailAddress ?? "");
    });
  }, []);
  if (!e) return <Card title="Email">Loading…</Card>;

  const v = <K extends keyof PublicEmail>(k: K) => (k in draft ? draft[k] : e[k]) as PublicEmail[K];
  const set = (patch: Record<string, unknown>) => setDraft((d) => ({ ...d, ...patch }));
  const provider = v("provider");
  const smtp = { ...e.smtp, ...(draft.smtp as object) };

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      setE(await api<PublicEmail>("/api/email", { method: "PUT", json: draft }));
      setDraft({});
      setNote({ ok: true, text: "Saved." });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    setBusy(true);
    setNote(null);
    try {
      if (Object.keys(draft).length) setE(await api<PublicEmail>("/api/email", { method: "PUT", json: draft }));
      setDraft({});
      await api("/api/email/test", { method: "POST", json: { to: testTo } });
      setNote({ ok: true, text: `Test email sent to ${testTo}. Check your inbox (and spam).` });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Email" description="Which service sends your emails: replies, booking emails, campaigns and sequences.">
      <div id="email" className="scroll-mt-6 space-y-5">
        <div className="grid gap-2 sm:grid-cols-2">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              aria-pressed={provider === p.id}
              onClick={() => set({ provider: p.id })}
              className={cx("rounded-lg border p-3 text-left transition", provider === p.id ? "border-text bg-hover" : "border-line hover:border-line-strong")}
            >
              <span className="flex items-center gap-2 text-[13px] font-medium">
                {p.id === "gmail" && <GmailLogo size={14} />}
                {p.label}
              </span>
              <span className="mt-0.5 block text-xs text-muted">{p.blurb}</span>
            </button>
          ))}
        </div>

        {provider === "gmail" &&
          (e.gmailConnected ? (
            <p className="text-[13px] text-muted">Emails go out from {e.gmailAddress}.</p>
          ) : (
            <p className="text-[13px] text-warn">
              Google isn&rsquo;t connected yet.{" "}
              <Link href="/settings#google" className="font-medium underline">
                Connect Google
              </Link>
            </p>
          ))}

        {provider !== "gmail" && (
          <Field label="Send from" htmlFor="em-from" hint="An address on a domain you've verified with your email service.">
            <Input id="em-from" type="email" value={v("fromEmail")} onChange={(x) => set({ fromEmail: x.target.value })} placeholder="hello@yourbusiness.com" />
          </Field>
        )}
        {provider === "resend" && (
          <Field label="Resend API key" htmlFor="em-rk" hint={<a href="https://resend.com/api-keys" target="_blank" rel="noreferrer" className="underline">Get a key</a>}>
            <Input id="em-rk" type="password" autoComplete="off" placeholder={e.hasResendKey ? "Saved. Paste a new one to replace it." : "re_…"} onChange={(x) => set({ resendKey: x.target.value })} />
          </Field>
        )}
        {provider === "brevo" && (
          <Field label="Brevo API key" htmlFor="em-bk" hint={<a href="https://app.brevo.com/settings/keys/api" target="_blank" rel="noreferrer" className="underline">Get a key</a>}>
            <Input id="em-bk" type="password" autoComplete="off" placeholder={e.hasBrevoKey ? "Saved. Paste a new one to replace it." : "xkeysib-…"} onChange={(x) => set({ brevoKey: x.target.value })} />
          </Field>
        )}
        {provider === "smtp" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Server" htmlFor="em-host">
              <Input id="em-host" value={smtp.host} onChange={(x) => set({ smtp: { ...(draft.smtp as object), host: x.target.value } })} placeholder="smtp.example.com" />
            </Field>
            <Field label="Port" htmlFor="em-port">
              <Select id="em-port" value={smtp.port} onChange={(x) => set({ smtp: { ...(draft.smtp as object), port: Number(x.target.value), secure: x.target.value === "465" } })}>
                <option value={587}>587 (recommended)</option>
                <option value={465}>465 (SSL)</option>
                <option value={25}>25</option>
              </Select>
            </Field>
            <Field label="Username" htmlFor="em-user">
              <Input id="em-user" value={smtp.user} onChange={(x) => set({ smtp: { ...(draft.smtp as object), user: x.target.value } })} />
            </Field>
            <Field label="Password" htmlFor="em-pass">
              <Input id="em-pass" type="password" autoComplete="off" placeholder={e.hasSmtpPass ? "Saved" : ""} onChange={(x) => set({ smtp: { ...(draft.smtp as object), pass: x.target.value } })} />
            </Field>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Sender name" htmlFor="em-name">
            <Input id="em-name" value={v("fromName")} onChange={(x) => set({ fromName: x.target.value })} placeholder="Your business name" />
          </Field>
          <Field label="Replies go to" htmlFor="em-reply" hint="Optional.">
            <Input id="em-reply" type="email" value={v("replyTo")} onChange={(x) => set({ replyTo: x.target.value })} />
          </Field>
        </div>
        <Field label="Your business address" htmlFor="em-addr" hint="Shown at the bottom of newsletters. Anti-spam laws require it.">
          <Input id="em-addr" value={v("address")} onChange={(x) => set({ address: x.target.value })} placeholder="Street, city, country" />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-4 text-[13px]">
          <label className="flex items-center gap-3">
            <Switch label="Count opens and clicks" checked={v("tracking")} onChange={(tracking) => set({ tracking })} />
            Count opens and clicks
          </label>
          <label className="flex items-center gap-2">
            Up to
            <Input type="number" min={1} className="h-8 w-24" value={v("dailyLimit")} onChange={(x) => set({ dailyLimit: Number(x.target.value) })} />
            newsletter emails a day
          </label>
        </div>

        {note && (
          <p className={cx("flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]", note.ok ? "bg-subtle" : "bg-danger-soft text-danger")}>
            {note.ok ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-success" /> : <CircleAlert size={15} className="mt-0.5 shrink-0" />}
            {note.text}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Input aria-label="Send a test to" type="email" value={testTo} onChange={(x) => setTestTo(x.target.value)} placeholder="you@example.com" className="h-9 w-56" />
          <Button variant="ghost" onClick={test} disabled={busy || !testTo}>
            Send test email
          </Button>
          <Button onClick={save} disabled={busy || !Object.keys(draft).length}>
            Save
          </Button>
        </div>
      </div>
    </Card>
  );
}
