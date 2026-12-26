"use client";

import { Bot, Globe, Mail, Plug, Server } from "lucide-react";
import { siAnthropic, siDeepseek, siGmail, siGoogle, siGooglecalendar, siGooglesheets, siInstagram, siMessenger, siOpenrouter, siWhatsapp } from "simple-icons";
import type { Channel, ProviderKind } from "@/lib/types";

// Brand logos come from simple-icons (CC0 SVG paths). They identify the services this app connects to.
type Brand = { path: string; hex: string; title: string };

const CHANNEL_BRAND: Record<Exclude<Channel, "website" | "email">, Brand> = {
  instagram: siInstagram,
  messenger: siMessenger,
  whatsapp: siWhatsapp,
};

function BrandSvg({ brand, size, color }: { brand: Brand; size: number; color?: string }) {
  return (
    <svg role="img" aria-label={brand.title} width={size} height={size} viewBox="0 0 24 24" fill={color ?? `#${brand.hex}`}>
      <path d={brand.path} />
    </svg>
  );
}

/** Colored channel logo. `mono` uses the current text color instead. */
export function ChannelLogo({ channel, size = 16, mono }: { channel: Channel; size?: number; mono?: boolean }) {
  if (channel === "website") return <Globe size={size} aria-label="Website" className={mono ? "" : "text-accent"} />;
  if (channel === "email") return <Mail size={size} aria-label="Email" className={mono ? "" : "text-[#ea4335]"} />;
  return <BrandSvg brand={CHANNEL_BRAND[channel]} size={size} color={mono ? "currentColor" : undefined} />;
}

/** Logo on a soft rounded tile, for cards and canvas nodes. */
export function ChannelBadge({ channel, size = 28 }: { channel: Channel; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-lg border border-line bg-bg" style={{ width: size, height: size }}>
      <ChannelLogo channel={channel} size={Math.round(size * 0.55)} />
    </span>
  );
}

const PROVIDER_BRAND: Partial<Record<ProviderKind, Brand>> = {
  anthropic: siAnthropic,
  openrouter: siOpenrouter,
  deepseek: siDeepseek,
};

export function ProviderLogo({ kind, size = 18 }: { kind: ProviderKind; size?: number }) {
  const brand = PROVIDER_BRAND[kind];
  // Anthropic's brand color is near-black, so it follows the text color to stay visible in dark mode.
  if (brand) return <BrandSvg brand={brand} size={size} color={kind === "anthropic" ? "currentColor" : undefined} />;
  if (kind === "webhook") return <Plug size={size} aria-label="Your own agent" />;
  return kind === "openai" ? <Bot size={size} aria-label="OpenAI" /> : <Server size={size} aria-label="OpenAI-compatible server" />;
}

/** Google's "G", for "Connect Google". */
export const GoogleLogo = ({ size = 16 }: { size?: number }) => <BrandSvg brand={siGoogle} size={size} />;
export const GoogleCalendarLogo = ({ size = 16 }: { size?: number }) => <BrandSvg brand={siGooglecalendar} size={size} />;
export const GmailLogo = ({ size = 16 }: { size?: number }) => <BrandSvg brand={siGmail} size={size} />;
export const GoogleSheetsLogo = ({ size = 16 }: { size?: number }) => <BrandSvg brand={siGooglesheets} size={size} />;
