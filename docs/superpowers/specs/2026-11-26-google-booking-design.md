# Booking with Google Calendar + Gmail (Part 1 of 3): design

Status: approved by the user on 2026-11-26 ("approved").
Parts 2 (forms + Google Sheets + "Send email" node) and 3 (Gmail replies in the Inbox) get their own specs later.

## Intent

A DM setter's whole job is to get leads onto a call. Today the agent can only paste a link and hope.
After this, the agent books the call itself, inside the DM, on the owner's real Google Calendar,
and the customer gets a proper confirmation and reminders from the owner's own Gmail.

## Today

- Setters end with "grab a free call: <link>" (`agent.link`). Nothing checks the calendar; nothing confirms.
- `Message.options` already renders tap-to-answer buttons (Inbox, widget), used by Choice nodes.
- `lib/scheduler.ts` runs every 15 s (self-hosted) or via `/api/cron` and resumes waiting automations.
- No Google connection of any kind. Secrets (AI keys) live in `.data/db.json` and never reach the browser (`toPublic`).

## Goals

1. **Connect Google once** in Settings with the owner's own Google Cloud OAuth client (guided setup), so the app can read free/busy, create events with a Meet link, and send mail as the owner.
2. **Book inside the chat**: the agent offers 3 free times as buttons, gets the email if missing, books, and posts a booking card. Stage → "Call booked".
3. **Public booking page** `/book/<slug>`: pick a day and time (customer's time zone), answer a few questions, book.
4. **Availability rules**: weekly hours, call length, gap between calls, shortest notice, how far ahead, which calendar, business time zone.
5. **Emails from the owner's Gmail**: confirmation (with Meet link, reschedule and cancel links), reminders 24 h and 1 h before, and a "new booking / cancelled" email to the owner.
6. **Manage link** `/book/manage/<token>`: the customer can cancel or pick a new time.
7. **Bookings screen**: upcoming and past calls, cancel from there.
8. **Demo mode**: with Google not connected, a sample calendar makes everything work end to end, emails are shown in the app instead of sent.

## Non-goals (for now)

Payments, team round-robin, group calls, several event types, Outlook/iCloud calendars, SMS reminders,
forms (Part 2), reading Gmail (Part 3).

## Anti-goals (failure even if it "works")

- A double booking on the owner's calendar.
- A real event or real email created by a *test* (Agents → Test, the automation test panel, unit tests).
- Google tokens or the client secret reaching the browser.
- A booking page anyone can use to spam the owner's calendar or Gmail.
- Times shown in the wrong time zone, or wrong across a daylight-saving change.

## Approaches considered

- **A. `googleapis` npm package.** Complete, but very large, and we need five endpoints.
- **B. Plain `fetch` to Google's REST endpoints (chosen).** Small, easy to mock in tests, same style as the rest of the app.
- **C. Cal.com.** The earlier idea; the user asked for Google Calendar + Gmail directly.

## The design

### Data (`lib/types.ts`, Db version 5 with a migration)

```ts
interface GoogleConnection {            // in Db, never sent to the browser
  clientId: string; clientSecret: string; refreshToken: string | null;
  email: string | null; calendarId: string; // "primary" by default
  error?: string;                        // e.g. "Google access was removed. Reconnect."
}
interface BookingSettings {
  enabled: boolean; slug: string; title: string; // "Free 30-min call"
  timeZone: string;                     // IANA, default from the server
  lengthMin: number; gapMin: number; noticeHours: number; daysAhead: number;
  hours: Record<0|1|2|3|4|5|6, { start: string; end: string }[]>; // "09:00"–"17:00", Mon–Fri
  questions: { id: string; label: string; required: boolean }[];  // replaced by forms in Part 2
  reminders: boolean; notifyMe: boolean;
}
interface Booking {
  id: string; status: "confirmed" | "cancelled";
  start: string; end: string;           // ISO UTC
  name: string; email: string; answers: Record<string, string>;
  contactId: string | null; conversationId: string | null; source: "chat" | "page";
  googleEventId?: string; meetUrl?: string;
  manageToken: string;                  // random, 32 chars
  sent: string[];                       // "confirm" | "remind24" | "remind1" | "owner"
  test?: boolean;                       // created from the Channels test console
  createdAt: string; cancelledAt?: string;
}
// Message gets: booking?: { id: string; start: string; end: string; meetUrl?: string; status: "confirmed" | "cancelled" }
```

### Pieces (`lib/booking/*`)

| File | Job |
|---|---|
| `time.ts` | Pure time-zone math with `Intl` (no library): wall time in a zone ↔ UTC, labels like "Tue 3 Dec, 10:00 (Asia/Dubai)" |
| `slots.ts` | Pure `freeSlots(settings, busy, now)` → open start times. Hours, gap, notice, days ahead, busy blocks |
| `google.ts` | OAuth URL, code exchange, token refresh (cached in memory), `freeBusy`, `insertEvent` (Meet), `deleteEvent`, `sendMail`, `whoAmI`, `listCalendars` |
| `mime.ts` | Builds the Gmail message (UTF-8 headers for Arabic and others, text + HTML) |
| `calendar.ts` | The **CalendarPort** everyone uses: `free(range)`, `book(input)`, `cancel(id)`. Three versions: Google, Demo (sample busy times, nothing leaves the app), DryRun (tests: answers like Google, writes nothing) |
| `book.ts` | `createBooking`: re-checks the slot is still free right before creating (no double booking), creates the event, saves the Booking, updates the contact (email, stage "booked"), queues emails |
| `email.ts` | Email texts (confirmation, reminder, owner notice, cancelled) and `sendDueEmails(now)` |

### Booking in the chat

- Two new agent tools, only when booking is enabled: `find_times` (returns up to 3 free times; their labels become the reply's buttons via `AgentResult.options`) and `book_time` (start time + name + email). The tools call the CalendarPort, so tests use DryRun.
- The setter template gets one line: when a lead is ready, use `find_times`; ask for the email before `book_time`.
- Demo replies (no AI key): the setter's third turn offers 3 times as buttons; tapping one asks for the email; an email books it.
- After booking: a chat message with a booking card (Inbox and website widget), stage "Call booked".

### Booking page and manage page

- `/book/<slug>`: dates with free times, times in the visitor's zone (from the browser), name, email, the questions, Book.
- `/book/manage/<token>`: shows the call; Cancel, or choose a new time (cancels the old event, books the new one).
- Public API: `GET /api/book/<slug>` (settings that are safe to show), `GET /api/book/<slug>/times?from&to`, `POST /api/book/<slug>`, `GET|POST /api/book/manage/<token>`.
- Abuse guards: hidden honeypot field, email format check, max 5 bookings per IP per hour and 3 upcoming bookings per email.

### Emails

- Sent through `sendMail` when Google is connected; in demo mode they are saved and shown in the Bookings screen ("Email preview") instead.
- The scheduler tick also calls `sendDueEmails`: cheap check first, so idle ticks write nothing. Each email is recorded in `Booking.sent`, so it is never sent twice.
- Google also invites the customer to the event (`sendUpdates: "all"`), so it lands in any calendar app.

### Screens

- **Settings → Google**: 5-step guide (create project, enable Calendar + Gmail APIs, OAuth consent "External", add yourself as test user and publish, create a Web client with the redirect URL shown, copy it), Client ID and secret fields, Connect Google, connected email, calendar picker, Disconnect.
- **Settings → Booking**: on/off, page link, title, time zone, length, gap, notice, days ahead, weekly hours, questions, reminders, notify me.
- **Bookings** (new nav item): upcoming / past, each with name, time, source, Meet link, chat link, Cancel; email previews in demo mode.
- **Agents → Setup**: the "Booking link" field explains that with booking on, the agent books by itself.

### Google connection details

- Scopes: `openid email`, `calendar.events`, `calendar.readonly` (calendar list + free/busy), `gmail.send`. Part 3 will ask for more and reconnect.
- `access_type=offline`, `prompt=consent`; a random `state` in an httpOnly cookie, checked on return.
- Redirect URL: `<site>/api/google/callback`, shown in Settings to copy.
- A refresh failure with `invalid_grant` sets `google.error`, Settings shows "Reconnect Google", booking falls back to the agent's link.

## Constraints

Same rules as AGENTS.md: AI SDK v7 tools, `await connection()` + `cachedJson` for GETs, secrets never to the browser,
plain-language copy, design tokens only, TDD with Vitest, `useTempDataDir()` in tests, no real network in tests (stub `fetch`).

## My calls (correct me if wrong)

1. Google sends its own calendar invite *and* we send the branded confirmation (two emails, like Calendly).
2. One kind of call in Part 1. Several event types can come later.
3. Free times step by the call length (30-min calls → 9:00, 9:30, 10:00…).
4. The Channels test console books for real but marks it "Test" (title starts with "[Test]"); Agents → Test and the automation test panel never book.
5. Reminders at 24 h and 1 h; both skipped if the call was booked less than that time ahead.

## Left to the builder

Exact copy of the emails, the layout of the booking page, and the order of fields in Settings, within the design tokens.
