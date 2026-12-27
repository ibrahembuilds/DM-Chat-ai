"use client";

import { CircleAlert, Eye, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button, cx, Logo } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import type { Access } from "@/lib/mcp/access";

/** Where Claude, ChatGPT or another app sends you to ask if it may use this app. You have to be logged in to see it. */
export default function AuthorizePage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-panel px-4 py-8">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-line bg-bg p-6 shadow-soft sm:p-8">
        <div className="flex items-center gap-2.5">
          <Logo size={28} />
          <span className="text-[15px] font-semibold tracking-tight">DM AI CHAT</span>
        </div>
        <Suspense fallback={<p className="text-[13px] text-muted">Loading…</p>}>
          <Ask />
        </Suspense>
      </div>
    </main>
  );
}

interface Request {
  name: string;
  site: string | null;
  host: string;
  local: boolean;
  wants: Access;
}

const CHOICES: { id: Access; label: string; body: string; icon: typeof Eye }[] = [
  { id: "manage", label: "Full control", body: "Answer customers, build automations, change agents and settings, book calls, send emails, delete things.", icon: SlidersHorizontal },
  { id: "read", label: "Look only", body: "Read chats, contacts, bookings, settings and numbers. It can't change or send anything.", icon: Eye },
];

function Ask() {
  const query = useSearchParams().toString();
  const [r, setR] = useState<Request | null>(null);
  const [access, setAccess] = useState<Access>("read");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Request | { goTo: string }>("/api/mcp/authorize", { method: "POST", json: { query } }).then(
      (x) => {
        if ("goTo" in x) return location.replace(x.goTo);
        setR(x);
        setAccess(x.wants);
      },
      (e) => setProblem(errorText(e)),
    );
  }, [query]);

  async function answer(say: "allow" | "deny") {
    setBusy(true);
    setProblem(null);
    try {
      const { goTo } = await api<{ goTo: string }>("/api/mcp/authorize", { method: "POST", json: { query, answer: say, access } });
      location.assign(goTo);
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  }

  if (!r) return problem ? <Problem text={problem} /> : <p className="text-[13px] text-muted">Loading…</p>;
  return (
    <>
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Let {r.name} use this app?</h1>
        <p className="mt-1 text-[13px] text-muted">
          {r.local ? (
            <>It runs on this computer. Only allow it if you started this yourself just now.</>
          ) : (
            <>
              You&apos;ll go back to <strong className="font-medium text-text">{r.host}</strong>. Only allow it if you came from there.
            </>
          )}
          {!r.site && " The name is what the app calls itself."}
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-[13px] font-medium">What may it do?</legend>
        {CHOICES.filter((c) => c.id === "read" || r.wants === "manage").map((c) => (
          <label key={c.id} className={cx("flex cursor-pointer gap-3 rounded-lg border p-3 transition has-focus-visible:ring-2 has-focus-visible:ring-line-strong", access === c.id ? "border-text" : "border-line hover:bg-hover")}>
            <input type="radio" name="access" value={c.id} checked={access === c.id} onChange={() => setAccess(c.id)} className="sr-only" />
            <c.icon size={17} className="mt-0.5 shrink-0" />
            <span>
              <span className="block text-sm font-medium">{c.label}</span>
              <span className="block text-[13px] text-muted">{c.body}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <p className="text-[13px] text-muted">It never sees your password, API keys or channel tokens. You can remove it any time in Settings.</p>
      {problem && <Problem text={problem} />}
      <div className="flex gap-2">
        <Button className="flex-1" variant="secondary" disabled={busy} onClick={() => answer("deny")}>
          Don&apos;t allow
        </Button>
        <Button className="flex-1" disabled={busy} onClick={() => answer("allow")}>
          {busy ? "Going back…" : "Allow"}
        </Button>
      </div>
    </>
  );
}

const Problem = ({ text }: { text: string }) => (
  <p role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">
    <CircleAlert size={15} className="mt-0.5 shrink-0" /> {text}
  </p>
);
