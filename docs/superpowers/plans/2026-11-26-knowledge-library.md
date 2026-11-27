# Knowledge Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents answer from the business's own website, pages, PDFs and pasted text, using a local searchable knowledge library.

**Architecture:** Sources are imported in the background, split into ~1,000-char passages, and stored in `.data/knowledge.json`, separate from `db.json`. An in-memory BM25 index with a Unicode/Arabic/CJK-aware tokenizer ranks passages. Each reply gets the top 6 passages in its prompt, plus a `search_knowledge` tool. Demo mode uses the same search.

**Tech Stack:** Next.js 16 (Cache Components), AI SDK 7, TypeScript, Vitest (new), `node-html-parser` (HTML→text), `unpdf` (PDF→text). All are pure JS.

**Spec:** `docs/superpowers/specs/2026-11-26-knowledge-library-design.md`

## Global Constraints

- No native modules (Windows, OneDrive folder). Dependencies must be pure JS.
- GET routes: `await connection()` first and respond via `cachedJson()` (`lib/http.ts`). The ETag must reflect the knowledge revision too.
- AI SDK 7: `instructions`, `tool({ description, inputSchema, execute })`, `stopWhen: isStepCount(6)` (raised from 4).
- The library never lives in `db.json`. Prompts get at most **6** passages (tool: at most **5**).
- Website import: same host only, default **50** pages (max **200**), **~300 ms** between requests, **10 s** per-page timeout, honor `robots.txt`, use `sitemap.xml` if present, HTML only.
- PDF max **20 MB**. Library cap **5,000** chunks. Chunk **~1,000** chars with **~150** overlap.
- Refuse private/local addresses (localhost, 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7).
- Business info wins over a passage when they conflict (stated in the prompt).
- Copy is plain language, and the UI uses `components/ui.tsx` and design tokens only.

## Review Focus

1. **Empty library or blank query:** no passages and no crash. The prompt omits the library section. Covered in Task 3 (`search returns [] for empty query`).
2. **Scanned PDF with no text, or a page that needs a login:** the source ends in `error` with the spec's plain message, never `ready` with 0 chunks. Covered in Task 4 (`pdf with no text → error`) and Task 5 (`401/403 page → error`).
3. **Redirect or link to another host during a crawl:** it never leaves the start host. Covered in Task 5 (`crawl stays on host`).
4. **Re-import or delete while importing:** a second import of the same source is rejected ("Already importing"), and deleting removes its chunks even mid-import. Covered in Task 6.
5. **Agent restricted to some sources:** never receives other sources' passages, from either the prompt or the tool. Covered in Task 3 and Task 7.

---

### Task 1: Test runner + knowledge types

**Files:**
- Modify: `package.json` (devDep `vitest`; script `"test": "vitest run"`; `check` becomes `tsc --noEmit && eslint . && vitest run`)
- Create: `vitest.config.ts` (alias `@` → project root, environment `node`)
- Create: `lib/knowledge/types.ts`
- Test: `tests/knowledge/types.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type SourceKind = "website" | "page" | "pdf" | "text";
  interface KnowledgeSource { id; kind: SourceKind; title: string; url?: string; fileName?: string; text?: string /* kind text only */;
    agentIds: "all" | string[]; status: "importing" | "ready" | "error"; error?: string; progress?: string;
    language: string; maxPages: number; pages: number; chunks: number; chars: number; createdAt: string; importedAt?: string }
  interface Chunk { id: string; sourceId: string; title: string; url?: string; text: string }
  interface KnowledgeFile { version: 1; sources: KnowledgeSource[]; chunks: Chunk[] }
  interface Passage { chunkId: string; sourceId: string; title: string; url?: string; text: string; score: number }
  const KNOWLEDGE_LIMITS = { defaultPages: 50, maxPages: 200, delayMs: 300, timeoutMs: 10_000, pdfBytes: 20 * 1024 * 1024, maxChunks: 5000, chunkChars: 1000, overlapChars: 150, promptPassages: 6, toolPassages: 5 }
  ```

