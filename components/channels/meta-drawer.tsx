"use client";

import { ChevronRight, CircleAlert, ExternalLink, LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ChannelBadge } from "@/components/logos";
import { Button, CopyLine, Drawer, Field, Input, cx } from "@/components/ui";
import type { PublicChannels, PublicConnection } from "@/lib/channels/connect";
import { api, errorText, timeAgo } from "@/lib/client";
import { CHANNEL_LABEL, type MetaChannel } from "@/lib/types";
import { ComposioSetup } from "./composio-setup";
import { Step } from "./step";

// Connecting Instagram, Messenger or WhatsApp with the owner's own Meta app, in the order Meta wants it: keys first, then the webhook, then a test.
// Instagram can also go through Composio (composio-setup.tsx). Menu names are the ones in Meta's own docs (developers.facebook.com, Graph API v27).

type Tone = "ok" | "warn" | "danger" | "off";

/** One line about where a connection stands. Only says "Live" once a real message has arrived. */
export function metaStatus(c: PublicConnection | null, data: Pick<PublicChannels, "verifiedAt" | "reachable">): { tone: Tone; text: string } {
  if (!c) return { tone: "off", text: "Not connected" };
  if (c.error) return { tone: "danger", text: c.composio ? "Needs your attention" : "Needs a new token" };
  if (c.lastEventAt) return { tone: "ok", text: `Live · last message ${timeAgo(c.lastEventAt) === "now" ? "just now" : `${timeAgo(c.lastEventAt)} ago`}` };
  if (c.composio) return { tone: "warn", text: "Connected. Waiting for the first message" };
  if (!data.reachable) return { tone: "warn", text: "Connected, but Meta can't reach this app yet" };
  if (!c.subscribed || !data.verifiedAt) return { tone: "warn", text: "One step left: the webhook" };
  return { tone: "warn", text: "Waiting for the first message" };
}

export const TONE: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", danger: "text-danger", off: "text-faint" };

type FieldId = "accessToken" | "appSecret" | "instagramSecret" | "phoneNumberId" | "businessId";
interface Guide {
  before: ReactNode;
  fields: { id: FieldId; label: string; hint: ReactNode; secret?: boolean; optional?: boolean }[];
  /** Where the webhook form is, and what to tick there. */
  webhookAt: string;
  events: string[];
  test: string;
}

const APP_SECRET = { id: "appSecret" as const, label: "App secret", hint: "App settings → Basic → App secret → Show.", secret: true };

const GUIDE: Record<MetaChannel, Guide> = {
  instagram: {
    before: "You need an Instagram professional account (Business or Creator) and a Meta app with Instagram added.",
    fields: [
      { id: "accessToken", label: "Access token", hint: "Instagram → API setup with Instagram login → Generate token, next to your account. It lasts 60 days and this app renews it for you.", secret: true },
      APP_SECRET,
      { id: "instagramSecret", label: "Instagram app secret", hint: "Same page, step 3: Set up Instagram business login → Business login settings. Add it so messages signed with either secret are accepted.", secret: true, optional: true },
    ],
    webhookAt: "Instagram → API setup with Instagram login → Configure webhooks",
    events: ["messages", "messaging_postbacks", "comments"],
    test: "Send your account a DM from another Instagram account.",
  },
  messenger: {
    before: "You need a Facebook Page you manage and a Meta app with Messenger added.",
    fields: [
      { id: "accessToken", label: "Page access token", hint: "Messenger → Settings → generate a token for your Page.", secret: true },
      APP_SECRET,
    ],
    webhookAt: "Messenger → Settings → Webhooks",
    events: ["messages", "messaging_postbacks", "message_echoes", "feed"],
    test: "Send your Page a message from another Facebook account.",
  },
  whatsapp: {
    before: "You need a Meta app with the “Connect with customers through WhatsApp” use case and a phone number in it (Meta gives you a test number).",
    fields: [
      { id: "phoneNumberId", label: "Phone number ID", hint: "WhatsApp → API Setup. A long number, not the phone number itself." },
      { id: "businessId", label: "WhatsApp Business Account ID", hint: "Same page. Meta also calls it the Messaging account ID." },
      {
        id: "accessToken",
        label: "Access token",
        hint: "Use a system user token: Business Settings → System users → Generate token, with whatsapp_business_messaging and whatsapp_business_management. The token on the API Setup page is temporary and stops working quickly.",
        secret: true,
      },
      APP_SECRET,
    ],
    webhookAt: "WhatsApp → Configuration",
    events: ["messages"],
    test: "Send your WhatsApp number a message from another phone.",
  },
};

type Way = "composio" | "meta";

