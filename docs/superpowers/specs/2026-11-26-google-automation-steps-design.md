# Google steps in automations: design

Status: approved by the user on 2026-11-26 ("apooroved"). Builds on booking Part 1 (`docs/superpowers/specs/2026-11-26-google-booking-design.md`).

## Intent

Owners build flows on the canvas that use their own Google account: email a lead from Gmail, offer and book a call,
log every lead in a Google Sheet, and put follow-up reminders on their calendar. No Zapier needed.

## Steps

| Type | Fields | Paths | Live run |
|---|---|---|---|
| `gmail` "Send Gmail email" | `to: "contact" \| "me"`, `subject`, `body` | out | `sendMail`; skipped with a note when the contact has no email |
| `book` "Offer booking times" | `question` | `booked`, `other` | posts 3 free times as buttons and waits; a tapped time books it (asks for the email first if missing); anything else → `other`; no free times → `other` at once |
| `sheet` "Add row to Google Sheet" | `title`, `sheetId`, `sheetUrl` | out | appends: date, name, email, phone, channel, handle, tags, stage, other answers |
| `event` "Add Calendar event" | `title`, `amount`, `unit`, `lengthMin` | out | event on the owner's calendar, no attendees, starts after the delay |

- Placeholders `{name}`, `{email}`, `{phone}`, `{channel}` and any saved field (`{goal}`) in gmail subject/body and event title.
- **Test panel** (dry run): never calls Google; the trace says what would happen.
- **Google not connected**: a system note in the chat ("Email not sent: connect Google in Settings") and the flow continues. `book` uses the demo calendar like agents do.
- **Sheets**: scope `drive.file` (only files the app creates). "Create sheet" in the step's panel calls `POST /api/google/sheets`, which creates the spreadsheet with a header row. Granted scopes are stored on the connection; Settings asks to reconnect when Sheets access is missing. The setup guide adds "Google Sheets API".
- **Build with AI** knows the four steps (schema + demo parser keywords: email, sheet, book/call, remind).

## Anti-goals

- A test run that emails, books, writes a row or adds an event.
- Access to the owner's other Drive files.
- A Google failure stopping the rest of the flow (log it, keep going).