- [ ] **Step 1:** Install: `npm install -D vitest` (use `C:\Program Files\nodejs\npm.cmd`). Add the config and scripts.
- [ ] **Step 2:** Test `KNOWLEDGE_LIMITS` holds the spec values (`promptPassages === 6`, `maxPages === 200`, `pdfBytes === 20971520`).
- [ ] **Step 3:** Run `npx vitest run tests/knowledge/types.test.ts`. Expect FAIL (module missing).
- [ ] **Step 4:** Create `lib/knowledge/types.ts` with the interfaces above.
- [ ] **Step 5:** Run again. Expect PASS. Run `npm run check`. Expect clean.

### Task 2: Tokenizer, language detection, chunking

**Files:**
- Create: `lib/knowledge/text.ts`
- Test: `tests/knowledge/text.test.ts`

**Interfaces:**
- Produces: `tokenize(text: string): string[]`, `detectLanguage(text: string): string` (ISO-ish: `"en" | "ar" | "zh" | "ja" | "th" | "es" | "fr" | "de" | "other"`), `chunkText(text: string, meta: { title: string; url?: string }): { title: string; url?: string; text: string }[]`

- [ ] **Step 1: Write failing tests:**
  - `tokenize("Shipping is FREE!")` contains `"ship"` and `"free"`, and does **not** contain `"is"` (English stop word).
  - `tokenize("Café crème")` ⊇ `["cafe","creme"]` (accents folded).
  - Arabic normalization: `tokenize("الأسعار")` equals `tokenize("اسعار")`. `tokenize("مدرسة")` equals `tokenize("مدرسه")` (ة→ه). `tokenize("إلى")` equals `tokenize("الي")`. Diacritics: `tokenize("سَلام")` equals `tokenize("سلام")`.
  - Prefix stripping keeps 3+ letters: `tokenize("والكتاب")` contains `"كتاب"`, while a 2-letter remainder is not stripped.
  - CJK bigrams: `tokenize("价格表")` equals `["价格","格表"]`.
  - `detectLanguage` returns `"ar"` for Arabic text, `"en"` for an English paragraph, `"zh"` for Chinese.
  - `chunkText` of a 5,000-char text with `##` headings: every chunk ≤ 1,200 chars, consecutive chunks share ≥ 100 chars, the first chunk of a section starts at its heading, and `title`/`url` are copied onto each chunk.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement. Words are `/[\p{L}\p{N}]+/gu`.
  - Latin: NFKD with marks removed, lowercase, and light stemming (strip trailing `s`, `es`, `ing`, `ed` when the stem stays ≥ 3).
  - Arabic: remove `\u064B-\u065F\u0670` and tatweel `\u0640`; map `أإآ→ا`, `ة→ه`, `ى→ي`; strip one leading `و|ف|ب|ل` and then `ال` while the remainder has ≥ 3 letters.
  - Han/Hiragana/Katakana/Thai runs become overlapping bigrams.
  - Small English and Arabic stop-word sets.
- [ ] **Step 4:** Run the tests. Expect PASS.

### Task 3: Knowledge store + BM25 search

**Files:**
- Create: `lib/knowledge/store.ts`, `lib/knowledge/search.ts`
- Modify: `lib/http.ts` (ETag includes `knowledgeRevision()`)
- Test: `tests/knowledge/search.test.ts`, `tests/knowledge/store.test.ts`

**Interfaces:**
- Consumes: `tokenize`, `KnowledgeFile`, `Passage`, `KNOWLEDGE_LIMITS`
- Produces:
  - store: `readKnowledge(): KnowledgeFile`, `updateKnowledge<T>(fn: (k: KnowledgeFile) => T): T`, `knowledgeRevision(): string`. Uses file `DMAICHAT_DATA_DIR/.data/knowledge.json`, cached on `globalThis` like `lib/store.ts`. On first load, any source with `status: "importing"` becomes `"error"` with `"Import was interrupted. Re-import it."`.
  - search: `searchKnowledge(query: string, opts: { agentId?: string | null; k?: number }): Passage[]` (only `ready` sources the agent may use: `agentIds === "all"` or includes `agentId`; `k` defaults to 6; ranked by BM25, k1 = 1.2, b = 0.75; drops score ≤ 0). Also `libraryLanguages(agentId?: string | null): string[]`.
  - The index is rebuilt lazily when `knowledgeRevision()` changes.

