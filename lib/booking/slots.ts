import type { BookingSettings, Weekday } from "../types";
import { addDays, utcToZoned, zonedToUtc } from "./time";

export type Busy = { start: string; end: string };

const MIN = 60_000;

/**
 * Every start time someone can book, as ISO strings in UTC, oldest first.
 * Opening hours are read in the owner's time zone; busy blocks get `gapMin` added on both sides.
 */
export function freeSlots(rules: BookingSettings, busy: Busy[], now: string, range?: { from: string; to: string }): string[] {
  const nowMs = Date.parse(now);
  const earliest = Math.max(nowMs + rules.noticeHours * 60 * MIN, range ? Date.parse(range.from) : 0);
  const latest = Math.min(nowMs + rules.daysAhead * 24 * 60 * MIN, range ? Date.parse(range.to) : Infinity);
  const len = rules.lengthMin * MIN;
  const gap = rules.gapMin * MIN;
  const blocks = busy.map((b) => [Date.parse(b.start) - gap, Date.parse(b.end) + gap]);

  const out: string[] = [];
  const first = utcToZoned(new Date(Math.max(nowMs, earliest)).toISOString(), rules.timeZone).date;
  for (let i = 0; i <= rules.daysAhead + 1; i++) {
    const date = addDays(first, i);
    const weekday = utcToZoned(zonedToUtc(date, "12:00", rules.timeZone), rules.timeZone).weekday as Weekday;
    for (const w of rules.hours[weekday] ?? []) {
      const close = Date.parse(zonedToUtc(date, w.end, rules.timeZone));
      for (let t = Date.parse(zonedToUtc(date, w.start, rules.timeZone)); t + len <= close; t += len) {
        if (t < earliest || t > latest) continue;
        if (blocks.some(([s, e]) => t < e && t + len > s)) continue;
        out.push(new Date(t).toISOString());
      }
    }
  }
  return [...new Set(out)].sort();
}

/** Up to `n` times, one per day first (so the customer gets a real choice), then the earliest of the rest. */
export function pickSpread(slots: string[], n: number, zone: string): string[] {
  const days = new Set<string>();
  const picked: string[] = [];
  for (const s of slots) {
    const day = utcToZoned(s, zone).date;
    if (days.has(day)) continue;
    days.add(day);
    picked.push(s);
    if (picked.length === n) return picked;
  }
  for (const s of slots) {
    if (picked.length === n) break;
    if (!picked.includes(s)) picked.push(s);
  }
  return picked.sort();
}
