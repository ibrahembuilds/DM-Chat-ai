import type { BookingSettings, GoogleConnection } from "../types";

/** "Mia's Studio" → "mias-studio". Names with no Latin letters fall back to "book". */
export function slugify(name: string) {
  const slug = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "book";
}

/** The server's own time zone, a sensible first guess for the owner's. */
export const serverTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const WORKDAY = [{ start: "09:00", end: "17:00" }];

export function defaultBooking(businessName: string): BookingSettings {
  return {
    enabled: false,
    slug: slugify(businessName),
    title: "Free 30-min call",
    timeZone: serverTimeZone(),
    lengthMin: 30,
    gapMin: 10,
    noticeHours: 4,
    daysAhead: 30,
    hours: { 0: [], 1: WORKDAY, 2: WORKDAY, 3: WORKDAY, 4: WORKDAY, 5: WORKDAY, 6: [] },
    questions: [{ id: "goal", label: "What would you like to get out of the call?", required: false }],
    reminders: true,
    notifyMe: true,
    siteUrl: "",
  };
}

export const defaultGoogle = (): GoogleConnection => ({ clientId: "", clientSecret: "", refreshToken: null, email: null, calendarId: "primary" });
