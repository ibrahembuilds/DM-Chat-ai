"use client";

import { useEffect } from "react";

/** Shown instead of a blank screen when a page crashes. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="grid min-h-dvh place-items-center bg-panel px-4">
      <div className="max-w-sm text-center">
        <h1 className="text-lg font-semibold">Something went wrong</h1>
        <p className="mt-1 text-[13px] text-muted">Your data is safe. Try again, and if it keeps happening, restart the app.</p>
        {error.digest && <p className="mt-2 font-mono text-xs text-faint">Error code: {error.digest}</p>}
        <button onClick={reset} className="mt-5 inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-text">
          Try again
        </button>
      </div>
    </main>
  );
}
