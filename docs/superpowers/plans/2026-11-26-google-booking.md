# Booking with Google Calendar + Gmail: build plan

Spec: `docs/superpowers/specs/2026-11-26-google-booking-design.md`. Execution: native, TDD, no commits (user default).

## Global constraints

- Windows: run tools with `C:\Program Files\nodejs\npm.cmd` / `npx.cmd`. Verify UI with `next build && next start -p 3100` (OneDrive breaks `next dev`).
- Tests: Vitest, `useTempDataDir()`, `vi.stubGlobal("fetch", …)` for Google. No real network, no real email.
- Use Edit (not shell scripts) for code containing backslashes or template literals.
- Every task ends with `npm run check` clean.

## Review focus

1. **No double booking**: `createBooking` re-checks free/busy right before creating, and refuses overlapping confirmed bookings. (Task 5)
2. **Tests never book or email**: Agents → Test and the automation test panel use DryRun. (Tasks 5, 7)
3. **Secrets stay on the server**: `GET /api/settings` and every page response omit `clientSecret` and `refreshToken`. (Task 8)
4. **Time zones**: slots are correct across a DST change and shown in the right zone. (Tasks 2, 3)
5. **Emails sent once**: `sent[]` makes the scheduler idempotent; cancelled bookings get no reminders. (Task 6)
6. **Public endpoints can't be abused**: honeypot, per-IP and per-email limits, slot must be one we offered. (Task 8)

---

### Task 1: Data shapes + Db v5
- Modify `lib/types.ts`: `GoogleConnection`, `BookingSettings`, `Booking`, `Message.booking`, `Db.version: 5`, `Db.google`, `Db.bookings`, `Settings.booking`.
- Modify `lib/store.ts`: `migrateV4` (adds defaults; Mon–Fri 09:00–17:00, 30 min, gap 10, notice 4 h, 30 days, slug from business name), seed includes them.
- Test `tests/booking/store.test.ts`: a v4 file loads as v5 with defaults and a backup; seed is v5.

### Task 2: Time-zone math (`lib/booking/time.ts`)
- `zonedToUtc(date "2026-12-01", time "09:00", zone)`, `utcToZoned(iso, zone) → {date, time, weekday}`, `slotLabel(iso, zone, locale?)`, `addDays`.
- Tests: Asia/Dubai (no DST), America/New_York across 2026-03-08 and 2026-11-01, Europe/London; labels.

### Task 3: Free slots (`lib/booking/slots.ts`)
- `freeSlots(rules, busy[{start,end}], now, range?) → string[]` (ISO UTC starts).
- Tests: weekly hours, step = length, gap around busy blocks, notice, days ahead, a slot ending after closing is dropped, DST day, `firstN(slots, 3)` spreads over different days when possible.

### Task 4: Google client (`lib/booking/mime.ts`, `lib/booking/google.ts`)
- `buildMime({from,to,subject,text,html})` → base64url; non-ASCII subject as `=?UTF-8?B?…?=`.
- `authUrl(conn, redirect, state)`, `exchangeCode`, `accessToken()` (memory cache until expiry − 60 s), `freeBusy`, `insertEvent` (Meet via `conferenceData.createRequest`, `conferenceDataVersion=1`, `sendUpdates=all`), `deleteEvent`, `sendMail`, `whoAmI`, `listCalendars`.
- `invalid_grant` → sets `db.google.error` and throws `GoogleError("Google access was removed. Reconnect Google in Settings.")`.
- Tests with stubbed fetch: request URLs/bodies, token caching, refresh, invalid_grant, Arabic subject.

### Task 5: Calendar ports + booking (`lib/booking/calendar.ts`, `lib/booking/book.ts`)
- `CalendarPort { free(from,to): Promise<string[]>; create(b): Promise<{eventId?, meetUrl?}>; remove(eventId) }`; `calendarFor(db, mode: "live" | "dry")` → Google | Demo | DryRun.
- `createBooking(db, port, input)`: validates slot ∈ fresh `free()`, no overlapping confirmed booking, creates event, saves Booking + contact (email, name, stage booked), returns booking. `cancelBooking`, `rescheduleBooking`.
- Tests: double booking refused ("That time was just taken. Pick another."), DryRun leaves Google untouched, contact updated, cancel removes the event.

### Task 6: Emails (`lib/booking/email.ts`) + scheduler
- Templates: confirm, remind24, remind1, owner, cancelled (plain words, Meet link, manage link).
- `dueEmails(db, now)` and `sendDueEmails(db, now, send)`; demo mode stores previews on the booking (`previews[]`) instead of sending.
- Scheduler `tick()` also runs it (cheap check first).
- Tests: confirmation once, reminders at the right time, skipped when booked late, none after cancel, failures retried next tick (not marked sent).

### Task 7: Agents book in the chat
- `run-agent.ts`: tools `find_times`, `book_time` when `settings.booking.enabled`; `AgentResult.options`, `AgentResult.booking`; port passed in (`dry` for tests).
- `engine.ts`: posts options and the booking card; stage booked. `prompt.ts` / setter template: booking line.
- `demo.ts`: setter offers 3 times as buttons, asks for email, books.
- Tests: demo flow books with DryRun port, restricted when booking off, agent Test route passes `dry`.

### Task 8: API routes
- `app/api/google/{connect,callback,disconnect,calendars}`, `app/api/settings` (booking + public google status), `app/api/bookings` (list, cancel), `app/api/book/[slug]` (info, times, create), `app/api/book/manage/[token]`.
- `lib/booking/guard.ts`: honeypot, IP/email limits (pure, tested).
- Test: settings GET never contains secret/refresh token; guard limits.

### Task 9: Screens
- Settings → Google (guide + connect) and Booking sections; Bookings page + nav; `/book/[slug]`; `/book/manage/[token]`; booking card in Inbox, widget, test panel; Agents link hint.

### Task 10: Verify, docs, review
- Browser on a production build: demo calendar end to end (chat + page + manage + reminders preview), light/dark, phone width; mocked-Google path covered by tests. Real Google check is the user's (checklist in README) since it needs their Google account.
- Docs: AGENTS.md map + "Add a calendar provider" recipe, README "Booking" + Google setup, CONTRIBUTING.
- Whole-branch review against Review focus; ledger + dashboard.
