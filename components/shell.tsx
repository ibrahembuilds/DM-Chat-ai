"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";
import { BookOpen, Bot, CalendarDays, ChartColumn, Inbox, Mail, Radio, Rocket, Settings, UsersRound, Workflow, type LucideIcon } from "lucide-react";
import { usePoll } from "@/lib/client";
import type { SetupStatus } from "@/lib/setup";
import { Logo, cx } from "./ui";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Inbox", icon: Inbox },
  { href: "/overview", label: "Overview", icon: ChartColumn },
  { href: "/agents", label: "Agents", icon: Bot },
  { href: "/knowledge", label: "Knowledge", icon: BookOpen },
  { href: "/contacts", label: "Contacts", icon: UsersRound },
  { href: "/bookings", label: "Bookings", icon: CalendarDays },
  { href: "/automations", label: "Automations", icon: Workflow },
  { href: "/email", label: "Email", icon: Mail },
  { href: "/channels", label: "Channels", icon: Radio },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function subscribeTheme(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.dataset.theme === "dark", () => false);
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
  };
  return (
    <button onClick={flip} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-muted hover:bg-hover hover:text-text">
      <Icon d={dark ? "M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" : "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"} size={16} />
      {dark ? "Light mode" : "Dark mode"}
    </button>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { data } = usePoll<{ counts: { needs_you: number } }>("/api/conversations?limit=0", 5000);
  const needsYou = data?.counts.needs_you ?? 0;
  // "Get started" sits on top until the owner hides the guide.
  const { data: setup } = usePoll<SetupStatus>("/api/setup", 5000);
  const nav = setup && !setup.dismissed ? [{ href: "/start", label: "Get started", icon: Rocket }, ...NAV] : NAV;
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <div className="flex h-dvh flex-col md:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden w-[232px] shrink-0 flex-col border-r border-line bg-panel px-3 py-4 md:flex">
        <Link href="/" className="mb-6 flex items-center gap-2.5 px-2.5">
          <Logo size={26} />
          <span className="text-[15px] font-semibold tracking-tight">DM AI CHAT</span>
        </Link>
        <nav aria-label="Main" className="space-y-0.5">
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={isActive(n.href) ? "page" : undefined}
              className={cx(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 font-medium transition",
                isActive(n.href) ? "bg-hover text-text" : "text-muted hover:bg-hover hover:text-text",
              )}
            >
              <n.icon size={16} strokeWidth={1.8} />
              {n.label}
              {n.href === "/" && needsYou > 0 && (
                <span className="ml-auto rounded-full bg-danger px-1.5 text-[11px] leading-[18px] font-semibold text-white">{needsYou}</span>
              )}
              {n.href === "/start" && setup && (
                <span className="ml-auto text-[11px] text-faint tabular-nums">
                  {setup.doneRequired}/{setup.required}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <div className="mt-auto space-y-0.5 border-t border-line pt-3 text-[13px]">
          <ThemeToggle />
          <a href={process.env.NEXT_PUBLIC_REPO_URL ?? "https://github.com/topics/dm-automation"} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-muted hover:bg-hover hover:text-text">
            <Icon d="M9 19c-4 1.5-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" size={16} />
            Open source · MIT
          </a>
        </div>
      </aside>

      <main className="min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>

      {/* Mobile bottom bar */}
      <nav aria-label="Main" className="flex shrink-0 justify-between overflow-x-auto border-t border-line bg-panel px-1 py-1.5 md:hidden">
        {nav.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            aria-current={isActive(n.href) ? "page" : undefined}
            className={cx("relative flex shrink-0 flex-col items-center gap-0.5 px-2 py-1 text-[10px]", isActive(n.href) ? "text-text" : "text-muted")}
          >
            <n.icon size={19} strokeWidth={1.8} />
            {n.label}
            {n.href === "/" && needsYou > 0 && <span className="absolute top-0 right-1 h-2 w-2 rounded-full bg-danger" />}
          </Link>
        ))}
      </nav>
    </div>
  );
}