- [ ] **Step 1: Write failing tests** (set `DMAICHAT_DATA_DIR` to a temp dir per test file):
  - `search returns [] for empty query` and `[]` for an empty library.
  - Seed 3 sources (refunds, prices, hours). `searchKnowledge("how much does coaching cost")` ranks the prices chunk first.
  - Arabic: a seeded Arabic chunk `"الأسعار: التدريب 199 دولار"` is found by `"كم سعر التدريب"`.
  - `agent restricted to some sources never receives other sources' passages`: a source with `agentIds: ["sales"]` is excluded for `agentId: "support"` and included for `"sales"`.
  - `importing` and `error` sources are never searched.
  - Store: a source saved as `importing` reads back as `error` with the interrupted message after the cache is cleared (simulating a restart).
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement the store and search per the Interfaces.
- [ ] **Step 4:** Run. Expect PASS.

### Task 4: Importers: text + PDF + HTML-to-text

**Files:**
- Create: `lib/knowledge/extract.ts` (`htmlToText`, `pdfToText`)
- Test: `tests/knowledge/extract.test.ts`

**Interfaces:**
- Produces:
  - `htmlToText(html: string, baseUrl: string): { title: string; text: string; links: string[] }`. Removes `script, style, noscript, nav, footer, header, form, svg, [aria-hidden=true]`, and cookie banners (`[id*=cookie], [class*=cookie]`). Keeps headings as `## Heading` lines, list items as `- item`, and table rows joined by ` | `. Links are absolute and have no hash.
  - `pdfToText(bytes: Uint8Array): Promise<{ pages: string[] }>` (via `unpdf` `extractText`, per page).
  - `class ImportError extends Error {}` for user-facing messages.

- [ ] **Step 1: Write failing tests:**
  - `htmlToText` on fixture HTML with nav, script, a cookie div, `<h2>Prices</h2>`, a `<ul>` and a `<table>`: text includes `"## Prices"`, `"- Small: $18"` and `"Plan | Price"`, and excludes the nav text, the script content and `"Accept cookies"`. `title` comes from `<title>`. `links` are resolved against `baseUrl`, with fragments stripped.
  - `pdfToText` on a tiny generated PDF fixture (`tests/fixtures/sample.pdf`, two pages, text "Refunds within 14 days") returns 2 pages containing that text.
  - `pdf with no text → error`: the importer (Task 6) will turn empty `pages` into `ImportError("No text found in this PDF. It may be a scanned image.")`. Here, assert `pdfToText` on `tests/fixtures/scanned.pdf` returns pages that are all whitespace.
- [ ] **Step 2:** `npm install node-html-parser unpdf`. Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement. Create both PDF fixtures with a tiny script using `pdf-lib` as a **devDependency** (or commit the binary fixtures directly).
- [ ] **Step 4:** Run. Expect PASS.

### Task 5: Polite fetching + crawler

**Files:**
- Create: `lib/knowledge/fetch.ts`
- Test: `tests/knowledge/fetch.test.ts` (stub `globalThis.fetch`)

**Interfaces:**
- Consumes: `htmlToText`, `ImportError`, `KNOWLEDGE_LIMITS`
- Produces:
  - `assertPublicUrl(url: string): Promise<URL>`. Requires `http/https`, resolves DNS (`node:dns/promises lookup`, all addresses), and throws `ImportError("That address is on a private network. Use your public website URL.")` for private or local addresses.
  - `fetchPage(url: string): Promise<{ url: string; title: string; text: string; links: string[] }>`. 10 s timeout, follows redirects manually and re-checks `assertPublicUrl` on each hop. Throws `ImportError` for non-HTML (`"That link isn't a web page."`), for 401/403 (`"This page needs a login."`) and for other non-OK statuses (`"The site answered <status>."`).
  - `crawlSite(start: string, maxPages: number, onProgress: (done: number, total: number) => void): Promise<{ url; title; text }[]>`. Same host as the final start URL. Reads `robots.txt` (`User-agent: *` and `DM-AI-CHAT` Disallow rules) and seeds from `sitemap.xml` when present. Breadth-first, waits `delayMs` between requests, and skips per-page failures, which still count toward progress.

