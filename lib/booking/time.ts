// Time-zone math with the built-in Intl API (no date library).
// Dates are "YYYY-MM-DD", times "HH:MM", instants ISO strings in UTC.

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    formatters.set(zone, f);
  }
  return f;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(ms: number, zone: string) {
  const p = Object.fromEntries(formatter(zone).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, wd: WEEKDAYS.indexOf(p.weekday) };
}

/** Minutes the zone is ahead of UTC at that instant (Dubai: 240, New York in winter: -300). */
function offsetMin(ms: number, zone: string) {
  const p = parts(ms, zone);
  return (Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000) / 60_000;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-01" + "09:00" in Asia/Dubai → "2026-12-01T05:00:00.000Z". */
export function zonedToUtc(date: string, time: string, zone: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // Guess with the offset at the wall time, then correct once with the offset at the guess (handles DST days).
  let utc = wall - offsetMin(wall, zone) * 60_000;
  utc = wall - offsetMin(utc, zone) * 60_000;
  return new Date(utc).toISOString();
}

/** A UTC instant as the date, time and weekday (0 = Sunday) on a wall clock in the zone. */
export function utcToZoned(iso: string, zone: string) {
  const p = parts(Date.parse(iso), zone);
  return { date: `${p.y}-${pad(p.mo)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}`, weekday: p.wd };
}

export function addDays(date: string, days: number): string {
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

/** "Tue 1 Dec, 09:00", in the zone's wall time. */
export function slotLabel(iso: string, zone: string): string {
  const p = parts(Date.parse(iso), zone);
  return `${WEEKDAYS[p.wd]} ${p.d} ${MONTHS[p.mo - 1]}, ${pad(p.h)}:${pad(p.mi)}`;
}

/** Is this a time zone the runtime knows? */
export function isTimeZone(zone: string) {
  try {
    formatter(zone);
    return true;
  } catch {
    return false;
  }
}
