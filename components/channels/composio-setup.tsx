"use client";

import { ExternalLink, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import type { ComposioAccount } from "@/lib/channels/composio";
import type { PublicChannels, PublicConnection } from "@/lib/channels/connect";
import { api, errorText, timeAgo } from "@/lib/client";
import { Step } from "./step";

// Connecting Instagram through Composio, for people who already connected it there. Three steps: Instagram in
// Composio, one key, a test message. The other way (your own Meta app) is in meta-drawer.tsx.

const ago = (iso: string) => (timeAgo(iso) === "now" ? "just now" : `${timeAgo(iso)} ago`);

export function ComposioSetup({ c, data, onData, onSwitch }: { c: PublicConnection | null; data: PublicChannels; onData: (d: PublicChannels) => void; onSwitch: () => void }) {
  const [replacing, setReplacing] = useState(false);
  const link = c?.composio;
  const showForm = !link || replacing || Boolean(c.error);
  return (
    <ol className="space-y-7">
      <Step n={1} title="Connect Instagram in Composio" state={link ? "done" : "now"}>
        {!link && (
          <p className="text-[13px] text-muted">
            Already done? Go to step 2. Your Instagram has to be a professional account (Business or Creator).{" "}
            <a href="https://dashboard.composio.dev" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-text underline">
              Open Composio <ExternalLink size={12} />
            </a>
          </p>
        )}
      </Step>

      <Step n={2} title={showForm ? "Paste your Composio key" : `Connected to ${c.name}`} state={showForm ? (c?.error ? "problem" : "now") : "done"}>
        {c?.error && <p className="text-[13px] text-danger">{c.error}</p>}
        {showForm ? (
          <KeyForm
            monthlyCalls={link?.monthlyCalls}
            onCancel={replacing ? () => setReplacing(false) : undefined}
            onSaved={(d) => {
              setReplacing(false);
              onData(d);
            }}
          />
        ) : (
          <Connected c={c} link={link} onData={onData} onReplace={() => setReplacing(true)} />
        )}
        {link && c.error && <Disconnect onData={onData} />}
      </Step>

      <Step n={3} title="Send a test message" state={c?.lastEventAt ? "done" : link ? "now" : "later"}>
        <p className="text-[13px] text-muted">
          Send your account a DM from another Instagram account{link ? ", then click Check now" : ""}. If the first reply doesn&apos;t go out, write once more from that account: Composio may have to switch replies on first.
        </p>
        {link && <CheckNow data={data} onData={onData} />}
        {c?.lastEventAt && link && <p className="text-[13px] text-ok">It works. Last message {ago(c.lastEventAt)}.</p>}
      </Step>

      <li className="space-y-2 rounded-lg bg-panel px-4 py-3 text-[13px] text-muted">
        <h3 className="font-medium text-text">What&apos;s different from your own Meta app</h3>
        <ul className="list-disc space-y-1 pl-4">
          <li>Composio doesn&apos;t report new messages, so this app looks for them. The first answer takes a few minutes, not seconds.</li>
          <li>Direct messages, story replies and story mentions work. Comments don&apos;t, so automations that start from a comment won&apos;t run.</li>
          <li>Buttons are sent as a list people answer by typing.</li>
        </ul>
        <button type="button" onClick={onSwitch} className="font-medium text-text underline underline-offset-2">
          Use my own Meta app instead
        </button>
      </li>
    </ol>
  );
}

function KeyForm({ monthlyCalls, onCancel, onSaved }: { monthlyCalls?: number; onCancel?: () => void; onSaved: (d: PublicChannels) => void }) {
  const [key, setKey] = useState("");
  const [accounts, setAccounts] = useState<ComposioAccount[] | null>(null);
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setProblem(null);
        try {
          const { choose, ...d } = await api<PublicChannels & { choose?: ComposioAccount[] }>("/api/channels", { method: "POST", json: { channel: "instagram", via: "composio", composioKey: key, account, monthlyCalls } });
          if (choose) {
            setAccounts(choose);
            setAccount(choose[0].id);
          } else onSaved(d);
        } catch (err) {
          setProblem(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Consumer key" htmlFor="composio-key" hint="In Composio, open the page where you set up AI clients and copy your consumer API key. Not a developer key that starts with “ak_” or “uak_”.">
        <Input
          id="composio-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
            setAccounts(null);
            setAccount("");
          }}
        />
      </Field>
      {accounts && (
        <Field label="Which Instagram account?" htmlFor="composio-account">
          <Select id="composio-account" value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {problem && (
        <p role="alert" className="text-[13px] text-danger">
          {problem}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy || !key.trim()}>
          {busy && <LoaderCircle size={14} className="animate-spin" />}
          {busy ? "Checking with Composio…" : "Connect"}
        </Button>
      </div>
      <p className="text-xs text-muted">The key stays on this server and is never shown again. It opens every app in your Composio account; this app only uses it for Instagram messages.</p>
    </form>
  );
}

function Connected({ c, link, onData, onReplace }: { c: PublicConnection; link: NonNullable<PublicConnection["composio"]>; onData: (d: PublicChannels) => void; onReplace: () => void }) {
  const [calls, setCalls] = useState(String(link.monthlyCalls));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <p className="text-[13px] text-muted">
        Key {c.tokenHint}. Looks for new messages about every {link.quietMinutes === 1 ? "minute" : `${link.quietMinutes} minutes`}, and more often while someone is chatting. {link.callsToday} {link.callsToday === 1 ? "call" : "calls"} used today.
      </p>
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            const d = await api<PublicChannels>("/api/channels", { method: "POST", json: { channel: "instagram", action: "pace", monthlyCalls: Number(calls) } });
            setCalls(String(d.instagram?.composio?.monthlyCalls ?? calls));
            onData(d);
          } catch (err) {
            setProblem(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Composio calls a month this may use" htmlFor="composio-calls" hint="Composio's free plan stops at 10,000 a month, shared with everything else you use it for. More calls here means faster answers.">
          <div className="flex gap-2">
            <Input id="composio-calls" type="number" min={1000} max={1000000} step={500} className="w-32" value={calls} onChange={(e) => setCalls(e.target.value)} />
            {Number(calls) !== link.monthlyCalls && (
              <Button type="submit" variant="secondary" disabled={busy || !Number(calls)}>
                {busy ? "Saving…" : "Save"}
              </Button>
            )}
          </div>
        </Field>
        {problem && (
          <p role="alert" className="text-[13px] text-danger">
            {problem}
          </p>
        )}
      </form>
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" onClick={onReplace}>
          Replace key
        </Button>
        <Disconnect onData={onData} />
      </div>
    </>
  );
}

function Disconnect({ onData }: { onData: (d: PublicChannels) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <Button
        size="sm"
        variant="danger"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm("Disconnect Instagram? New messages stop arriving here. Your chats stay, and so does the connection in Composio.")) return;
          setBusy(true);
          try {
            onData(await api<PublicChannels>("/api/channels?channel=instagram", { method: "DELETE" }));
          } catch (err) {
            setProblem(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        Disconnect
      </Button>
      {problem && <p className="text-[13px] text-danger">{problem}</p>}
    </>
  );
}

function CheckNow({ data, onData }: { data: PublicChannels; onData: (d: PublicChannels) => void }) {
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const okAt = data.instagram?.composio?.okAt;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-live="polite">
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFound(null);
          setProblem(null);
          try {
            const { found, ...d } = await api<PublicChannels & { found: number }>("/api/channels", { method: "POST", json: { channel: "instagram", action: "check" } });
            setFound(found);
            onData(d);
          } catch (err) {
            setProblem(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy && <LoaderCircle size={14} className="animate-spin" />}
        {busy ? "Checking…" : "Check now"}
      </Button>
      <p className="min-w-0 flex-1 text-[13px] text-muted">
        {problem ? (
          <span className="text-danger">{problem}</span>
        ) : found ? (
          <>
            Found something new.{" "}
            <Link href="/" className="font-medium text-text underline underline-offset-2">
              Open the Inbox
            </Link>
          </>
        ) : found === 0 ? (
          "Nothing new since the last look."
        ) : okAt ? (
          `Last look ${ago(okAt)}.`
        ) : null}
      </p>
    </div>
  );
}
