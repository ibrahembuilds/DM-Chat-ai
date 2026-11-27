<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working on DM AI CHAT

This guide is for anyone changing the code, human or AI coding assistant (Claude Code, Cursor, Codex…).
Read it before making changes. It explains where things live and how to do the common tasks.

## What the product does

Customers message a business (Instagram, Messenger, WhatsApp, website chat). **AI agents** answer them:
a **DM Setter** qualifies leads and books calls, **Support** answers questions, **Sales** recommends and closes.
When an agent can't help, it hands the chat to a human in the **Inbox**. Agents run on the user's own
AI keys (OpenAI, Anthropic, OpenRouter, DeepSeek, or any OpenAI-compatible server), or in demo mode with no key.

## Map of the code

| Path | What it is |
|---|---|
| `lib/types.ts` | **Start here.** Every data shape: Agent, Provider, Contact, Conversation, Automation + Step, Settings |
| `lib/engine.ts` | What happens when a customer sends a message: runs automation steps, waits for "Ask & save" answers, then the agent, then handoff. Returns a step-by-step trace |
| `lib/flows.ts` | Automation node types: names, colors, output paths (`outputsOf`), defaults, auto-layout |
| `lib/scheduler.ts` + `instrumentation.ts` | Every 15 s: continues automations paused on a Wait node and sends due booking emails (`/api/cron` for serverless) |
| `lib/http.ts` | `cachedJson()`: ETag + 304 for GET routes. `readJson()` + `invalidJson()`: read request bodies without crashing on bad JSON. Use them in every route |
| `lib/setup.ts` + `app/(app)/start` | The "Get started" checklist (worked out from the data) and "Start fresh" (clears chats after a backup) |
| `scripts/start.mjs` + `start-windows.bat` + `start.sh` | One-click start for non-developers: installs, builds when needed, picks a free port, opens the browser |
| `lib/auth.ts` + `proxy.ts` + `app/login` | Optional app password: signed session cookie; `isPublicPath()` lists what customers use without logging in |
| `lib/backup.ts` + `app/api/health` + `app/locked` | Daily backups (`.data/backups/<date>/`, 14 kept, run by the scheduler), the health check, and the page shown while a server has no password (`DMAICHAT_REQUIRE_PASSWORD=1`) |
| `Dockerfile` + `docker-compose.yml` + `.env.example` | Production: a standalone build (`BUILD_STANDALONE=1`) run as a non-root user, locked until `DMAICHAT_PASSWORD` is set. Deployment steps are in the README |
| `lib/contacts.ts` | Finding/creating contacts, saving fields and tags |
| `lib/ai/builder.ts` | "Build with AI": turns a plain-language request into automations (plus a no-key demo parser) |
| `lib/ai/run-agent.ts` | Runs one agent turn with the AI SDK, including its tools (`handoff_to_human`, `update_lead`) |
| `lib/ai/prompt.ts` | Builds the system prompt for an agent. Change this to change how all agents behave |
| `lib/ai/providers.ts` | Turns a saved provider + model ID into an AI SDK model. Add new providers here |
| `lib/ai/demo.ts` | Keyword-based replies when no AI is connected |
| `lib/ai/coach.ts` | Reviews an agent's chats and suggests improvements (structured output) |
| `lib/agents/templates.ts` | Default goal + instructions for each role (setter, support, sales) |
| `lib/store.ts` | Data storage (one JSON file) + sample data. Swap this for a database |
| `lib/knowledge/types.ts` | Knowledge library shapes (Source, Chunk, Passage) and limits (`KNOWLEDGE_LIMITS`) |
| `lib/knowledge/store.ts` | Library storage in `.data/knowledge.json`, separate from `db.json` so big libraries never slow the inbox |
| `lib/knowledge/text.ts` | `tokenize()` (any language: Arabic normalizing, CJK bigrams, accent folding), `detectLanguage()`, `chunkText()` |
| `lib/knowledge/search.ts` | `searchKnowledge(query, { agentId, k })`: BM25 ranking, filtered to the sources an agent may use |
| `lib/knowledge/fetch.ts` | Safe page fetching (public addresses only, same site, redirects re-checked) and the website crawler |
| `lib/knowledge/extract.ts` | HTML → clean text with headings; PDF → text per page |
| `lib/knowledge/import.ts` | Creates sources and runs imports in the background (`startImport`), with progress |
| `app/api/knowledge/**` + `app/(app)/knowledge` + `components/knowledge/` | Library API and the Knowledge screen |
| `lib/booking/time.ts` + `slots.ts` | Time-zone math (Intl only) and `freeSlots()`: open times from weekly hours, busy blocks, gap, notice |
| `lib/booking/google.ts` + `mime.ts` | Google sign-in, Calendar (free/busy, events with Meet) and Gmail sending, with plain `fetch` |
| `lib/booking/calendar.ts` | **CalendarPort**: `google`, `demo` (sample calendar) or `dry` (tests: reads, never creates). Everything books through it |
| `lib/booking/book.ts` | `createBooking` (re-checks the slot: no double booking), `cancelBooking`, `rescheduleBooking` |
| `lib/booking/email.ts` | Confirmation, reminders (24 h, 1 h), owner notices; `sendDueEmails()` runs after each change and on every scheduler tick |
| `lib/google-steps.ts` + `lib/template.ts` | The Google steps on the canvas (Send email, Offer booking, Add to Sheet, Calendar event) and `{name}`-style placeholders |
| `lib/email/send.ts` | `sendEmail()`: one way to send through Gmail, Resend, Brevo or SMTP; bulk email gets unsubscribe headers and the daily limit |
| `lib/email/render.ts` + `links.ts` | Templates → email-safe HTML/text (also used in the browser preview); signed unsubscribe and tracking links |
| `lib/email/inbox.ts` | Email inbox: reads new Gmail messages every minute into Inbox chats and emails replies in the same thread |
| `lib/email/campaigns.ts` + `sequences.ts` | Campaigns (audience, batches, opens/clicks) and sequences (series with waits, stop rules) run by the scheduler |
| `app/(app)/email` + `components/email/` + `app/api/email/**` + `app/u/` + `app/api/t/` | Email screen (templates, campaigns, sequences), Settings → Email, unsubscribe page, tracking |
| `lib/booking/chat.ts` | Offering times as buttons and reading the one a customer tapped (agent tools + demo mode) |
| `app/api/google/**`, `app/api/book/**`, `app/api/bookings` | Connect Google, the public booking + manage pages' API, the owner's Bookings list |
| `app/book/**` + `app/(app)/bookings` + `components/booking/` | Public booking and manage pages, Bookings screen, Settings cards |
| `lib/client.ts` | Browser helpers: `api()`, `usePoll()`, `useAgents()` |
| `app/api/**/route.ts` | JSON API used by the UI and the website widget |
| `app/(app)/*` | The screens: Inbox `/`, Agents, Knowledge, Contacts, Bookings, Automations, Channels, Settings |
| `components/automations/` | Canvas editor (`canvas.tsx`, React Flow), node icons, live test panel, Build-with-AI drawer |
| `app/(app)/overview` + `app/api/stats` | Analytics |
| `app/w/` + `app/widget.js/` | The embeddable website chat |
| `components/ui.tsx` | Every shared UI piece (Button, Input, Card, AgentAvatar…) |
| `app/globals.css` | Design tokens (colors, fonts) for light and dark mode |

