import { LockKeyhole } from "lucide-react";

/** Shown on servers that require a password (DMAICHAT_REQUIRE_PASSWORD) until one is set. */
export default function LockedPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-panel px-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-bg p-8 text-center shadow-soft">
        <LockKeyhole size={32} className="mx-auto text-muted" />
        <h1 className="mt-4 text-lg font-semibold">Set a password first</h1>
        <p className="mt-2 text-[13px] text-muted">
          This server keeps DM AI CHAT locked until it has a password, so nobody else can open it. Set the <code className="rounded bg-subtle px-1">DMAICHAT_PASSWORD</code>{" "}
          environment variable (at least 8 characters) and restart the app.
        </p>
        <p className="mt-3 text-[13px] text-muted">Your website chat and booking page already work for customers.</p>
      </div>
    </main>
  );
}
