# Changelog

All notable changes to DM AI CHAT. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Instagram, Messenger and WhatsApp work for real.** A guided setup in Channels checks your Meta keys, shows the webhook details to paste,
  and says "Live" only after a real message arrived. DMs, comments, story replies, mentions and button taps reach your agents and automations;
  replies go back out within Meta's rules (24-hour window, one private reply per comment, button and length limits).
- **Instagram through Composio**, for people who already connected it there: no Meta app needed. The app looks for new messages itself and stays
  within the number of Composio calls you choose.
- **Claude, ChatGPT and other agents can run the app** through MCP (`/mcp`): 53 tools for chats, contacts, agents, automations, knowledge, bookings, email and
  settings. They sign in and you choose full control or look only, or you make an access key. Settings → Claude & ChatGPT shows how, and what they changed.
- **Answer on your ChatGPT plan**: "Continue with ChatGPT" in Settings → Your AI, no API key. A preview by OpenAI.
- **Connect an agent you built yourself** (n8n, Make, your own code) by URL. The format is in the README.
- **AI setup that checks itself**: a key is tested before it's saved, the model list comes from your account, "Test connection" shows a real reply,
  and errors say what to do about them.
- **Automation templates**, and a "things to fix" list in the editor. Steps light up on the canvas as you test.
- Messages that couldn't be delivered say why in the Inbox, with **Try again**.
- **One command to deploy next to your other sites** when Traefik already serves them (`scripts/deploy-behind-traefik.sh`).
- GitHub Actions CI: typecheck, lint, tests and a production build on every push and pull request.
- Issue forms (bug report, feature request) and a pull request template.
- This changelog.

### Changed
- **"Connect your AI" is now a required step in Get started.** It's done when a switched-on agent uses a connected AI, not when a key is saved.
- **Agents start every reply from your real free times** and today's date when booking is on, and a time they name gets a button.
  Smaller models used to make times up. With booking off, they share your booking link instead.
- Replies are sent as plain text: no `**stars**`, and a link instead of `[Booking Link]`.
- The Email screen warns you when links in your emails (unsubscribe included) point to an address only this computer can open.
- One slow AI reply no longer keeps other customers waiting: each chat has its own queue.
- Automations made with "Build with AI" or a template start switched off, so nothing goes live untested.
- An automation with a matching keyword now wins over one that answers everything, whatever order they're in.
- Comments and story mentions with no automation for them get no message. Before, the agent answered every one.
- The Inbox, Channels, Settings, Agents, Automations and website chat screens were reworked, including phones and dark mode.
- **Node.js 22.12 or newer is now required** (was documented as 20.9). PDF import in the knowledge library
  and the test runner don't work on Node 20, which reached end-of-life in April 2026. `package.json`,
  the README and the start script now say so.
- README and CONTRIBUTING clone commands point at the real repository instead of placeholders.

### Fixed
- `{name}` and other placeholders were sent as typed in "Send message", "Ask & save" and "Choice" steps. Now they're filled in,
  with "there" when the name isn't known yet.
- An automation connected back to an earlier step could send the same messages up to 50 times in a row. It now stops at the first repeat.
- Keywords match whole words in every alphabet. An Arabic keyword used to match inside longer words.
- The automation editor could say "Unsaved changes" right after opening, and showed long automations too small to read.
- **Build with AI** and the agent coach often failed on OpenRouter and OpenAI-compatible servers: the model was asked for JSON but never told
  which fields. It now gets the exact format, and models that can't take one get it in the prompt.
- "Cancel the call" did nothing right after moving a call: it was still pointing at the old one.
- Someone saved twice with one email address got a campaign twice, and unsubscribing covered only one of the two.
- An email from someone already in Contacts created a second contact, so sequences kept going after they replied.
- A new email could be missed for good if the connection dropped, or another email was deleted, while the inbox was being read.
- A tag typed in Contacts didn't start the sequence for that tag.
- "Ask & save" refused an answer like "sure, it's jess@example.com". It now saves the address or number in the sentence.
- Contacts accepted email addresses with typos, and its drawer stayed open after saving.
- "Fit" in the automation editor put the first and last steps right on the edges, and the test panel didn't scroll to new replies.
- The Channels page was wider than the screen on phones.
- Security updates for dependencies (`npm audit`: 0 known vulnerabilities).

## [1.0.0]

First public release.

### Added
- **AI agents** (DM Setter, Support, Sales, Custom) that run on your own OpenAI, Anthropic, OpenRouter, DeepSeek
  or any OpenAI-compatible key, or in demo mode with no key.
- **Inbox** for every channel, with a lead panel and handoff to a human ("Needs you").
- **Automation canvas** with branching, waits and follow-ups, a live test panel, and **Build with AI**.
- **Knowledge library**: website crawler, single pages, PDFs and pasted text, searched with BM25 in any language.
- **Booking** with Google Calendar, Meet links and Gmail confirmations and reminders.
- **Email**: templates, campaigns, sequences and an email inbox (Gmail, Resend, Brevo or SMTP).
- **Contacts** with tags, custom fields and CSV export.
- **Website chat** widget (one `<script>` tag).
- Optional app password, daily backups, `/api/health`, and a Docker setup for servers.
- One-click start for Windows (`start-windows.bat`) and Mac/Linux (`start.sh`).

[Unreleased]: https://github.com/ibrahembuilds/DM-Chat-ai/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/ibrahembuilds/DM-Chat-ai/releases/tag/v1.0.0