- [ ] **Step 1: Write failing tests:**
  - `assertPublicUrl("http://localhost:3000")`, `"http://192.168.1.5"` and `"ftp://x.com"` reject with the spec message. A public IP literal resolves.
  - `crawl stays on host`: stub pages linking to `https://other.com/x` and to a page that redirects off-host. Neither is fetched or returned.
  - `401/403 page → error`: `fetchPage` throws `"This page needs a login."`.
  - robots: `Disallow: /private` means `/private/a` is never fetched.
  - `maxPages` = 3 means at most 3 pages are returned, and `onProgress` is called with a final `(3, 3)`.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement. Make the delay injectable (`opts.delayMs`) so tests run fast.
- [ ] **Step 4:** Run. Expect PASS.

### Task 6: Import pipeline + API routes

**Files:**
- Create: `lib/knowledge/import.ts`
- Create: `app/api/knowledge/route.ts` (GET list, POST create/update `agentIds`/`title`/`text`, DELETE `?id=`), `app/api/knowledge/upload/route.ts` (POST multipart `file` + `agentIds`), `app/api/knowledge/reimport/route.ts` (POST `?id=`), `app/api/knowledge/search/route.ts` (GET `?q=&agentId=`), `app/api/knowledge/[id]/chunks/route.ts` (GET)
- Test: `tests/knowledge/import.test.ts`

**Interfaces:**
- Consumes: Tasks 2–5
- Produces:
  - `createSource(input: { kind: SourceKind; url?: string; title?: string; text?: string; maxPages?: number; agentIds?: "all" | string[] }): KnowledgeSource`. Validates input and saves the source as `importing`.
  - `startImport(id: string, pdfBytes?: Uint8Array): void`. Runs in the background, guarded by a `globalThis` set of running ids. Throws `ImportError("Already importing")` if the id is already running. On success it replaces that source's chunks and sets `ready` with its counts and `language`. On failure it sets `error` with the message. It checks the 5,000-chunk cap (`"The library is full (5,000 passages). Delete a source first."`). If the source was deleted mid-import, it discards the result.
  - `deleteSource(id: string): void`. Removes the source and its chunks.

- [ ] **Step 1: Write failing tests:**
  - Text source → `ready`, chunks > 0, `language` set, `chars` = text length.
  - PDF with no text → `error` with the scanned-image message (use the Task 4 fixture).
  - `Re-import or delete while importing`: a second `startImport` on the same id throws `"Already importing"`. `deleteSource` during a pending import (stub a slow fetch) leaves no chunks afterwards.
  - The library cap produces the full-library error.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement the pipeline and routes.
  - Upload: refuse files over 20 MB (`"PDFs can be up to 20 MB."`) and non-PDFs.
  - GET routes use `cachedJson`.
  - The list GET returns sources without `text`.
  - `chunks` GET returns `{ id, title, url, text }[]`.
- [ ] **Step 4:** Run. Expect PASS. Then `npm run check` and `npm run build`. Expect clean.

### Task 7: Agents use the library

**Files:**
- Modify: `lib/ai/prompt.ts`, `lib/ai/run-agent.ts`, `lib/ai/demo.ts`, `lib/engine.ts` (pass sources onto the agent message), `lib/types.ts` (`Message.sources?: { title: string; url?: string }[]`)
- Test: `tests/knowledge/agent.test.ts`

