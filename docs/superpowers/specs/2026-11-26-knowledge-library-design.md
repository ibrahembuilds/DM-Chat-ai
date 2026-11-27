# Knowledge library: design

**Date:** 2026-11-26 · **Status:** draft, waiting for approval · **Next:** booking in DM (separate design)

## Intent

Agents should answer from the business's real material (its website and its PDFs: price lists, FAQs,
program guides) instead of only the facts someone typed into **Business info** and an agent's
**Extra knowledge** box. Setting this up should take one paste or one upload, not hours of retyping.
Answers stay grounded: agents only state what the material says.

## Today

- `lib/ai/prompt.ts` puts `settings.businessInfo` and `agent.knowledge` into every system prompt, in full.
- `lib/ai/demo.ts` (no API key) answers by keyword-matching the customer's message against those lines.
- Data lives in `.data/db.json`, cached in memory (`lib/store.ts`). It's kept small on purpose, since every write re-serializes it.

## Goals

- Import from: **a whole website** (same site, follows links), **a single page**, **a PDF**, **pasted text**.
- Agents automatically get the passages relevant to each customer message, and can search again with
  a `search_knowledge` tool.
- Works with every provider (OpenAI, Anthropic, OpenRouter, DeepSeek, OpenAI-compatible) **and in demo mode**.
- Stays fast with hundreds of pages. The inbox and other pages must not slow down.
- Each source can be used by **all agents** or **chosen agents**, e.g. a price list only for Leo (sales).
- A **"Try a question"** box shows which passages a question would find, so the owner can trust it.

## Non-goals (for now)

- Semantic / embedding search (approach C). It can be added later as an optional upgrade behind the same search function.
- Automatic re-crawling on a schedule. Re-import is a button.
- Pages that need a login, or sites that only render with JavaScript (we read the HTML the server returns).
- Word/Excel files, images, OCR of scanned PDFs.

## Anti-goals (failure even if it "works")