## Commands

```bash
npm run launch      # what start-windows.bat / start.sh run: install, build if needed, start, open the browser
npm run dev         # local dev server
npm test            # unit tests (Vitest, tests/)
npm run check       # typecheck + lint + tests (run before every commit)
npm run build       # production build
```

## Rules

- **AI SDK v7**: use `instructions` (not `system`), `inputSchema` for tools, `stopWhen: isStepCount(n)`.
  Docs are bundled in `node_modules/ai/docs/`. Check them, not your memory.
- **Next.js 16 with Cache Components**: every `GET` route handler that reads data must call `await connection()`
  first, or it gets prerendered at build time. Pages are client components that fetch from `/api`.
- **API keys never reach the browser.** Return providers through `toPublic()` only.
- **Plain-language UI copy.** "Needs you", not "Escalated". Buttons say what they do ("Save", "Add provider").
- **Design tokens only.** Use `text-muted`, `border-line`, `bg-panel`… from `globals.css`, not raw colors.
  Color is reserved for agent identity (`AGENT_HEX`) and status.
- Effects must use a block body: `useEffect(() => { el.scrollIntoView() }, [])`. In current Chrome `scrollIntoView()` returns a Promise,
  and returning it from an effect crashes React.
- Keep files readable: one screen per file, small helpers inside the file that uses them.
- **Tests never write data.** `/api/automations/test` runs `processIncoming()` on a `structuredClone` of the data.
  Keep `processIncoming()` free of direct storage calls so this stays true.
