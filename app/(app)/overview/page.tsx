"use client";

import { Bell, Bot, CalendarCheck, Mail, MessagesSquare, Trophy, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { NodeIcon } from "@/components/automations/node-icons";
import { ChannelLogo } from "@/components/logos";
import { AgentAvatar, Card, PageHeader, cx } from "@/components/ui";
import { usePoll } from "@/lib/client";
import type { AgentColor, Channel, Stage } from "@/lib/types";
import { CHANNELS, CHANNEL_LABEL, STAGES, STAGE_LABEL } from "@/lib/types";

type Stats = {
  kpis: { conversations: number; needsYou: number; autoHandledPct: number; qualified: number; booked: number; won: number; contacts: number; emails: number };
  stages: Record<Stage, number>;
  channels: Record<Channel, number>;
  days: { date: string; customer: number; automated: number }[];
  automations: { id: string; name: string; enabled: boolean; fired: number; nodes: number }[];
  agents: { id: string; name: string; color: AgentColor; chats: number; wins: number; handoffs: number }[];
};

export default function OverviewPage() {
  const { data } = usePoll<Stats>("/api/stats", 10000);
  if (!data) return <p className="p-10 text-faint">Loading…</p>;
  const k = data.kpis;

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <PageHeader title="Overview" description="How your DMs, agents and automations are doing." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Stat icon={MessagesSquare} label="Conversations" value={k.conversations} />
        <Stat icon={Bot} label="Auto-handled" value={`${k.autoHandledPct}%`} hint="No human needed" />
        <Stat icon={Bell} label="Need you now" value={k.needsYou} href="/" tone={k.needsYou > 0 ? "danger" : undefined} />
        <Stat icon={CalendarCheck} label="Calls booked" value={k.booked} />
        <Stat icon={Trophy} label="Won" value={k.won} />
        <Stat icon={Mail} label="Emails captured" value={k.emails} hint={`of ${k.contacts} contacts`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card title="Messages, last 14 days" description="What customers sent, and how much was answered automatically by agents and automations.">
          <Activity days={data.days} />
        </Card>
        <Card title="Lead pipeline">
          <Pipeline stages={data.stages} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Top automations" className="lg:col-span-1">
          {data.automations.length === 0 ? (
            <p className="text-[13px] text-muted">No automations yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.automations.slice(0, 6).map((a) => (
                <li key={a.id} className={cx("flex items-center gap-3 text-[13px]", !a.enabled && "opacity-50")}>
                  <NodeIcon type="trigger" size={24} />
                  <Link href="/automations" className="min-w-0 flex-1 truncate font-medium hover:underline">
                    {a.name}
                  </Link>
                  <span className="text-muted tabular-nums">{a.fired} runs</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Agents" className="lg:col-span-1">
          <table className="w-full text-[13px]">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="pb-2 font-medium">Agent</th>
                <th className="pb-2 text-right font-medium">Chats</th>
                <th className="pb-2 text-right font-medium">Wins</th>
                <th className="pb-2 text-right font-medium">Handed off</th>
              </tr>
            </thead>
            <tbody>
              {data.agents.map((a) => (
                <tr key={a.id} className="border-t border-line">
                  <td className="py-2">
                    <span className="flex items-center gap-2">
                      <AgentAvatar name={a.name} color={a.color} size={22} />
                      {a.name}
                    </span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{a.chats}</td>
                  <td className="py-2 text-right tabular-nums">{a.wins}</td>
                  <td className="py-2 text-right tabular-nums">{a.handoffs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Channels" className="lg:col-span-1">
          <ul className="space-y-2.5">
            {CHANNELS.map((c) => (
              <li key={c} className="flex items-center gap-3 text-[13px]">
                <ChannelLogo channel={c} size={16} />
                <span className="flex-1">{CHANNEL_LABEL[c]}</span>
                <span className="text-muted tabular-nums">
                  {data.channels[c]} {data.channels[c] === 1 ? "chat" : "chats"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function Stat({ icon: I, label, value, hint, href, tone }: { icon: LucideIcon; label: string; value: number | string; hint?: string; href?: string; tone?: "danger" }) {
  const body = (
    <>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <I size={13} /> {label}
      </p>
      <p className={cx("mt-2 text-2xl font-semibold tracking-tight tabular-nums", tone === "danger" && "text-danger")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-faint">{hint}</p>}
    </>
  );
  const cls = "rounded-xl border border-line bg-bg p-4 transition";
  return href ? (
    <Link href={href} className={cx(cls, "hover:border-line-strong")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

const SERIES = [
  { key: "customer", label: "Customer messages", color: "var(--series-1)" },
  { key: "automated", label: "Answered automatically", color: "var(--series-2)" },
] as const;

/** Stacked columns per day. Hover a day for exact numbers; a table view is below for screen readers. */
function Activity({ days }: { days: Stats["days"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(4, ...days.map((d) => d.customer + d.automated));
  const nice = Math.ceil(max / 4) * 4;
  const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-4 text-xs text-muted">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <div className="relative flex h-48 gap-3">
        {/* y axis + recessive grid */}
        <div className="flex w-6 shrink-0 flex-col justify-between text-right text-[10px] text-faint tabular-nums">
          {[nice, nice / 2, 0].map((v) => (
            <span key={v}>{v}</span>
          ))}
        </div>
        <div className="relative flex flex-1 items-end gap-1.5 border-b border-line">
          <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line" />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-line" />
          {days.map((d, i) => {
            const total = d.customer + d.automated;
            return (
              <button
                key={d.date}
                type="button"
                aria-label={`${fmt(d.date)}: ${d.customer} customer messages, ${d.automated} answered automatically`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="relative flex h-full flex-1 flex-col justify-end"
              >
                {/* top segment first so it gets the rounded end */}
                {d.automated > 0 && (
                  <span className="block w-full rounded-t-[4px]" style={{ height: `${(d.automated / nice) * 100}%`, background: SERIES[1].color }} />
                )}
                {d.customer > 0 && (
                  <span
                    className={cx("block w-full", d.automated === 0 && "rounded-t-[4px]", d.automated > 0 && "mt-[2px]")}
                    style={{ height: `${(d.customer / nice) * 100}%`, background: SERIES[0].color }}
                  />
                )}
                {hover === i && (
                  <span
                    className={cx(
                      "pointer-events-none absolute bottom-full z-10 mb-2 w-max rounded-lg border border-line bg-bg px-2.5 py-1.5 text-left text-xs shadow-soft",
                      // keep the tooltip inside the card near the edges
                      i > days.length - 4 ? "right-0" : i < 3 ? "left-0" : "left-1/2 -translate-x-1/2",
                    )}
                  >
                    <span className="block font-medium">{fmt(d.date)}</span>
                    <span className="block text-muted">
                      {d.customer} from customers · {d.automated} automatic
                    </span>
                    <span className="block text-faint">{total} total</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-1.5 ml-9 flex justify-between text-[10px] text-faint">
        <span>{fmt(days[0].date)}</span>
        <span>{fmt(days[days.length - 1].date)}</span>
      </div>
      <details className="mt-3 text-xs text-muted">
        <summary className="cursor-pointer">Show as table</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead>
            <tr className="text-left">
              <th className="font-medium">Day</th>
              <th className="text-right font-medium">Customer</th>
              <th className="text-right font-medium">Automatic</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td>{fmt(d.date)}</td>
                <td className="text-right">{d.customer}</td>
                <td className="text-right">{d.automated}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** One horizontal bar per stage, one hue (it's a single measure), values labeled. */
function Pipeline({ stages }: { stages: Record<Stage, number> }) {
  const max = Math.max(1, ...STAGES.map((s) => stages[s]));
  return (
    <ul className="space-y-3">
      {STAGES.map((s) => (
        <li key={s} title={`${STAGE_LABEL[s]}: ${stages[s]}`}>
          <div className="mb-1 flex justify-between text-[13px]">
            <span>{STAGE_LABEL[s]}</span>
            <span className="text-muted tabular-nums">{stages[s]}</span>
          </div>
          <div className="h-2 rounded-full bg-subtle">
            <div className="h-2 rounded-full" style={{ width: `${(stages[s] / max) * 100}%`, background: "var(--series-1)", minWidth: stages[s] ? 6 : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
