"use client";

import { Bot, CalendarCheck, CalendarPlus, Flag, Hand, ListChecks, Mail, MailPlus, MessageCircleQuestion, MessageSquare, Sheet, Split, Tag, Timer, Webhook, Zap, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { GmailLogo, GoogleCalendarLogo, GoogleSheetsLogo } from "@/components/logos";
import { STEP_META } from "@/lib/flows";
import type { StepType } from "@/lib/types";

export const NODE_ICON: Record<StepType | "trigger", LucideIcon> = {
  trigger: Zap,
  message: MessageSquare,
  ask: MessageCircleQuestion,
  choice: ListChecks,
  condition: Split,
  tag: Tag,
  stage: Flag,
  wait: Timer,
  webhook: Webhook,
  agent: Bot,
  human: Hand,
  gmail: Mail,
  book: CalendarCheck,
  sheet: Sheet,
  event: CalendarPlus,
  sequence: MailPlus,
};

/** Google steps show the real product logo on a white tile, so they're easy to spot. */
const GOOGLE_LOGO: Partial<Record<StepType, ComponentType<{ size?: number }>>> = {
  gmail: GmailLogo,
  book: GoogleCalendarLogo,
  sheet: GoogleSheetsLogo,
  event: GoogleCalendarLogo,
};

/** The colored square with a white icon used on canvas nodes and in the palette. */
export function NodeIcon({ type, size = 32 }: { type: StepType | "trigger"; size?: number }) {
  const Logo = type === "trigger" ? undefined : GOOGLE_LOGO[type];
  if (Logo) {
    return (
      <span className="grid shrink-0 place-items-center rounded-lg border border-[#e5e5e5] bg-white" style={{ width: size, height: size }}>
        <Logo size={Math.round(size * 0.55)} />
      </span>
    );
  }
  const Icon = NODE_ICON[type];
  const color = type === "trigger" ? "#f97316" : STEP_META[type].color;
  return (
    <span
      className="grid shrink-0 place-items-center rounded-lg text-white"
      style={{ width: size, height: size, background: color, boxShadow: `0 1px 2px ${color}55, inset 0 -1px 0 #00000022` }}
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={2.2} />
    </span>
  );
}
