// Times for people, in whatever time zone they are in (browser side).

export const viewerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** "2026-12-01", in the zone. Used to group times by day. */
export const dayKey = (iso: string, zone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/** "Tue, 1 Dec" */
export const dayLabel = (iso: string, zone: string) => new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));

/** "9:30 AM" or "09:30", following the viewer's locale. */
export const timeLabel = (iso: string, zone: string) => new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** "Tuesday, 1 December, 9:30 AM" */
export const fullLabel = (iso: string, zone: string) =>
  new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