**Interfaces:**
- Consumes: `searchKnowledge`, `libraryLanguages`, `Passage`
- Produces:
  - `buildInstructions(agent, settings, convo, mode, contact?, passages: Passage[] = [], languages: string[] = [])`. When `passages` is non-empty it adds a section `## From your knowledge library` listing each passage as `[title](url)` or `title`, followed by the text. It always adds this rule when the agent has library access: *"Answer only from the business info, your knowledge, or library passages. If business info and a passage disagree, business info is right. If nothing covers it, hand off."* When `languages` includes a language other than the customer's (detected from their last message), it adds: *"If the passages don't answer and the library is in <languages>, call search_knowledge with the question translated into that language. Still reply in the customer's language."*
  - `runAgent(...)` builds the query from the customer's last two messages and calls `searchKnowledge(query, { agentId: agent.id })`. In reply mode it adds the tool `search_knowledge({ query: string })`, which returns up to 5 passages as text. `stopWhen: isStepCount(6)`. `AgentResult.sources?: { title; url? }[]` holds the unique passages used (prompt and tool).
  - `demoReply` answers with the best passage's most relevant sentence(s) when the library has a hit, falling back to the existing business-info match.

- [ ] **Step 1: Write failing tests** (pure functions, no network):
  - `buildInstructions` with 2 passages contains `"## From your knowledge library"` and both titles. With `[]` it contains no library section.
  - The conflict rule text is present when passages are given.
  - Arabic customer + `languages: ["en"]`: the instructions contain the translate-and-search line naming English.
  - `demoReply` with a seeded library chunk `"Refunds: within 14 days"` answers `"can i get a refund?"` with text containing `"14 days"`.
  - `Agent restricted to some sources`: with a sales-only source, `demoReply` for the support agent does not use it.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement. In `lib/engine.ts` `agentReply`, set `msg("agent", r.text, { agentId, sources: r.sources })`.
- [ ] **Step 4:** Run all tests. Expect PASS. `npm run check` is clean.

### Task 8: Knowledge page + agent/inbox touches

**Files:**
- Create: `app/(app)/knowledge/page.tsx`, `components/knowledge/add-source.tsx`, `components/knowledge/source-drawer.tsx`, `components/knowledge/try-question.tsx`
- Modify: `components/shell.tsx` (nav item **Knowledge**, lucide `BookOpen`, placed between Agents and Contacts), `app/(app)/agents/page.tsx` (Setup: *"Uses N sources · Manage"* linking to `/knowledge`), `app/(app)/page.tsx` (under an agent bubble with `sources`: a small "Sources: A · B" line, with links when there's a URL)

**Interfaces:**
- Consumes: the Task 6 routes

- [ ] **Step 1:** Build the page per the spec's **Screens** section:
  - "Try a question" box with an agent picker. It shows passages with their score, and when the library language differs from the question's language it shows the hint *"Your library is in English. Demo mode only finds passages in the same language; connected AI models search across languages."*
  - "Add source" tiles (Website / Page / PDF / Text). The Website tile has a max-pages field (default 50, max 200).
  - Source list with status, progress text, counts, "Used by" (All agents or avatars), Re-import and Delete (confirm). It polls every 2 s while any source is `importing`.
  - Drawer: searchable passages, "Used by" checkboxes, and, for text sources, an editable textarea that saves and re-imports.
- [ ] **Step 2:** `npm run check` and `npm run build`. Expect clean.
- [ ] **Step 3: Browser check** (production build): add a text source, a PDF and a single page from a public site. Try a question in English and Arabic. Restrict one source to Leo. In Agents → Test, ask Ava and Leo the same question and confirm only Leo uses the restricted source. Check the Inbox "Sources" line. Take screenshots in light and dark mode into `docs/screenshots/`.

### Task 9: Docs

**Files:**
- Modify: `AGENTS.md` (code map rows for `lib/knowledge/*`, plus a recipe: "Swap in embeddings: implement `searchKnowledge` with vectors, same signature"), `README.md` (Knowledge feature bullet, plus `npm test`), `CONTRIBUTING.md` (`npm test`)

- [ ] **Step 1:** Update the docs. Run `npm run check`. Expect clean.