- Agents inventing facts, or quoting sources that don't belong to this business.
- Prompts ballooning: never send the whole library. A fixed budget of passages goes in.
- Slowing the inbox: the library must not live inside `db.json`.
- Hammering someone's site: crawls are polite (limits, delay, robots.txt).

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Put all imported text in every prompt | Simplest, but only works for a few pages, and every reply gets slower and costlier |
| **B** ✅ | **Local passage search (keyword ranking, BM25) + `search_knowledge` tool** | Works with every provider and offline/demo, costs nothing extra, fast. Weaker on very differently phrased questions; the tool lets the agent retry in its own words |
| C | Embedding (semantic) search | Best matching, but needs an embeddings API (Anthropic/DeepSeek don't offer one), so extra cost and setup |

**Picked: B** (by the user). B fits the "any AI, or no key at all" promise. C can slot in later behind the same `searchKnowledge()` function.

## The design

### Data

A **separate file**, `.data/knowledge.json`, with its own in-memory cache, so the main data stays small and fast.

```
KnowledgeSource {
  id, kind: "website" | "page" | "pdf" | "text",
  title,                 // page title, file name, or user-given
  url?, fileName?,
  agentIds: "all" | string[],
  status: "importing" | "ready" | "error", error?,
  pages, chunks, chars,  // counts shown in the UI
  createdAt, importedAt
}
Chunk { id, sourceId, title, url?, text }   // ~1,000 characters, ~150 overlap, split on headings/paragraphs
```

The search index (term frequencies, document frequencies) is built in memory when the file loads and
updated on import or delete. It is never stored.

### Importing

- **Website:** start URL → same host only, breadth-first, uses `sitemap.xml` if present, honors
  `robots.txt`, max **50 pages** by default (owner can raise it to 200), ~300 ms between requests,
  HTML only, 10 s timeout per page. Strips nav, footer, scripts and cookie banners, and keeps headings, paragraphs, lists and tables as text.
- **Single page:** the same, for one URL.
- **PDF:** upload, max **20 MB**, text extracted per page. A pure-JS library is required, because this runs on Windows with no native builds.
- **Text:** a title plus a big textarea.
- Imports run in the background. The source shows *Importing… (12 of 50 pages)*, then *Ready* or a
  plain-language error ("This page needs a login", "No text found in this PDF (scanned?)").
- **Re-import** replaces that source's chunks. **Delete** removes it everywhere.
- The library is capped at roughly 5,000 chunks (~5 MB), with a clear message when reached.

### Using it in replies

1. For each reply or draft, build a search query from the customer's last message plus the previous one
   (for follow-ups like "and how much is that?").
2. `searchKnowledge(query, agentId)` returns the top passages (default **6**, above a minimum score),
   only from sources this agent may use.
3. `lib/ai/prompt.ts` adds them under **"## From your knowledge library"**, each with its title/URL,
   plus a rule: *answer only from business info, your knowledge, or these passages. If they don't
   cover it, hand off.*
4. In reply mode the agent also has a tool, **`search_knowledge({ query })`**, which returns up to 5 passages.
   It's for when the first passages don't answer the question.
5. **Demo mode:** `lib/ai/demo.ts` uses `searchKnowledge()` too, and answers with the best passage's
   most relevant sentence(s), so demo stays useful.
6. **Business info** and **Extra knowledge** keep working exactly as now, always in the prompt.

### Screens

- New nav item **Knowledge** (between Agents and Contacts):
  - **Add source** with four tiles: Website / Page / PDF / Text.
  - A list of sources showing type icon, title, URL or file, status, pages/passages, "Used by" (All agents or avatars),
    and Re-import / Delete.
  - Click a source → drawer with its passages (searchable) and its "Used by" setting.
  - **"Try a question"** box at the top: shows the passages each agent would get, with scores.
- **Agents → Setup** gets a small "Knowledge" line: *Uses 3 sources · Manage*.
- **Inbox:** when an agent reply used the library, a small "Sources" note under that reply lists the titles it used.
  *(builder's call whether this ships in v1)*

### API

- `GET/POST/DELETE /api/knowledge` for sources (list, create, update "used by", delete)
- `POST /api/knowledge/import` to start an import (website/page/text) · `POST /api/knowledge/upload` for PDFs (multipart)
- `POST /api/knowledge/reimport?id=`
- `GET /api/knowledge/search?q=&agentId=` powers "Try a question"
- `GET /api/knowledge/[id]/chunks` returns the passages for one source

## Constraints

- Next.js 16 (Cache Components) and AI SDK 7. Follow `AGENTS.md`: `connection()` and `cachedJson` on GETs, and `instructions` / `inputSchema` per AI SDK 7.
- Must run on Windows from a OneDrive folder: no native modules.
- Self-hosted single process. Background imports can run in-process (like the follow-up scheduler).
- Clean black/white UI built from `components/ui.tsx`, with plain-language copy.

## Decided

- Approach B, local search + tool (user).
- Order: knowledge first, booking second (user).
- Sources: own website + PDFs (+ single page + pasted text) (my call, confirmed by "okey").

## Languages (my call: the user said "do whatever is okay")

Search works in **any language**, including Arabic, and when customer and material **differ in language**:

- **Tokenizer is Unicode-aware:** words are runs of letters and digits in any script.
  - Latin: lowercased, accents folded, light stemming.
  - **Arabic:** diacritics and tatweel removed; alef forms (أ إ آ → ا), ta marbuta (ة → ه) and alef maqsura (ى → ي) unified; common prefixes (ال، و، ب، ل، ف) stripped when the word stays 3+ letters.
  - **Chinese/Japanese/Thai** (no spaces): split into overlapping character pairs.
- **Each source records its main language,** detected from the text's script and common words.
- **Different languages:** the prompt lists the library's languages and tells the agent: *"If the passages below don't answer the question and the library is in another language, call `search_knowledge` with the question translated into that language."* The agent still replies in the customer's language. This costs nothing extra per message, because it only takes a tool call when needed.
- **Demo mode** can't translate, so it only finds passages in the customer's language. "Try a question" shows a hint when the library is in a different language.
- **Stop words:** small built-in lists for English and Arabic. Other languages rely on BM25's natural down-weighting of common words.

## My calls (from the builder check, correct me if wrong)

- **Re-import:** websites and pages are fetched again. PDFs need the file uploaded again, and pasted text is edited in place. Original files are not kept on disk.
- **Interrupted imports:** a source still marked *importing* after a server restart becomes *error* ("Import was interrupted, re-import it").
- **Conflicting facts:** Business info wins over a library passage. The prompt says so.
- **Tool steps:** raise the agent's step limit from 4 to 6 to make room for `search_knowledge`.
- **Safety:** website/page imports refuse private and local network addresses (localhost, 10.x, 192.168.x…).

## Left to the builder

- Choice of HTML-to-text and PDF libraries (pure JS, small).
- Exact BM25 parameters, tokenizer (lowercase, accents folded, simple stemming), and stop-word list.
- Chunking details at headings and lists.
- Whether the Inbox "Sources" note ships in v1.
