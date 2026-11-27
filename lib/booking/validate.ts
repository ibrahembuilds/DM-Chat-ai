import type { BookingSettings, DayHours, Weekday } from "../types";
import { slugify } from "./defaults";
import { isTimeZone } from "./time";

// Booking settings arrive from the browser. Keep what's valid, fix numbers into range, ignore the rest.

const clamp = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function cleanDay(v: unknown, fallback: DayHours): DayHours {
  if (!Array.isArray(v)) return fallback;
  return v
    .filter((w): w is { start: string; end: string } => Boolean(w) && TIME.test(w.start) && TIME.test(w.end) && w.start < w.end)
    .slice(0, 4)
    .map((w) => ({ start: w.start, end: w.end }));
}

function cleanUrl(v: unknown, fallback: string) {
  if (v === "") return "";
  if (typeof v !== "string") return fallback;
  try {
    const u = new URL(v.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin + u.pathname.replace(/\/+$/, "") : fallback;
  } catch {
    return fallback;
  }
}

export function cleanBooking(patch: Record<string, unknown>, current: BookingSettings): BookingSettings {
  const hoursIn = (patch.hours ?? {}) as Record<string, unknown>;
  const hours = Object.fromEntries(([0, 1, 2, 3, 4, 5, 6] as Weekday[]).map((d) => [d, d in hoursIn ? cleanDay(hoursIn[d], current.hours[d]) : current.hours[d]])) as BookingSettings["hours"];
  const questions = Array.isArray(patch.questions)
    ? (patch.questions as { id?: unknown; label?: unknown; required?: unknown }[])
        .filter((q) => typeof q?.label === "string" && q.label.trim())
        .slice(0, 10)
        .map((q, i) => ({ id: typeof q.id === "string" && q.id ? slugify(q.id) : `q${i + 1}`, label: String(q.label).trim().slice(0, 200), required: q.required === true }))
    : current.questions;
  const title = typeof patch.title === "string" && patch.title.trim() ? patch.title.trim().slice(0, 80) : current.title;
  return {
    enabled: bool(patch.enabled, current.enabled),
    slug: typeof patch.slug === "string" && patch.slug.trim() ? slugify(patch.slug) : current.slug,
    title,
    timeZone: typeof patch.timeZone === "string" && isTimeZone(patch.timeZone) ? patch.timeZone : current.timeZone,
    lengthMin: clamp(patch.lengthMin, 5, 240, current.lengthMin),
    gapMin: clamp(patch.gapMin, 0, 120, current.gapMin),
    noticeHours: clamp(patch.noticeHours, 0, 720, current.noticeHours),
    daysAhead: clamp(patch.daysAhead, 1, 365, current.daysAhead),
    hours,
    questions,
    reminders: bool(patch.reminders, current.reminders),
    notifyMe: bool(patch.notifyMe, current.notifyMe),
    siteUrl: "siteUrl" in patch ? cleanUrl(patch.siteUrl, current.siteUrl) : current.siteUrl,
  };
}
