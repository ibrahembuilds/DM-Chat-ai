# DM AI CHAT

[![CI](https://github.com/ibrahembuilds/DM-Chat-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/ibrahembuilds/DM-Chat-ai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-teal.svg)](LICENSE)

**Open-source AI agents that answer, qualify and sell in your DMs.**
Answer on your [ChatGPT plan](#answer-on-your-chatgpt-plan), or bring your own AI key: OpenAI, Anthropic, OpenRouter, DeepSeek, or any OpenAI-compatible server (Ollama, Groq, LM Studio). Or plug in [an agent you built yourself](#connect-an-agent-you-built-yourself).
And let [Claude, ChatGPT or any MCP agent](#let-claude-or-chatgpt-run-the-app) run the whole app for you.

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

- **Instagram, Messenger and WhatsApp**: connect them in Channels with a guided setup. DMs, comments, story replies and button taps go to your agents and automations, and replies go back out.
- **Your AI, checked**: continue with ChatGPT or paste a key, and see right away if it works and which models you can use. n8n, Make or your own code can answer too.
- **Run it from Claude or ChatGPT**: the app is also an MCP server. Ask Claude to read your chats, reply, build and test automations, change your agents or prepare a campaign. You choose full control or look only.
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
- **Automation templates** to start from (comment to get the link, and more). The editor lists what still needs fixing before you switch one on.
- **Booking in the DM**: setters check your Google Calendar, offer free times as buttons, and book the call with a Google Meet link. Customers get a confirmation and reminders from your own Gmail, with links to move or cancel. A public booking page and a Bookings screen come with it. Works on a sample calendar until you connect Google.
- **Replies in the customer's language**, automatically.
- **Build with AI**: describe an automation in plain words (*"When someone comments LINK, send the shop link, ask for their email, tag them lead, then Leo takes over"*), test the result, then switch it on.
- **Live test panel** next to every automation: chat as a customer and watch each step light up on the canvas. Nothing is saved.
- **Contacts**: everyone who messages you is saved automatically, with emails, phones, tags and custom fields collected by automations and agents. Search, edit, and export to CSV.
- **Handoff**: agents call a `handoff_to_human` tool when unsure, and the chat lands in **Needs you**.
- **Website chat** with one `<script>` tag.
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
2. **Connect your AI**: Settings → Your AI → continue with ChatGPT, or paste an OpenAI, Anthropic, OpenRouter or DeepSeek key, and choose which agents use it. Until then, agents answer with simple demo replies.
3. **Send a test message** in Channels → Test console, and watch your agent reply.
4. **Go live where your customers write**: your website, Instagram, Messenger or WhatsApp (Channels).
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

Set a password in **Settings → Security** (or the `DMAICHAT_PASSWORD` environment variable). Without one, anyone who can open the app can read your chats and change your settings. Customers' pages (website chat, booking page, unsubscribe and email links) and Meta's webhooks never ask for it. Forgot the password? Delete `.data/auth.json` on the server.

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
- **Traefik already serves your sites (Coolify installs it):** ports 80 and 443 are taken, so skip Caddy. Point your domain at the server, then run this as root. It joins the Traefik you have, asks for a password once, and leaves your other sites alone:

  ```bash
  git clone https://github.com/ibrahembuilds/DM-Chat-ai.git /opt/dm-ai-chat && bash /opt/dm-ai-chat/scripts/deploy-behind-traefik.sh chat.yourbusiness.com
  ```

  To update: `cd /opt/dm-ai-chat && git pull && bash scripts/deploy-behind-traefik.sh`. The app won't show up in Coolify's dashboard.
- **From Coolify's dashboard instead:** add a **Public Repository**, choose the **Dockerfile** build pack and port `3000`, and set your https domain, `DMAICHAT_PASSWORD` and `DMAICHAT_URL`. Two settings protect your data: under **Persistent Storage** add a **Volume Mount** with the destination `/app/.data` (without it, every update starts empty), and set **Container naming** to **Consistent name (no rolling updates)**, because Coolify otherwise runs the old and the new copy side by side during an update.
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

| | What you need |
|---|---|
| **Website** | Nothing. Copy one line of code from **Channels** to your site. |
| **Email** | Gmail, connected in Settings (see [below](#booking-with-google-calendar-and-gmail)). |
| **Instagram** | A professional account (Business or Creator), and either [Composio](#instagram-through-composio) (no Meta app) or a Meta app. |
| **Messenger** | A Facebook Page and a Meta app. |
| **WhatsApp** | A Meta app with a WhatsApp number (Meta gives you a test number). |

![Channels](docs/screenshots/channels.png)

### Connect Instagram, Messenger or WhatsApp with your own Meta app

Meta sends messages only to a public https address, so [put the app online](#put-it-online) first.
Then open **Channels → Connect** and follow the four steps on screen:

1. **Paste the keys** from your app at [developers.facebook.com/apps](https://developers.facebook.com/apps). They're checked with Meta right away, and you see which account they belong to.
2. **Tell Meta where to send messages**: copy the callback URL and verify token into your Meta app, and tick the events the screen lists.
3. **Send a test message.** The channel says **Live** only after a real message has arrived.
4. **Open it to all customers.** Publish your Meta app. **Instagram:** needs a verified business to publish, but no App Review if the app only serves your own account, except for comments, which need Advanced Access ([Meta's table](https://developers.facebook.com/documentation/instagram-platform/app-review)). **Messenger:** App Review (Advanced Access); until then only people with a role on your Meta app can reach your agents. **WhatsApp:** your own number.

Rules Meta sets, which the app follows for you:

- **24 hours.** You can answer someone for 24 hours after their last message. The Inbox shows when that time is up. After it, WhatsApp only allows approved templates, which this app doesn't send.
- **Comments.** One private reply per comment, within 7 days. The next message has to wait until the person answers, so the "Comment to get the link" template asks first and sends the link when they reply.
- **Buttons.** Instagram and Messenger show up to 13. WhatsApp shows 3 as buttons and up to 10 as a list. Longer lists are sent as text.
- **Tokens.** Instagram tokens last 60 days and are renewed for you while the app runs. WhatsApp and Messenger tokens can't be renewed from here: if yours has an end date, paste a new one before then.
- **Tell people it's automated.** Meta asks for this, and some places (California, Germany) require it by law.

An agent with no AI connected never answers here: demo replies are only for trying the app, so those chats go to **Needs you**.
Comments and story mentions only get an answer if one of your automations listens for them.

If a message can't be delivered, the Inbox says why, with a **Try again** button.
Answer from the Instagram or Messenger app yourself and the agent steps back in that chat.

### Instagram through Composio

Already connected Instagram in [Composio](https://dashboard.composio.dev)? Then you don't need a Meta app. Pick **Through Composio** in
**Channels → Instagram**, paste your **consumer key** (Composio shows it in the setup for AI clients; keys that start with `ak_` or `uak_` are
developer keys and don't work here), and send yourself a test message.

What's different from your own Meta app:

| | Through Composio | Your own Meta app |
|---|---|---|
| New messages | The app looks for them. With the default 8,000 calls a month: about every 2 minutes while a chat is going, every 7 when it's quiet. More calls means shorter waits | Arrive at once |
| Direct messages, story replies, story mentions | Yes | Yes |
| Comments | No | Yes |
| Buttons | Sent as a list the customer answers by typing | Real buttons |
| Limit | Every look and every reply is one Composio call. Their free plan has 10,000 a month, shared with everything else you use it for. You choose how many this app may use. | No calls to count |

If the very first reply doesn't go out, ask the person to write once more: Composio switches message access on with the first call.

## Let Claude or ChatGPT run the app

DM AI CHAT is an [MCP](https://modelcontextprotocol.io) server at `https://your-domain/mcp`. Connect the assistant you already use, and it can do your work here:
*"Who's waiting for me? Answer the easy ones"*, *"When someone writes PRICE, ask what they need and offer a call. Test it, then switch it on"*.

**Settings → Claude & ChatGPT** shows your address and the steps for each app:

- **Claude** (web, desktop, phone): Customize → Connectors → Add → Add custom connector, paste the address, connect.
- **ChatGPT**: Plugins → + → Add custom MCP server, paste the address, choose OAuth, then create it as a plugin.
- **Claude Code**: `claude mcp add --transport http dm-ai-chat https://your-domain/mcp`, then `/mcp` to sign in.
- **Anything else that speaks MCP** (Cursor, n8n, your own code): the same address, with a sign-in or an access key you make in Settings.

You log in with your app password and choose **Full control** or **Look only**. Claude and ChatGPT connect from their own servers, so the app has to be
[online with https](#put-it-online). Claude Code on the same computer also works with `http://localhost:3000/mcp`.

What it can do: overview; read, answer and sort chats; contacts; agents (change, try, review); automations (build, test, switch on); knowledge; bookings; email
templates, campaigns and sequences; settings; and which AI model each agent uses.

What only you can do, in the app: passwords and access keys, connecting accounts (channels, Google, AI), and uploading PDFs. Keys and tokens are never shown to a connected app.

Good to know: with full control it can write to real customers and send campaigns, so let it ask you before it sends. Settings lists what each app changed, and lets you
remove it. A new app password disconnects all of them.

## Answer on your ChatGPT plan

**Settings → Your AI → ChatGPT plan → Continue with ChatGPT.** Your agents then answer customers on the ChatGPT Go, Plus, Pro or Business plan you already have. No API key.

1. Sign in to ChatGPT in the tab that opens, and allow DM AI CHAT to use your plan.
2. Running on your own computer? You're done. Running on a server? OpenAI always sends you back to `127.0.0.1`, your own computer, so the browser shows a page that can't open.
   That's expected: copy that page's address and paste it into the app.
3. Pick a model and the agents that use it.

- Every answer counts toward your plan's usage, together with what you use in ChatGPT itself. When the limit is reached, new chats go to **Needs you**. See and limit it in
  [ChatGPT → Settings → Usage](https://chatgpt.com/settings/usage). For many customers a day, an API key is the steadier choice.
- OpenAI calls this [a preview for open-source apps you run yourself](https://developers.openai.com/siwc/token-sharing-open-source). Selling or hosting the app for others? Then OpenAI wants to hear from you first.
- **A Claude Pro or Max plan can't be used this way.** [Anthropic doesn't allow it](https://code.claude.com/docs/en/legal-and-compliance) in other apps. For Claude as the one who answers, use an Anthropic API key.
  Claude can still run the app through MCP, see above.

## Connect an agent you built yourself

Already have an agent in n8n, Make or your own code? In **Settings → Your AI**, pick **My own agent**, paste its URL, and choose
which agents it answers for. The Inbox, automations, handoff and every channel keep working; your agent writes the replies.

For each customer message, the app sends a `POST` with JSON. If you set a secret, it comes along as `Authorization: Bearer <secret>`.

```json
{
  "event": "dm_ai_chat.message",
  "mode": "reply",
  "test": false,
  "agent": { "id": "…", "name": "Ava", "role": "support", "goal": "…", "instructions": "…", "tone": "friendly", "knowledge": "…", "link": "…" },
  "business": { "name": "…", "info": "…" },
  "conversation": { "id": "…", "channel": "instagram", "customer": "maya.fit", "stage": "new", "notes": "" },
  "contact": { "name": "Maya", "email": "", "phone": "", "tags": [], "fields": {} },
  "message": "Do you ship to Spain?",
  "messages": [{ "role": "user", "content": "Do you ship to Spain?", "at": "2026-01-31T09:00:00.000Z" }]
}
```

- `messages` holds the last 40 messages of the chat. Use `conversation.id` as the memory key if your agent keeps its own.
- `test` is `true` in test panels. Don't book, charge or save anything then.
- `mode` is `draft` when you click **Draft with …** in the Inbox: the text goes into your reply box, not to the customer.

Answer within 60 seconds with JSON. Only `reply` is needed:

```json
{
  "reply": "Yes, 3 to 5 days to Spain. Want the link?",
  "buttons": ["Yes please", "Not now"],
  "handoff": false,
  "stage": "qualified",
  "note": "Lives in Spain",
  "contact": { "name": "Maya", "email": "maya@example.com" }
}
```

`"handoff": true` moves the chat to **Needs you** (add `handoffReason` to say why). `stage` is one of `new`, `qualified`, `booked`, `won`, `lost`.
Plain text works too, and so do `text`, `output`, `message` or `answer` in place of `reply`, alone or in a list.

- **n8n**: start with a **Webhook** node (method POST) and set *Respond* to **When Last Node Finishes**. An AI Agent node at the end already answers with `output`. Use the production URL and switch the workflow on.
- **Make**: start with a **Custom webhook** and end with a **Webhook response** module.

If your agent fails or takes too long, the customer never sees an error: the chat goes to **Needs you** with the reason.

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
automations every 15 seconds, sends booking and campaign emails, reads the email inbox, renews the Instagram token and makes the daily backup.
`GET /api/cron` runs the same work on demand, if you'd rather trigger it from an outside timer.

## Data and privacy

Everything is stored in `.data/db.json` on your server, including API keys and channel tokens (they're never sent to the browser).
Your ChatGPT sign-in is in `.data/chatgpt.json` and the apps you connected in `.data/mcp.json` (their tokens only as hashes). The daily backup copies both.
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
