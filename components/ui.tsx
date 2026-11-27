"use client";

// Small, shared building blocks. Every screen is made from these, so changing a style here changes it everywhere.

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import type { AgentColor, Channel, Stage } from "@/lib/types";
import { CHANNEL_LABEL, STAGE_LABEL } from "@/lib/types";
import { ChannelLogo } from "./logos";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------- Logo ----------

export function Logo({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.svg" width={size} height={size} alt="" className="shrink-0 rounded-[8px]" />;
}

// ---------- Buttons ----------

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-primary text-primary-text hover:opacity-90",
  secondary: "bg-bg text-text border border-line-strong hover:bg-hover",
  ghost: "text-muted hover:bg-hover hover:text-text",
  danger: "text-danger hover:bg-danger-soft",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition disabled:pointer-events-none disabled:opacity-40",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-9 px-3.5 text-sm",
        VARIANT[variant],
        className,
      )}
    />
  );
}

// ---------- Form fields ----------

const field =
  "rounded-lg border border-line bg-bg px-3 text-sm text-text placeholder:text-faint transition hover:border-line-strong focus:border-text focus:outline-none";

// Fields are full width unless the caller passes its own width (w-…).
const width = (className?: string) => (/(^|\s)w-/.test(className ?? "") ? "" : "w-full");

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(field, width(className), "h-9", className)} />;

export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx(field, width(className), "py-2 leading-relaxed", className)} />
);

export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={cx(field, width(className), "h-9 cursor-pointer pr-8", className)} />
);

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx("relative h-5 w-9 shrink-0 rounded-full transition", checked ? "bg-primary" : "bg-line-strong")}
    >
      <span className={cx("absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-bg shadow transition-transform", checked && "translate-x-4")} />
    </button>
  );
}

// ---------- Layout ----------

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-muted">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ children, className, title, description, actions }: { children?: ReactNode; className?: string; title?: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx("rounded-xl border border-line bg-bg", className)}>
      {title && (
        <div className={cx("flex items-start justify-between gap-4 px-5 py-4", children !== undefined && "border-b border-line")}>
          <div>
            <h2 className="font-medium">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children !== undefined && <div className="p-5">{children}</div>}
    </section>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            "-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition",
            value === t.id ? "border-text text-text" : "border-transparent text-muted hover:text-text",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-[13px] text-muted">{children}</div>}
    </div>
  );
}

// ---------- Agents, channels, stages ----------

export const AGENT_HEX: Record<AgentColor, string> = {
  violet: "#7c5cff",
  sky: "#0ea5e9",
  amber: "#f59e0b",
  rose: "#f43f5e",
  emerald: "#10b981",
  slate: "#64748b",
};

export function AgentAvatar({ name, color, size = 28 }: { name: string; color: AgentColor; size?: number }) {
  const hex = AGENT_HEX[color];
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-semibold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        color: hex,
        background: `color-mix(in srgb, ${hex} 14%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${hex} 30%, transparent)`,
      }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function PersonAvatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-subtle font-medium text-muted" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name.replace(/[^a-z0-9]/gi, "").slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

/** Channel brand logo (Instagram, Messenger, WhatsApp) or a globe for the website. */
export function ChannelIcon({ channel, size = 14 }: { channel: Channel; size?: number }) {
  return <ChannelLogo channel={channel} size={size} />;
}

export function ChannelTag({ channel }: { channel: Channel }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted">
      <ChannelIcon channel={channel} size={12} />
      {CHANNEL_LABEL[channel]}
    </span>
  );
}

const STAGE_DOT: Record<Stage, string> = {
  new: "var(--faint)",
  qualified: "#0ea5e9",
  booked: "#7c5cff",
  won: "var(--ok)",
  lost: "var(--muted)",
};

export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs text-muted">
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STAGE_DOT[stage] }} />
      {STAGE_LABEL[stage]}
    </span>
  );
}

export function DemoNote({ children }: { children?: ReactNode }) {
  return (
    <p className="rounded-lg bg-subtle px-3 py-2 text-xs text-muted">
      <span className="font-medium text-text">Demo mode.</span> {children ?? "Replies come from your business info, not a real AI. Connect a model to go live."}
    </p>
  );
}

export { cx };