- **Writes that wait on an AI call go through `transact()`** in `lib/store.ts`, which runs them one at a time.
- **`readDb()` returns the shared in-memory copy.** Never change it outside `updateDb()`/`transact()`; clone it (`structuredClone`) for throwaway runs.
- **Tests never book, email or reach the internet.** Agents get a `dry` calendar unless a real channel passes `{ calendar: "live" }` (only `handleIncoming` and the scheduler do). `tests/setup.ts` makes any un-stubbed `fetch` fail.
- **Bulk email only through `sendEmail(db, mail, { bulk: true })`** with an `unsubscribeUrl`, and only to `canEmail(contact, true)` people. Email keys go to the browser only through `publicEmail()`.
- **Google secrets stay on the server.** Send the connection to the browser only through `publicGoogle()`.
- **Tests write to a temporary folder.** Call `useTempDataDir()` from `tests/knowledge/helpers.ts`; never touch `.data/`.
- **Keep `\p{M}` in word patterns.** Arabic and Indic marks are part of a word; without them words split in half.
- **Build public links with `publicOrigin(req)`** (`lib/http.ts`), never `new URL(req.url).origin`: behind an https proxy the request says `http`.
- **Mark data-folder paths with `/* turbopackIgnore: true */`** (see `lib/store.ts`). Without it the build traces the whole project and copies `.data` (chats, keys) into the standalone server.
- **Automations are graphs**: `steps` (nodes) + `edges` (`from` node/handle → `to` node) + `layout` (canvas positions). The engine follows edges from `"trigger"`.

## Recipes

### Add an automation node (e.g. "Add to Google Calendar")
1. Add a variant to the `Step` union in `lib/types.ts`.
2. Add its label/color/default in `STEP_META`, `STEP_ORDER` and `newStep()` in `lib/flows.ts` (and `outputsOf()` if it branches).
3. Handle it in `runSteps()` in `lib/engine.ts` (log a trace line so the test panel shows it).
4. Add its icon in `components/automations/node-icons.tsx` and its fields in `StepFields` in `components/automations/canvas.tsx`.
5. Add it to `NodeSchema`/`toStep()` in `lib/ai/builder.ts` so the AI builder can use it.
6. If it talks to Google, put the logic in `lib/google-steps.ts`: test runs (`calendar: "dry"` or `test: true`) must only log what they would do.

### Add an AI provider (e.g. Mistral, Groq)
1. Add the kind to `ProviderKind` in `lib/types.ts`.
2. Add a preset (label, key URL, env var, suggested models) in `PROVIDER_PRESETS` in `lib/ai/providers.ts`.
3. Add a `case` in `languageModel()`. OpenAI-compatible APIs can reuse `createOpenAICompatible`.
4. Add it to the `KINDS` list in `app/(app)/settings/page.tsx`.

### Add an agent tool (e.g. "check_order_status")
1. In `lib/ai/run-agent.ts`, add a `tool({ description, inputSchema, execute })` next to `update_lead`.
2. Store anything the engine needs on `AgentResult`, then apply it in `lib/engine.ts`.
3. Mention when to use it in the role's instructions in `lib/agents/templates.ts`.

### Add an agent role
1. Add it to `AgentRole` in `lib/types.ts`.
2. Add a template in `ROLE_TEMPLATES` (`lib/agents/templates.ts`), and to `ROLE_ORDER` in the Agents page.
3. Optionally give it a demo script in `lib/ai/demo.ts`.

### Connect a real channel (Instagram, WhatsApp…)
Create a webhook route, e.g. `app/api/webhooks/instagram/route.ts`, verify the platform's signature, and call
`handleIncoming({ channel, trigger, customer, text })`. To send replies back, add an outbound sender that runs
after `handleIncoming` and posts the new `agent`/`automation`/`you` messages through the platform's API.

### Swap in embeddings (semantic search)
Implement `searchKnowledge()` in `lib/knowledge/search.ts` with vectors, keeping the same signature and the
`allowed()` agent filter. Compute embeddings in `lib/knowledge/import.ts` when chunks are saved. Nothing else changes:
agents, the `search_knowledge` tool, the demo replies and the "Try a question" box all call `searchKnowledge()`.

### Add a knowledge source type (e.g. Word files)
1. Add the kind to `SourceKind` in `lib/knowledge/types.ts`.
2. Turn it into text in `collect()` in `lib/knowledge/import.ts` (put extractors in `extract.ts`).
3. Add a tile in `components/knowledge/add-source.tsx` and an icon in `KIND` (`components/knowledge/shared.tsx`).

### Add a calendar provider (e.g. Outlook)
1. Write its calls (free/busy, create event, delete event) next to `lib/booking/google.ts`.
2. Return it from `calendarFor()` in `lib/booking/calendar.ts` as a `CalendarPort`. Booking, emails, agents and the booking page don't change.
3. Add a connect card in `components/booking/` and routes under `app/api/`.

### Move from the JSON file to a database
Only `lib/store.ts` touches storage. Re-implement `readDb`, `writeDb`, `updateDb` and `transact` (e.g. with Postgres + Drizzle);
the rest of the app is unchanged.
