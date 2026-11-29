# DM AI CHAT

[![CI](https://github.com/ibrahembuilds/DM-Chat-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/ibrahembuilds/DM-Chat-ai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-teal.svg)](LICENSE)

**Open-source AI agents that answer, qualify and sell in your DMs.**
Bring your own AI key: OpenAI, Anthropic, OpenRouter, DeepSeek, or any OpenAI-compatible server (Ollama, Groq, LM Studio).

| | |
|---|---|
| **DM Setter** | Starts the conversation, asks qualifying questions one at a time, and books the call. |
| **Customer Support** | Answers from your business info and hands anything tricky to you. |
| **Sales Agent** | Recommends the right product, handles doubts honestly, and shares the checkout link. |
| **Custom** | Write your own goal and steps. |

Run as many agents as you like. Each one has its own name, color, model, instructions and knowledge.
Pick which agent answers first on each channel, or let an automation hand the chat to a specific agent.

![A customer DMs a question, the agent answers, and the chat lands in the Inbox](docs/demo.gif)

![Inbox](docs/screenshots/inbox.png)
![Automation canvas](docs/screenshots/canvas.png)

## Features

- **Inbox** for every channel, with a lead panel: agent, stage (New → Qualified → Call booked → Won), and notes the agent keeps.
- **Agents** with Setup, Model, Test and **Improve** tabs. The AI coach reads recent chats and suggests exact edits you apply in one click.
- **Automation canvas** (like n8n): drag nodes, connect them, and branch. Nodes: Send message, Ask & save, **Choice** (buttons, one path each), **If / else**, **Wait / follow up**, Add tag, Set stage, **Send to app** (Google Sheets, Zapier, Make, CRM), Agent takes over, Send to me.
- **Follow-ups**: nudge leads who go quiet ("wait 1 day, only if they don't reply"). Cancelled automatically when they answer.
- **Overview**: conversations, auto-handled rate, calls booked, emails captured, lead pipeline, top automations and agents.
- **Knowledge library**: teach agents from your website (crawls up to 200 pages), single pages, PDFs and pasted text. Agents answer from it, show their sources in the Inbox, and hand the chat to you when the answer isn't there. Choose which agents use each source, and try a question to see exactly what an agent would find. Works across languages (English, Arabic, Chinese, Japanese, Thai and more).
- **Email**: send from Gmail, Resend, Brevo or any SMTP server. Design reusable **templates** (headings, text, buttons, images, `{name}` placeholders) with a live preview. Send **campaigns** to a group (by tag, stage or channel) in safe daily batches, with open and click counts. Run **sequences** (welcome → tips → offer, with waits) that stop when people reply, book or buy. Every bulk email has an unsubscribe link, and unsubscribed people are never emailed.
- **Email inbox**: customer emails to your Gmail show up in the Inbox next to DMs; your agents (or you) reply by email in the same thread.
- **Automations you can shape**: choose which chats each trigger listens on (e.g. only WhatsApp), remove a connection with its ×, undo a deleted step, duplicate or delete automations from the list.
- **Google steps in automations**: Send email (Gmail), Offer booking (calendar times as buttons, books the call), Add to Sheet (a Google Sheet the app creates for you) and Calendar event (a reminder for you). Placeholders like `{name}` and `{goal}` fill in the contact's details. Test runs never send anything.
- **Booking in the DM**: setters check your Google Calendar, offer free times as buttons, and book the call with a Google Meet link. Customers get a confirmation and reminders from your own Gmail, with links to move or cancel. A public booking page and a Bookings screen come with it. Works on a sample calendar until you connect Google.
- **Replies in the customer's language**, automatically.
- **Build with AI**: describe an automation in plain words (*"When someone comments LINK, send the shop link, ask for their email, tag them lead, then Leo takes over"*) and save the result in one click.
- **Live test panel** next to every automation: chat as a customer and watch each step run. Nothing is saved.
- **Contacts**: everyone who messages you is saved automatically, with emails, phones, tags and custom fields collected by automations and agents. Search, edit, and export to CSV.
- **Handoff**: agents call a `handoff_to_human` tool when unsure, and the chat lands in **Needs you**.
- **Website chat** with one `<script>` tag. Instagram, Messenger and WhatsApp plug into the same engine (see below).
- **Test console** to play the customer before going live.
- **Demo mode** works with no key at all.
- Light and dark mode, works on phones.

## Quick start

You need **Node.js 22.12 or newer** ([download the LTS version](https://nodejs.org)). Nothing else: no database, no account, no AI key to try it.

**Mac / Linux, one command:**

```bash
git clone https://github.com/ibrahembuilds/DM-Chat-ai.git && cd DM-Chat-ai && ./start.sh
```

**Windows:** download this project, unzip it, and double-click **`start-windows.bat`**.

The first start takes a few minutes (it installs and prepares the app). Then your browser opens at http://localhost:3000.
Next time it starts in seconds. Keep the window open while you use it.

**Then follow "Get started"** at the top of the sidebar. It ticks itself off as you go:

1. **Tell your agents about your business** (Settings → Business info).
2. **Connect your AI** (optional): Settings → AI providers → paste an OpenAI, Anthropic, OpenRouter or DeepSeek key. Without one, agents run in demo mode.
3. **Send a test message** in Channels → Test console, and watch your agent reply.
4. **Add the chat to your website** with one line of code (Channels).
5. Optional: teach agents from your website or PDFs (Knowledge), and connect Google for booking and email.

When you're ready for real customers, **Get started → Remove sample chats** clears the demo chats (a backup is saved first).

### Other ways to run it

| | |
|---|---|
| Any terminal | `npm run launch` (same as the start files) |
| Developers | `npm install` then `npm run dev` |
| A server | See **[Put it online](#put-it-online)** below |

Your data (chats, contacts, settings, keys) is saved in the `.data` folder. A copy is made automatically every day (see below).

### Before you put it online

Set a password in **Settings → Security** (or the `DMAICHAT_PASSWORD` environment variable). Without one, anyone who can open the app can read your chats and change your settings. Customers' pages (website chat, booking page, unsubscribe and email links) never ask for it. Forgot the password? Delete `.data/auth.json` on the server.

## Put it online

DM AI CHAT is one small server plus a data folder. Run it on any Linux server (VPS) with Docker: 1 CPU and 1 GB of memory is plenty for one business.

**1. Start it**

```bash
git clone https://github.com/ibrahembuilds/DM-Chat-ai.git dm-ai-chat && cd dm-ai-chat
cp .env.example .env            # set DMAICHAT_PASSWORD (8+ characters) and DMAICHAT_URL=https://chat.yourbusiness.com
mkdir -p .data && sudo chown 1000:1000 .data   # the app runs as a normal user, not root
docker compose up -d --build
```

On a server the app is **locked until a password is set**: without `DMAICHAT_PASSWORD` it only shows a page saying so.
It starts with no sample chats or contacts (`DMAICHAT_NO_SAMPLES=1`). Add your AI keys in Settings, or in `.env`.

**2. Give it an https address**

Point a domain (e.g. `chat.yourbusiness.com`) at the server, then put [Caddy](https://caddyserver.com) in front. It gets and renews the certificate by itself.
`/etc/caddy/Caddyfile`:

```
chat.yourbusiness.com {
	reverse_proxy 127.0.0.1:3000
}
```

The container only listens on `127.0.0.1:3000`, so nobody can reach it without https. (nginx works too; pass `X-Forwarded-Proto`.)
Behind https, login cookies are marked Secure, and the website chat, booking links and emails use your https address.

**3. Finish in the app**

Open `https://chat.yourbusiness.com`, log in, and follow **Get started**. The last two steps check the password and the https address.
If you use Google, add `https://chat.yourbusiness.com/api/google/callback` as the redirect URI in Google Cloud.

**Health check.** `GET /api/health` answers `{"ok":true,"version":"1.0.0"}`, or 503 if the data folder can't be written. Docker uses it already; point an uptime monitor at it too.

**Backups.** Every day the app copies `db.json`, `knowledge.json` and `auth.json` into `.data/backups/<date>/` and keeps the last 14 days.
They sit on the same disk, so also copy `.data` somewhere else now and then (e.g. `rsync`, or your host's snapshots).
To restore: `docker compose down`, copy the files from a backup folder back into `.data`, `docker compose up -d`.

**Updates.** `git pull && docker compose up -d --build`. Your data stays in `.data`; older data is upgraded on start, with a copy saved first.

**Settings** (in `.env`):

| | |
|---|---|
| `DMAICHAT_PASSWORD` | Required with Docker. Change it here to change the password (everyone is logged out) |
| `DMAICHAT_URL` | Your public https address, used for the website chat, booking links and emails |
| `DMAICHAT_NO_SAMPLES` | `1` (default with Docker) starts empty; `0` adds sample chats to try things out |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, … | Optional; you can also add keys in Settings |

**Limits to know**

- **Run one copy.** Data is one file on disk, and the login and chat rate limits live in memory. Two copies behind a load balancer would overwrite each other.
- **Not for serverless hosting** (Vercel, Netlify, Lambda): they don't keep files between requests, so the data would disappear. Use a server, or swap `lib/store.ts` for a database (see AGENTS.md).
- **Without Docker:** `npm ci && npm run build && npm start` with Node 22.12+, behind the same Caddy setup. Set `DMAICHAT_REQUIRE_PASSWORD=1` so it stays locked until a password is set, and run it with a process manager (systemd, pm2).

## How it works

```
customer message
   │
   ▼
lib/engine.ts ── waiting for an "Ask & save" answer? ──► save to contact, continue the flow
   │
   ├── automation matches? ──► run steps: message · ask · tag · stage · agent · send to me
   │
   ▼
assigned agent (or the channel's default) ── lib/ai/run-agent.ts
   │   tools: update_lead(stage, note) · handoff_to_human(reason)
   ▼
reply saved ──► Inbox · lead stage updated · "Needs you" if handed off
```

The project structure, conventions and step-by-step recipes (add a provider, add a tool, connect a channel,
use a real database) are in **[AGENTS.md](AGENTS.md)**. It's written so both people and AI coding assistants
can find their way around quickly.

## Channels

The website chat works out of the box. Instagram, Messenger and WhatsApp need a Meta developer app and webhooks:
receive the platform's webhook, call `handleIncoming()` from `lib/engine.ts`, and send the new replies back through
the platform's API. See *Connect a real channel* in AGENTS.md. Contributions welcome!

## Speed

Data is cached in memory and every API response carries an ETag, so polling an unchanged inbox costs a
`304` with 0 bytes. Measured with 2,000 chats (9.7 MB of data): inbox list ~15 ms, contacts ~30 ms, a new
message saved in ~150 ms. The real limit is the AI model's reply time, not the server.

## Booking with Google Calendar and Gmail

Turn it on in **Settings → Booking**. Until Google is connected, calls go on a sample calendar and emails show up in **Bookings**.

To connect Google (once, about 10 minutes), follow the steps in **Settings → Google Calendar and Gmail**:

1. Create a project in Google Cloud and turn on the Google Calendar API and the Gmail API.
2. In Google Auth Platform, choose **External**, then **Publish app** (in testing mode Google signs you out every 7 days).
3. Create a **Web application** client with the redirect URI shown in Settings, and paste the Client ID and secret into Settings.
4. Click **Connect Google**. Google warns that the app isn't verified: it's your own app, so click **Advanced → Go to**.

Permissions asked: create calendar events, read your calendars' busy times, send email as you, and open only the Google Sheets the app creates.
For the Add to Sheet step, also turn on the **Google Sheets API** (Settings tells you if you need to reconnect). The tokens stay in `.data/db.json`.
On a real domain, set **This app's web address** in Settings → Booking so links in emails point to it.

## Follow-ups (Wait nodes)

`npm start` runs a small scheduler (`instrumentation.ts` → `lib/scheduler.ts`) that continues waiting
automations every 15 seconds, sends booking and campaign emails, reads the email inbox and makes the daily backup.
`GET /api/cron` runs the same work on demand, if you'd rather trigger it from an outside timer.

## Data and privacy

Everything is stored in `.data/db.json` on your server, including API keys (they're never sent to the browser).
The knowledge library lives next to it in `.data/knowledge.json`. The crawler only fetches public addresses,
respects `robots.txt`, stays on your site, and waits between pages.
That's fine for self-hosting a single business. For anything bigger, replace `lib/store.ts` with a real database.

> **Windows + OneDrive:** `next dev` can't watch files reliably inside a OneDrive folder.
> Develop from a normal folder, or use `npm run build && npm start`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [changelog](CHANGELOG.md). Run `npm run check` (typecheck, lint and tests) before opening a pull request.
Run the tests alone with `npm test`.

## License

[MIT](LICENSE)
