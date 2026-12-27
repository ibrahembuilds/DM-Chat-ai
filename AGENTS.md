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
AI keys (OpenAI, Anthropic, OpenRouter, DeepSeek, or any OpenAI-compatible server), on their ChatGPT plan, or in demo mode with no key.
The owner can also let Claude, ChatGPT or another agent run the app through MCP (`/mcp`).

## Map of the code

| Path | What it is |
|---|---|
| `lib/types.ts` | **Start here.** Every data shape: Agent, Provider, Contact, Conversation, Automation + Step, Settings |
| `lib/engine.ts` | What happens when a customer sends a message: runs automation steps, waits for "Ask & save" answers, then the agent, then handoff. Returns a step-by-step trace |
| `lib/flows.ts` | Automation node types: names, colors, output paths (`outputsOf`), defaults, auto-layout, and `problemsOf()`: what to fix before it can work |
| `lib/scheduler.ts` + `instrumentation.ts` | Every 15 s: continues automations paused on a Wait node and sends due booking emails (`/api/cron` for serverless) |
| `lib/http.ts` | `cachedJson()`: ETag + 304 for GET routes. `readJson()` + `invalidJson()`: read request bodies without crashing on bad JSON. Use them in every route |
| `lib/setup.ts` + `app/(app)/start` | The "Get started" checklist (worked out from the data) and "Start fresh" (clears chats after a backup) |
| `scripts/start.mjs` + `start-windows.bat` + `start.sh` | One-click start for non-developers: installs, builds when needed, picks a free port, opens the browser |
| `lib/auth.ts` + `proxy.ts` + `app/login` | Optional app password: signed session cookie; `isPublicPath()` lists what customers use without logging in |
| `lib/backup.ts` + `app/api/health` + `app/locked` | Daily backups (`.data/backups/<date>/`, 14 kept, run by the scheduler), the health check, and the page shown while a server has no password (`DMAICHAT_REQUIRE_PASSWORD=1`) |
| `Dockerfile` + `docker-compose.yml` + `.env.example` | Production: a standalone build (`BUILD_STANDALONE=1`) run as a non-root user, locked until `DMAICHAT_PASSWORD` is set. Deployment steps are in the README |
| `scripts/deploy-behind-traefik.sh` + `docker-compose.traefik.yml` | Deploy and update on a server where Traefik already serves other sites (e.g. Coolify's). Reads the proxy's settings and changes nothing if a check fails |
| `lib/channels/webhook.ts` | Checks Meta's signature and turns an Instagram, Messenger or WhatsApp webhook into `InboundEvent`s and message receipts |
| `lib/channels/inbound.ts` | Saves events first (so none is lost on a restart, none handled twice), then runs each through the engine and sends the answer |
| `lib/channels/deliver.ts` + `lib/deliver.ts` | Sends what hasn't gone out yet, within Meta's limits (length, buttons, 24-hour window). `deliverReplies()` is the one way out for every channel |
| `lib/channels/composio.ts` + `composio-check.ts` + `composio-pace.ts` | Instagram without a Meta app: calls Composio's MCP server, looks for new messages (the scheduler does this) and keeps within a monthly number of calls. New messages become the same `InboundEvent`s |
| `lib/channels/connect.ts` + `graph.ts` | Checks tokens, subscribes the account, renews Instagram tokens; `graph()` calls Meta and explains its errors |
| `app/api/webhooks/meta` + `app/api/channels` + `components/channels/` | Meta's webhook, connect/disconnect, and the guided setup drawer |
| `lib/lock.ts` | `withLock(name, fn)`: things that must never run twice at once (booking a slot, sending due emails) |
| `lib/contacts.ts` | Finding/creating contacts, saving fields and tags |
| `lib/ai/builder.ts` | "Build with AI": turns a plain-language request into automations (plus a no-key demo parser) |
| `lib/ai/run-agent.ts` | Runs one agent turn with the AI SDK, including its tools (`handoff_to_human`, `update_lead`) |
| `lib/ai/text.ts` | `dmText()`: what a model wrote → the plain text a customer sees (no markdown, no link placeholders) |
| `lib/ai/prompt.ts` | Builds the system prompt for an agent. Change this to change how all agents behave |
| `lib/ai/providers.ts` | Turns a saved provider + model ID into an AI SDK model. Add new providers here |
| `lib/ai/connect.ts` + `components/ai/` | Checks a key with its provider, lists the models it can use, sends a test message, and puts agents on it |
| `lib/ai/chatgpt.ts` + `chatgpt-model.ts` | "Continue with ChatGPT": signs in, renews tokens, and makes requests fit what the plan accepts (streamed, not stored, grouped tools). `tests/ai/fake-openai.ts` is as strict as OpenAI's docs |
| `lib/mcp/tools/` | What Claude, ChatGPT and other agents can do here, one file per area. `kit.ts` has `tool()`, `call()` (runs one of our own API routes) and `snake()` (answers without secrets) |
| `lib/mcp/server.ts` + `flow.ts` | The MCP server behind `app/mcp`: instructions, hints per kind of tool, look-only access, the activity list. `flow.ts` turns automations into steps an agent can write, and back |
| `lib/mcp/oauth.ts` + `access.ts` + `app/oauth/` + `app/.well-known/` | Signing in to `/mcp`: client registration, the Allow page, hashed tokens and access keys |
| `components/mcp/connect-agents.tsx` | Settings → Claude & ChatGPT |
| `lib/private-file.ts` | `privateFile()`: small JSON files in the data folder only the server may read (`mcp.json`, `chatgpt.json`) |
| `lib/ai/external.ts` | "My own agent": posts the chat to the owner's URL (n8n, Make, code) and reads the reply. The README documents the format; keep both in step |
| `lib/ai/json.ts` | `generateJson()`: answers that must fit a schema (builder, coach), on any model. Use it instead of `Output.object()` |
| `lib/ai/errors.ts` | `aiErrorText()`: provider errors in words an owner can act on |
| `lib/automation-templates.ts` | Ready-made automations in the "New" gallery. They're added switched off, with sample text `problemsOf()` flags |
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
| `lib/booking/chat.ts` | Offering times as buttons and reading the one a customer tapped (agent tools + demo mode). `upcomingTimes()` goes into every prompt, `timesNamed()` adds the buttons |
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
- **Writes that wait on something slow go through `transact(fn, lane)`** in `lib/store.ts`. Work in one lane runs one at a time; lanes run side by side,
  so a slow AI reply in one chat never holds up another. Chats use `chatLane()`; leave the lane out for everything else.
- **After an `await` inside `transact()`, look things up again** (`db.conversations.find…`) if another lane could have removed or changed them.
- **`readDb()` returns the shared in-memory copy.** Never change it outside `updateDb()`/`transact()`; clone it (`structuredClone`) for throwaway runs.
- **Tests never book, email or reach the internet.** Agents get a `dry` calendar unless a real channel passes `{ calendar: "live" }` (only `handleIncoming` and the scheduler do). `tests/setup.ts` makes any un-stubbed `fetch` fail.
- **One person, one address.** The same email can be on two contacts. Compare people with `addressOf()`, pick campaign recipients with `bulkRecipients()`.
- **Bulk email only through `sendEmail(db, mail, { bulk: true })`** with an `unsubscribeUrl`, and only to `canBulkEmail(db, contact)` people. Email keys go to the browser only through `publicEmail()`.
- **Channel tokens and app secrets stay on the server.** Send connections to the browser only through `publicChannels()`.
- **MCP tools never return or take a secret**, and never change passwords, access or connected accounts. Return data through `call()` or `snake()`.
- **A tool's `kind` must be honest**: `read` changes nothing, `write` can be changed back, `send` reaches people outside, `delete` can't be undone. Claude and ChatGPT decide from it when to ask the owner, and look-only connections get `read` tools and nothing else.
- **OpenAI swaps the ChatGPT refresh token at every renewal.** Get tokens only from `planToken()`, which takes a lock.
- **Webhooks are checked on the raw bytes** (`verifySignature()`), before the JSON is read, and answered right away. Never do AI work before answering Meta.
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
4. Add how to check a key and list models in `checkProvider()` in `lib/ai/connect.ts`.
5. Add it to the `KINDS` list in `components/ai/connect-ai.tsx`.

### Add an agent tool (e.g. "check_order_status")
1. In `lib/ai/run-agent.ts`, add a `tool({ description, inputSchema, execute })` next to `update_lead`.
2. Store anything the engine needs on `AgentResult`, then apply it in `lib/engine.ts`.
3. Mention when to use it in the role's instructions in `lib/agents/templates.ts`.

### Add an MCP tool (something Claude or ChatGPT can do in the app)
1. Add it with `tool({ name, title, kind, description, input, run })` in the file for its area in `lib/mcp/tools/`. A new file also goes into `index.ts`.
2. Prefer `call()` on an existing API route over new logic, so the app and the agent follow the same rules. Throw `ToolError` with what to do next.
3. Say in the description what it does, what it needs first, and what the owner should know. That's all the agent sees.
4. Test it in `tests/mcp/tools.test.ts` with the official client.

### Add an agent role
1. Add it to `AgentRole` in `lib/types.ts`.
2. Add a template in `ROLE_TEMPLATES` (`lib/agents/templates.ts`), and to `ROLE_ORDER` in the Agents page.
3. Optionally give it a demo script in `lib/ai/demo.ts`.

### Connect another channel (Telegram, TikTok…)
Instagram, Messenger and WhatsApp show the pattern:
1. Add the channel to `Channel` in `lib/types.ts` and its connection to `ChannelsConfig`.
2. Add a webhook route like `app/api/webhooks/meta/route.ts`: check the signature on the raw body, `saveInbound()` the events, answer, then `handleInbound()` in `after()`.
   Add the path to `isPublicPath()` in `lib/auth.ts` if it isn't under `webhooks/`.
3. Turn its payload into `InboundEvent`s (see `parseWebhook()`), with the platform's message ID so repeats are ignored.
4. Send replies from `deliverReplies()` in `lib/deliver.ts`: set `externalId` when it went out and `deliveryError` (in plain words) when it didn't.
5. Add its card and setup steps in `components/channels/`, and tests in `tests/channels/`.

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