export function MetaDrawer({ channel, data, onData, onClose }: { channel: MetaChannel; data: PublicChannels; onData: (d: PublicChannels) => void; onClose: () => void }) {
  const c = data[channel];
  const label = CHANNEL_LABEL[channel];
  const status = metaStatus(c, data);
  // Instagram can be connected in two ways. The others always need a Meta app.
  const [picked, setPicked] = useState<Way | null>(null);
  const way: Way | null = picked ?? (c?.composio ? "composio" : c || channel !== "instagram" ? "meta" : null);
  const intro = way === null ? "Two ways to do it." : way === "composio" ? "Three steps, with the Instagram you connected in Composio." : "Four steps. You need a Meta app for this.";

  return (
    <Drawer title={c ? label : `Connect ${label}`} description={<span className={cx(c && TONE[status.tone])}>{c ? `${c.name} · ${status.text}` : intro}</span>} icon={<ChannelBadge channel={channel} size={36} />} onClose={onClose}>
      {way === null ? (
        <PickWay onPick={setPicked} />
      ) : way === "composio" ? (
        <ComposioSetup c={c?.composio ? c : null} data={data} onData={onData} onSwitch={() => setPicked("meta")} />
      ) : (
        <>
          <MetaSetup channel={channel} c={c?.composio ? null : c} data={data} onData={onData} />
          {channel === "instagram" && (
            <button type="button" onClick={() => setPicked("composio")} className="mt-7 text-[13px] font-medium underline underline-offset-2">
              Connect through Composio instead
            </button>
          )}
        </>
      )}
    </Drawer>
  );
}

