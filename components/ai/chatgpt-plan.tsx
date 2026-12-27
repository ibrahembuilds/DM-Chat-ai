"use client";

import { ExternalLink, LoaderCircle } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { ProviderLogo } from "@/components/logos";
import { Button, Field, Input, cx } from "@/components/ui";
import type { ModelInfo } from "@/lib/ai/connect";
import { api, errorText, usePoll } from "@/lib/client";
import { rememberModels } from "./model-field";

// Settings → AI → ChatGPT plan. The owner signs in at ChatGPT in another tab. OpenAI then always sends the browser to
// this computer (127.0.0.1): when the app runs here that finishes it, when it runs on a server the page can't open and
// the owner pastes its address below.

const USAGE_URL = "https://chatgpt.com/settings/usage";

export const ManageUsage = ({ className }: { className?: string }) => (
  <a href={USAGE_URL} target="_blank" rel="noreferrer" className={cx("font-medium text-text underline", className)}>
    Manage usage
  </a>
);

type Started = { url: string; state: string; comesBack: boolean };
type Status = { saved: { id: string; email: string }[]; result: { id: string } | { error: string } | null };

export function ConnectChatGpt({ account, className, onCancel, onDone }: { /** Sign in to this one again. */ account?: string; className?: string; onCancel?: () => void; onDone: (id: string) => void }) {
  const [started, setStarted] = useState<Started | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { data } = usePoll<Status>("/api/providers/chatgpt", 60_000);

  // On the owner's own computer the other tab finishes it. Look every 2 seconds whether it did.
  const waitingFor = started?.comesBack ? started.state : null;
  const look = useEffectEvent(async (state: string) => {
    const { result } = await api<Status>(`/api/providers/chatgpt?state=${state}`);
    if (!result) return;
    if ("id" in result) return onDone(result.id);
    setStarted(null);
    setProblem(result.error);
  });
  useEffect(() => {
    if (!waitingFor) return;
    const t = setInterval(() => look(waitingFor).catch(() => {}), 2000);
    return () => clearInterval(t);
  }, [waitingFor]);

  async function start(id = account) {
    // Opened right on the click, or the browser blocks it as a pop-up.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setBusy(true);
    setProblem(null);
    setAddress("");
    try {
      const r = await api<Started>("/api/providers/chatgpt", { method: "POST", json: { id } });
      setStarted(r);
      tab?.location.replace(r.url);
    } catch (e) {
      tab?.close();
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<{ id: string; models: ModelInfo[] }>("/api/providers/chatgpt", { method: "POST", json: { address } });
      rememberModels(r.id, r.models);
      onDone(r.id);
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  }

  const alert = problem && (
    <p role="alert" className="text-[13px] text-danger">
      {problem}
    </p>
  );
  const cancel = onCancel && (
    <Button variant="ghost" onClick={onCancel}>
      Cancel
    </Button>
  );

  if (!started) {
    const saved = account ? [] : (data?.saved ?? []);
    return (
      <div className={cx("space-y-4", className)}>
        <div className="space-y-2 text-[13px] text-muted">
          <p>Your agents answer on the ChatGPT plan you already pay for, without an API key. It works with ChatGPT Go, Plus, Pro and Business.</p>
          <p>OpenAI calls this a preview. Every answer counts toward your plan&apos;s usage, together with what you use yourself. When the limit is reached, chats wait for you in the Inbox.</p>
        </div>
        {alert}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {cancel}
          {saved.map((a) => (
            <Button key={a.id} variant="secondary" disabled={busy} onClick={() => start(a.id)} className="max-w-full">
              <span className="truncate">Continue as {a.email || "the same account"}</span>
            </Button>
          ))}
          <Button data-oai-siwc-button="" disabled={busy} onClick={() => start()}>
            {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ProviderLogo kind="chatgpt" size={16} />}
            Continue with ChatGPT
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className={cx("space-y-4", className)}
      onSubmit={(e) => {
        e.preventDefault();
        finish();
      }}
    >
      <ol className="list-decimal space-y-2 pl-5 text-[13px]">
        <li>
          In the tab that opened, sign in to ChatGPT and allow DM AI CHAT to use your plan.{" "}
          <a href={started.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline">
            Open it again <ExternalLink size={12} />
          </a>
        </li>
        {started.comesBack ? (
          <li>Come back here. This page notices by itself.</li>
        ) : (
          <>
            <li>
              Your browser then says it <span className="font-medium">can&apos;t open 127.0.0.1</span>. That&apos;s supposed to happen: don&apos;t close that page.
            </li>
            <li>Copy the whole address of that page from the address bar and paste it here.</li>
          </>
        )}
      </ol>
      <Field label={started.comesBack ? "Did the page not open? Paste its address" : "Address of the page that didn't open"} htmlFor="chatgpt-address">
        <Input id="chatgpt-address" autoComplete="off" spellCheck={false} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="http://127.0.0.1:1455/auth/callback?code=…" />
      </Field>
      {alert}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => (setStarted(null), setProblem(null))}>
          Start again
        </Button>
        <Button type="submit" disabled={busy || !address.trim()}>
          {busy && <LoaderCircle size={14} className="animate-spin" />}
          {busy ? "Connecting…" : "Finish"}
        </Button>
      </div>
    </form>
  );
}

/** Shown once, right after the first sign-in. OpenAI asks apps to say this. */
export function PlanInUse({ onClose }: { onClose: () => void }) {
  return (
    <div role="status" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-panel p-3 text-[13px]">
      <ProviderLogo kind="chatgpt" size={20} />
      <p className="min-w-48 flex-1">
        <span className="font-medium">You&apos;re using your ChatGPT plan.</span> <span className="text-muted">What the AI does in this app counts toward it. You can set a limit for this app in ChatGPT.</span> <ManageUsage />
      </p>
      <Button size="sm" onClick={onClose}>
        Got it
      </Button>
    </div>
  );
}
