# Email system + automation upgrades: design

Status: approved by the user on 2026-11-27 ("do it all"). Built in order A → E, each with tests, a build and a browser check.

## A. Automation upgrades
- `Automation.channels?: Channel[]`: which chats the trigger listens on (empty = every channel the trigger supports). Trigger panel: checkboxes with channel logos.
- Connections: an × button on each connection removes it; a removed step can be brought back with **Undo** (last delete).
- Automations list: Duplicate (copy starts off) and Delete on each row.

## B. Email foundation + templates
- `Db.email` (server-only): `provider` gmail | resend | brevo | smtp, from name/email, reply-to, footer address, open/click tracking on/off, daily limit; provider keys (Resend, Brevo) or SMTP host/port/user/password. Settings → Email card with **Send test email**.
- `lib/email/send.ts` `sendEmail(db, mail, { bulk })`: one function for every provider (Gmail API, Resend API, Brevo API, SMTP via nodemailer).
- Bulk email (campaigns, sequences) adds: unsubscribe link + `List-Unsubscribe` headers, footer with the business address, and is never sent to unsubscribed/bounced contacts. `Contact.emailStatus` (subscribed | unsubscribed | bounced). Unsubscribe page `/u/<token>` (signed per contact with `Db.secret`).
- `EmailTemplate { id, name, subject, blocks }` with blocks heading | text | button | image | divider; rendered to email-safe HTML + plain text; placeholders `{name}`, `{email}`, `{goal}`… **Email** screen (nav) with Templates tab: block editor + live preview. The Send email automation step can use a template.

## C. Email inbox
- New channel `email`. Gmail read access (`gmail.readonly`, one reconnect). Every minute the scheduler reads new inbox messages via Gmail history; skips your own mail, auto-replies, newsletters (`List-Unsubscribe`/`Auto-Submitted`/no-reply senders). Each sender is a contact; each thread a chat. Quoted replies are cut off.
- Agent, automation and your own replies on email chats go out through Gmail in the same thread (`threadId`, `In-Reply-To`, `References`, "Re:" subject).
- Pick which agent answers email in Channels, like other channels.

## D. Campaigns
- `Campaign`: name, template, audience (tags / stages / channels, any|all), status draft | scheduled | sending | sent | paused, recipients with status, stats (sent, failed, opened, clicked, unsubscribed).
- Scheduler sends in small batches within the daily limit (Gmail default 400/day). Open pixel `/api/t/o/<token>`, click redirect `/api/t/c/<token>` (signed; only links that are in the email).
- Campaigns tab: list with stats; editor with audience count, preview, send test to me, send now or schedule, pause.

## E. Sequences
- `Sequence`: name, on/off, steps (wait + template), join when a tag is added (`Contact.tagsAddedAt`) or via a new automation step "Add to sequence"; stops on reply, call booked, won, unsubscribe.
- Scheduler sends due steps. Sequences tab: list, editor, people in it with status.

## Rules
Test runs never send email. Secrets never reach the browser. Plain-language UI, design tokens, light/dark, phone width.
