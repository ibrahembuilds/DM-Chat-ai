# Changelog

All notable changes to DM AI CHAT. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- GitHub Actions CI: typecheck, lint, tests and a production build on every push and pull request.
- Issue forms (bug report, feature request) and a pull request template.
- This changelog.

### Changed
- **Node.js 22.12 or newer is now required** (was documented as 20.9). PDF import in the knowledge library
  and the test runner don't work on Node 20, which reached end-of-life in April 2026. `package.json`,
  the README and the start script now say so.
- README and CONTRIBUTING clone commands point at the real repository instead of placeholders.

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
