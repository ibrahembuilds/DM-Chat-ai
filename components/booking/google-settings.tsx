"use client";

import { CircleAlert, CircleCheck, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { GoogleLogo } from "@/components/logos";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { api, errorText } from "@/lib/client";

type Status = { clientId: string; hasSecret: boolean; connected: boolean; canSheets: boolean; canReadMail: boolean; email: string | null; calendarId: string; error: string | null; redirectUri: string };

const RESULT: Record<string, string> = {
  connected: "Google is connected.",
  cancelled: "You cancelled on Google's page. Nothing changed.",
  missing: "Add your Client ID and secret first.",
};

/** Settings → Google: a guided, one-time setup with the owner's own Google Cloud app. */
export function GoogleSettings() {
  const [s, setS] = useState<Status | null>(null);
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [calendars, setCalendars] = useState<{ id: string; name: string; primary: boolean }[] | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Coming back from Google: show what happened, then tidy the address bar.
    const q = new URLSearchParams(window.location.search);
    const g = q.get("google");
    if (g) window.history.replaceState(null, "", "/settings#google");
    api<Status>("/api/google").then((st) => {
      setS(st);
      setClientId(st.clientId);
      if (g) setNote({ ok: g === "connected", text: q.get("message") ?? RESULT[g] ?? "Couldn't connect to Google. Check the steps and try again." });
    });
  }, []);

  useEffect(() => {
    if (s?.connected) api<{ id: string; name: string; primary: boolean }[]>("/api/google/calendars").then(setCalendars, () => setCalendars([]));
  }, [s?.connected]);

  if (!s) return <Card title="Google Calendar and Gmail">Loading…</Card>;

  async function save(patch: Partial<{ clientId: string; clientSecret: string; calendarId: string }>) {
    setBusy(true);
    try {
      setS(await api<Status>("/api/google", { method: "PUT", json: patch }));
      setSecret("");
      setNote(null);
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  const ready = Boolean(s.clientId && s.hasSecret);

  return (
    <Card
      title="Google Calendar and Gmail"
      description="Agents book calls on your calendar with a Google Meet link, and confirmations and reminders go out from your Gmail."
    >
      <div id="google" className="scroll-mt-6 space-y-5">
        {note && (
          <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-[13px] ${note.ok ? "bg-subtle" : "bg-danger-soft text-danger"}`}>
            {note.ok ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-success" /> : <CircleAlert size={15} className="mt-0.5 shrink-0" />}
            {note.text}
          </p>
        )}

        {s.connected ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-panel">
                <GoogleLogo size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">Connected</p>
                <p className="truncate text-[13px] text-muted">{s.email}</p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  if (!window.confirm("Disconnect Google? Agents go back to sharing your booking link, and emails stop.")) return;
                  setS(await api<Status>("/api/google", { method: "DELETE" }));
                }}
              >
                Disconnect
              </Button>
            </div>
            {(!s.canSheets || !s.canReadMail) && (
              <p className="rounded-lg bg-subtle px-3 py-2 text-[13px]">
                New features need one more permission:{" "}
                {[!s.canReadMail && "reading your inbox (customer emails in the Inbox)", !s.canSheets && "Google Sheets in automations"].filter(Boolean).join(" and ")}.{" "}
                {!s.canSheets && (
                  <>
                    Turn on the{" "}
                    <a href="https://console.cloud.google.com/apis/library/sheets.googleapis.com" target="_blank" rel="noreferrer" className="font-medium underline">
                      Google Sheets API
                    </a>
                    , then{" "}
                  </>
                )}
                <a href="/api/google/connect" className="font-medium underline">
                  reconnect Google
                </a>
                .
              </p>
            )}
            <Field label="Calendar to book into" htmlFor="g-cal" hint="Free times are read from this calendar, and calls are added to it.">
              <Select id="g-cal" value={s.calendarId} onChange={(e) => save({ calendarId: e.target.value })} disabled={!calendars}>
                {s.calendarId === "primary" && <option value="primary">Main calendar</option>}
                {(calendars ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.primary ? " (main)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        ) : s.error ? (
          <div className="space-y-3">
            <p className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">
              <CircleAlert size={15} className="mt-0.5 shrink-0" /> {s.error}
            </p>
            <a href="/api/google/connect" className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-text">
              <GoogleLogo size={16} /> Reconnect Google
            </a>
          </div>
        ) : (
          <>
            <ol className="space-y-3 text-[13px]">
              <Step n={1}>
                Open{" "}
                <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer" className="font-medium underline">
                  Google Cloud
                </a>{" "}
                and create a project. Any name works, e.g. &ldquo;My DM AI CHAT&rdquo;.
              </Step>
              <Step n={2}>
                Turn on the{" "}
                <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noreferrer" className="font-medium underline">
                  Google Calendar API
                </a>
                , the{" "}
                <a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer" className="font-medium underline">
                  Gmail API
                </a>{" "}
                and the{" "}
                <a href="https://console.cloud.google.com/apis/library/sheets.googleapis.com" target="_blank" rel="noreferrer" className="font-medium underline">
                  Google Sheets API
                </a>
                .
              </Step>
              <Step n={3}>
                In{" "}
                <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer" className="font-medium underline">
                  Google Auth Platform
                </a>
                , set it up as <b>External</b>, then under <b>Audience</b> click <b>Publish app</b>. (Left in testing, Google logs you out every 7 days.)
              </Step>
              <Step n={4}>
                Under <b>Clients</b>, create a <b>Web application</b> client and add this <b>Authorized redirect URI</b>:
                <CopyBox text={s.redirectUri} />
              </Step>
              <Step n={5}>Paste the Client ID and Client secret here, save, and click Connect Google.</Step>
            </ol>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Client ID" htmlFor="g-id">
                <Input id="g-id" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" />
              </Field>
              <Field label="Client secret" htmlFor="g-secret">
                <Input
                  id="g-secret"
                  type="password"
                  autoComplete="off"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={s.hasSecret ? "Saved. Paste a new one to replace it." : "GOCSPX-…"}
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="ghost" onClick={() => save({ clientId: clientId.trim(), ...(secret.trim() ? { clientSecret: secret.trim() } : {}) })} disabled={busy || (!secret && clientId === s.clientId)}>
                Save
              </Button>
              <a
                href={ready ? "/api/google/connect" : undefined}
                aria-disabled={!ready}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium ${ready ? "bg-primary text-primary-text" : "pointer-events-none bg-subtle text-faint"}`}
              >
                <GoogleLogo size={16} /> Connect Google
              </a>
            </div>
            <p className="text-xs text-muted">
              Google will warn that the app isn&rsquo;t verified. That&rsquo;s expected: it&rsquo;s your own app. Click <b>Advanced</b>, then <b>Go to</b> your app. Your keys stay on your
              server.
            </p>
          </>
        )}
      </div>
    </Card>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-subtle text-[11px] font-semibold text-muted">{n}</span>
      <div className="min-w-0 flex-1 leading-relaxed">{children}</div>
    </li>
  );
}

export function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2">
      <code className="min-w-0 flex-1 truncate text-xs">{text}</code>
      <button
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted hover:text-text"
      >
        {copied ? "Copied" : <><Copy size={13} /> Copy</>}
      </button>
    </div>
  );
}