function PickWay({ onPick }: { onPick: (w: Way) => void }) {
  const ways: { id: Way; title: string; text: string }[] = [
    { id: "composio", title: "Through Composio", text: "Best if Instagram is already connected in your Composio account. Paste one key and you're done. Answers take a few minutes, and comments don't work." },
    { id: "meta", title: "With your own Meta app", text: "Answers within seconds, and comments and buttons work too. Takes longer to set up: you create an app at Meta and publish it." },
  ];
  return (
    <ul className="space-y-3">
      {ways.map((w) => (
        <li key={w.id}>
          <button type="button" onClick={() => onPick(w.id)} className="flex w-full items-center gap-3 rounded-xl border border-line-strong p-4 text-left hover:bg-hover">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{w.title}</span>
              <span className="mt-1 block text-[13px] text-muted">{w.text}</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-muted" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function MetaSetup({ channel, c, data, onData }: { channel: MetaChannel; c: PublicConnection | null; data: PublicChannels; onData: (d: PublicChannels) => void }) {
  const guide = GUIDE[channel];
  const [replacing, setReplacing] = useState(false);
  const showForm = !c || replacing || Boolean(c.error);
  return (
    <ol className="space-y-7">
      <Step n={1} title={showForm ? "Paste the keys from your Meta app" : `Connected to ${c!.name}`} state={showForm ? (c?.error ? "problem" : "now") : "done"}>
        {c?.error && <p className="text-[13px] text-danger">{c.error} Paste a new one below.</p>}
        {showForm ? (
          <>
            <p className="text-[13px] text-muted">
              {guide.before}{" "}
              <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-text underline">
                Open your Meta apps <ExternalLink size={12} />
              </a>
            </p>
            <KeysForm
              channel={channel}
              guide={guide}
              onCancel={replacing ? () => setReplacing(false) : undefined}
              onSaved={(d) => {
                setReplacing(false);
                onData(d);
              }}
            />
          </>
        ) : (
          <Connected channel={channel} c={c!} onData={onData} onReplace={() => setReplacing(true)} />
        )}
      </Step>

      <Step n={2} title="Tell Meta where to send messages" state={c?.lastEventAt || data.verifiedAt ? "done" : c ? "now" : "later"}>
        {!data.reachable && (
          <p className="flex gap-2 rounded-lg bg-panel px-3 py-2 text-[13px] text-warn">
            <CircleAlert size={15} className="mt-0.5 shrink-0" />
            Meta can only reach a public https address, and this app is open on a local one. Put it online first (README → Put it online), then open this page there.
          </p>
        )}
        <p className="text-[13px] text-muted">
          In your Meta app, open <b className="font-medium text-text">{guide.webhookAt}</b>, paste these two and click Verify and save.
        </p>
        <div className="space-y-2">
          <p className="text-xs font-medium">Callback URL</p>
          <CopyLine value={data.webhookUrl} label="callback URL" />
          <p className="pt-1 text-xs font-medium">Verify token</p>
          <CopyLine value={data.verifyToken} label="verify token" />
        </div>
        <p className="text-[13px] text-muted">
          Then subscribe to:{" "}
          {guide.events.map((f, i) => (
            <span key={f}>
              {i > 0 && ", "}
              <code className="font-mono text-xs text-text">{f}</code>
            </span>
          ))}
          .
        </p>
        {data.verifiedAt && <p className="text-[13px] text-ok">Meta checked this address {timeAgo(data.verifiedAt) === "now" ? "just now" : `${timeAgo(data.verifiedAt)} ago`}.</p>}
        {data.refusedAt && (!c?.lastEventAt || data.refusedAt > c.lastEventAt) && (
          <p role="alert" className="text-[13px] text-danger">
            A message arrived {timeAgo(data.refusedAt) === "now" ? "just now" : `${timeAgo(data.refusedAt)} ago`} but was refused, because its signature doesn&apos;t match your app secret. Check the secret in step 1.
          </p>
        )}
      </Step>

      <Step n={3} title="Send a test message" state={c?.lastEventAt ? "done" : c && data.verifiedAt ? "now" : "later"}>
        <p className="text-[13px] text-muted">
          {guide.test} It shows up in the Inbox within seconds.{" "}
          {channel === "instagram" && "Nothing arrives? Publish your Meta app first: Meta sends real messages only to published apps."}
          {channel === "messenger" && "Until Meta approves your app, only people with a role on it (App roles) can reach you this way."}
        </p>
        {c?.lastEventAt && <p className="text-[13px] text-ok">It works. Last message {timeAgo(c.lastEventAt) === "now" ? "just now" : `${timeAgo(c.lastEventAt)} ago`}.</p>}
      </Step>

      <Step n={4} title="Open it to all customers" state="later">
        <p className="text-[13px] text-muted">
          {channel === "whatsapp"
            ? "Add your own phone number in WhatsApp → API Setup and publish the app. The test number only writes to people you add."
            : channel === "instagram"
              ? "Publish your Meta app. If it only serves your own Instagram account, Meta doesn't ask for App Review. Reacting to comments is the exception: that needs Advanced Access, which does."
              : "Publish your Meta app and ask for Advanced Access in App Review. Meta sends messages from people without a role on your app only after that."}{" "}
          You can answer people for 24 hours after their last message. Meta also asks you to tell people when they&apos;re talking to an automated assistant, and some places (California, Germany) require it by law.
        </p>
      </Step>
    </ol>
  );
}

function KeysForm({ channel, guide, onCancel, onSaved }: { channel: MetaChannel; guide: Guide; onCancel?: () => void; onSaved: (d: PublicChannels) => void }) {
  const [values, setValues] = useState<Partial<Record<FieldId, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = guide.fields.every((f) => f.optional || values[f.id]?.trim());
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setProblem(null);
        try {
          onSaved(await api<PublicChannels>("/api/channels", { method: "POST", json: { channel, ...values } }));
        } catch (err) {
          setProblem(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {guide.fields.map((f) => (
        <Field key={f.id} label={f.optional ? `${f.label} (optional)` : f.label} htmlFor={`meta-${f.id}`} hint={f.hint}>
          <Input
            id={`meta-${f.id}`}
            type={f.secret ? "password" : "text"}
            inputMode={f.secret ? undefined : "numeric"}
            autoComplete="off"
            value={values[f.id] ?? ""}
            onChange={(e) => setValues({ ...values, [f.id]: e.target.value })}
          />
        </Field>
      ))}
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
        <Button type="submit" disabled={busy || !ready}>
          {busy && <LoaderCircle size={14} className="animate-spin" />}
          {busy ? "Checking with Meta…" : "Connect"}
        </Button>
      </div>
      <p className="text-xs text-muted">Keys stay on this server and are never shown again.</p>
    </form>
  );
}

function Connected({ channel, c, onData, onReplace }: { channel: MetaChannel; c: PublicConnection; onData: (d: PublicChannels) => void; onReplace: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(change: () => Promise<PublicChannels>) {
    setBusy(true);
    setProblem(null);
    try {
      onData(await change());
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {!c.subscribed && (
        <div className="space-y-2 rounded-lg bg-panel px-3 py-2.5 text-[13px]">
          <p className="text-warn">The keys work, but Meta didn&apos;t agree to send this account&apos;s messages: {c.subscribeError ?? "no reason given."}</p>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => api<PublicChannels>("/api/channels", { method: "POST", json: { channel, action: "subscribe" } }))}>
            {busy ? "Asking…" : "Try again"}
          </Button>
        </div>
      )}
      <p className="text-[13px] text-muted">
        Token {c.tokenHint}
        {c.expiresAt && ` · renewed automatically, good until ${new Date(c.expiresAt).toLocaleDateString()}`}
      </p>
      {channel === "whatsapp" && <p className="text-[13px] text-muted">If your token has an end date in Meta, paste a new one before then. WhatsApp tokens can&apos;t be renewed from here.</p>}
      {problem && <p className="text-[13px] text-danger">{problem}</p>}
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" onClick={onReplace}>
          Replace keys
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Disconnect ${CHANNEL_LABEL[channel]}? New messages stop arriving here. Your chats stay.`)) run(() => api<PublicChannels>(`/api/channels?channel=${channel}`, { method: "DELETE" }));
          }}
        >
          Disconnect
        </Button>
      </div>
    </>
  );
}
