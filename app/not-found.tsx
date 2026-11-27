import Link from "next/link";

/** Any address that doesn't exist. */
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-panel px-4">
      <div className="max-w-sm text-center">
        <p className="text-5xl font-semibold tracking-tight text-faint">404</p>
        <h1 className="mt-3 text-lg font-semibold">This page doesn&rsquo;t exist</h1>
        <p className="mt-1 text-[13px] text-muted">The link may be old or mistyped.</p>
        <Link href="/" className="mt-5 inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-text">
          Go to the Inbox
        </Link>
      </div>
    </main>
  );
}
