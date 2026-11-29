# Contributing

Thanks for helping make DM AI CHAT better! Small, focused pull requests are the easiest to review.

## Get started

```bash
git clone https://github.com/<your-username>/DM-Chat-ai.git
cd DM-Chat-ai
npm install
npm run dev
```

No API key is needed. The app runs in demo mode with sample data. Delete `.data/` to reset it.

## Before you open a pull request

1. Read [AGENTS.md](AGENTS.md). It maps the code and has recipes for common changes.
2. Run `npm run check` (typecheck + lint + tests) and `npm run build`. Add a test in `tests/` for new logic (`npm test` runs them). Tests can't reach the internet: stub `fetch` (see `tests/booking/google.test.ts`).
3. Try your change in the browser, in both light and dark mode, and at phone width.
4. In the PR, describe what changed and how you tested it. Add a screenshot for UI changes.

## Good first contributions

- A new AI provider (Mistral, Groq, Gemini direct…). See "Add an AI provider" in AGENTS.md.
- A new agent tool, e.g. looking up an order status.
- Real Instagram / WhatsApp webhooks. See "Connect a real channel".
- A database adapter for `lib/store.ts`.
- Semantic search for the knowledge library. See "Swap in embeddings" in AGENTS.md.
- Word (.docx) or Notion import for the knowledge library.
- An Outlook calendar for booking. See "Add a calendar provider" in AGENTS.md.
- Translations of the UI.

## Using AI to help

This repo is set up for AI coding assistants. `AGENTS.md` (and `CLAUDE.md`, which imports it) tells them how the
code is organized. A good prompt: *"Read AGENTS.md, then add a Groq provider following the recipe."*

## Code of conduct

Be kind and assume good intent. Harassment of any kind isn't welcome.
