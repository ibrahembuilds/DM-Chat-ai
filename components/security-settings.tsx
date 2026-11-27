"use client";

import { CircleAlert, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Card, Field, Input, cx } from "@/components/ui";
import { api, errorText } from "@/lib/client";

type Status = { enabled: boolean; fromEnv: boolean; local: boolean };

/** Settings → Security: a password for the whole app (customers' pages stay public). */
export function SecuritySettings() {
  const router = useRouter();
  const [s, setS] = useState<Status | null>(null);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<Status>("/api/auth").then(setS);
  }, []);
  if (!s) return <Card title="Security">Loading…</Card>;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setNote(null);
    try {
      await fn();
      setS(await api<Status>("/api/auth"));
      setCurrent("");
      setPassword("");
      setNote({ ok: true, text: ok });
    } catch (err) {
      setNote({ ok: false, text: errorText(err) });
    }
  }

  return (
    <Card title="Security" description="A password for this app. Your website chat, booking page and email links keep working for customers.">
      <div id="security" className="scroll-mt-6 space-y-4">
        {s.enabled ? (
          <p className="flex items-center gap-2 text-[13px]">
            <ShieldCheck size={16} className="text-success" /> Password is on. Everyone needs it to open this app.
          </p>
        ) : (
          <p className={cx("flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]", s.local ? "bg-subtle" : "bg-danger-soft text-danger")}>
            <CircleAlert size={15} className="mt-0.5 shrink-0" />
            {s.local
              ? "No password. That's fine on your own computer. Set one before putting this app online."
              : "No password, and this app is reachable from the internet: anyone with the link can read your chats and change your settings. Set a password now."}
          </p>
        )}

        {s.fromEnv ? (
          <p className="text-[13px] text-muted">The password is set with DMAICHAT_PASSWORD on the server.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {s.enabled && (
                <Field label="Current password" htmlFor="sec-cur">
                  <Input id="sec-cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
                </Field>
              )}
              <Field label={s.enabled ? "New password" : "Password"} htmlFor="sec-new" hint="At least 8 characters. Forgot it? Delete the file .data/auth.json on the server.">
                <Input id="sec-new" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            </div>
            {note && <p className={cx("text-[13px]", note.ok ? "text-muted" : "text-danger")}>{note.text}</p>}
            <div className="flex flex-wrap gap-2">
              <Button disabled={password.length < 8 || (s.enabled && !current)} onClick={() => run(() => api("/api/auth", { method: "PUT", json: { current, password } }), "Password saved.")}>
                {s.enabled ? "Change password" : "Turn on password"}
              </Button>
              {s.enabled && (
                <>
                  <Button variant="ghost" disabled={!current} onClick={() => run(() => api("/api/auth", { method: "DELETE", json: { current } }), "Password turned off.")}>
                    Turn off
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      await api("/api/logout", { method: "POST" });
                      router.replace("/login");
                    }}
                  >
                    Log out
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
