# Recall — PDFs into smart flashcards

Drop in a PDF, get back a spaced-repetition deck of high-quality flashcards. Built for the Cuemath AI Builder — Build Challenge (Problem 1: The Flashcard Engine).

- **Live demo:** _(fill in after deploy)_
- **Stack:** Next.js 16 (App Router) · TypeScript · Tailwind v4 · Framer Motion · IndexedDB · Groq (Llama 3.3 70B) · Vercel

## What it does

1. You drop in a PDF — a textbook chapter, lecture notes, a paper.
2. The browser extracts the text (the PDF never leaves your device until this point), splits it into semantic chunks, and streams each chunk to the backend.
3. The backend prompts Groq's `llama-3.3-70b-versatile` with a carefully designed system prompt that asks for a mix of definition / concept / relationship / worked-example / edge-case / misconception cards, enforces atomic cards (one idea each), and rejects yes/no trivia.
4. Cards are de-duplicated by token overlap (Jaccard ≥ 0.7 collapses near-duplicates) and quality-filtered before showing you a preview screen where you can edit or delete any card.
5. Save the deck → your progress lives in IndexedDB, scheduled by an **SM-2** spaced-repetition algorithm with a 4-button Again/Hard/Good/Easy rating scheme (like Anki).
6. Study. Cards you struggle with come back soon; ones you know fade to long intervals. Cards that cross the 21-day interval graduate to "mastered".

## Quick start

```bash
cp .env.local.example .env.local
# Paste a real GROQ_API_KEY from https://console.groq.com/keys
npm install
npm run dev
```

Then open http://localhost:3000 and drop in a PDF.

## Architecture

```
Browser                                   Server (Next.js API route)
┌───────────────────┐                     ┌──────────────────────────┐
│ pdfjs-dist        │─ chunks ──────────▶│ /api/generate            │
│ chunker           │                     │                          │
│ SM-2 scheduler    │                     │ Groq SDK                 │
│ IndexedDB (idb)   │◀──── cards ────────│ Llama 3.3 70B (primary)  │
│ Framer Motion UI  │                     │ Llama 3.1 8B (fallback)  │
└───────────────────┘                     └──────────────────────────┘
```

No database, no auth. Every user's decks live in their browser's IndexedDB.

## Key files

- `lib/pdf.ts` — client-side pdfjs extraction + paragraph-aware chunking
- `lib/groq.ts` — system prompt, dedupe, quality filters
- `lib/srs.ts` — SM-2 spaced-repetition algorithm (pure, testable)
- `lib/db.ts` — IndexedDB wrapper for decks / cards / review events
- `app/api/generate/route.ts` — server-side Groq call with automatic fallback model
- `app/upload/page.tsx` — drag-drop → parse → generate with live progress → review → save
- `app/review/[id]/page.tsx` — review session (card flip, keyboard shortcuts, confetti on finish)
- `app/deck/[id]/page.tsx` — deck detail (stats, buckets, manual card CRUD)
- `app/page.tsx` — deck grid (search, sort, mastery bars)

## Key decisions and tradeoffs

**Local-first storage (IndexedDB) over a cloud DB.**
Chose zero-cost, zero-auth, instant-load. Downside: decks don't sync across devices and can be cleared by browser storage eviction. For the target use-case (a student studying their own material over a week), that tradeoff was right. The entire storage layer lives behind `lib/db.ts`, so swapping in Supabase later would be a one-file change.

**Client-side PDF parsing.**
PDFs never touch our server. Upside: faster, cheaper (no upload bandwidth), more private. Downside: very large scanned PDFs could be slow in the browser, and image-only PDFs produce no text. Caught the image-only case with an explicit error message. 50MB cap keeps the experience responsive.

**Groq + Llama 3.3 70B over GPT-4o or Claude.**
~10× cheaper and ~3–5× faster than OpenAI/Anthropic for this kind of structured extraction work. Quality has been excellent on real PDFs I tested. A fallback to `llama-3.1-8b-instant` kicks in if the primary model rate-limits or errors, so the user never sees a total failure from a single-chunk blip.

**Per-chunk generation, not one giant call.**
Lets the UI show real progress ("Section 3 of 7 · 14 cards so far") instead of a dead spinner. Also keeps each prompt inside a healthy context window so card quality stays high, even for long PDFs. A single bad chunk fails gracefully without tanking the whole deck.

**SM-2 over FSRS (Free Spaced Repetition Scheduler).**
FSRS is newer and arguably better, but it's materially more complex to implement and tune. SM-2 is what Anki has used for decades, it's well-understood, and it gives the right feel — cards you get wrong come back fast, cards you nail fade out. Easy swap later if this ships.

**Strict JSON response format.**
Groq supports `response_format: { type: "json_object" }`, so we never parse free-form text. Combined with an explicit schema in the system prompt, this basically eliminates parse errors.

**Post-generation quality pass.**
Even a good model occasionally produces near-duplicate cards or low-effort yes/no questions. A small deterministic dedupe + quality filter (`dedupeCards`, `filterQuality` in `lib/groq.ts`) cleans those up before the user ever sees them. Cheap to run; visible quality lift.

## Delight details I sweated

- Dark-mode-first, subtle radial gradient backdrop
- Framer Motion crossfades between phases (upload → parsing → generating → review)
- 3D card flip in the review session; click or `Space` to flip, `1–4` to rate
- Live-streaming "latest cards" preview during generation so the wait feels productive
- Confetti on session complete + a summary line that adapts to how you did
- Hoverable edit/delete controls; inline editing on deck detail
- Mastery bar that shows new/learning/mastered as a single stacked gradient
- Empty state on the home page that points you to your first deck

## What I'd improve with more time

1. **FSRS scheduler** as an opt-in replacement for SM-2 — better long-term retention in practice.
2. **Cloze deletions** (fill-in-the-blank cards) as a card type, especially for definitions and formulas.
3. **Image cards** — pull figures out of the PDF and attach them as answer context.
4. **Shareable decks** — "Export to JSON" + an anonymous-share endpoint so friends can clone your deck.
5. **Offline-first PWA** — service worker + installable on mobile, since IndexedDB already works offline.
6. **Embeddings-based dedupe** — current Jaccard dedupe misses semantically identical but textually different cards.
7. **Analytics chart** on the deck detail page — retention curve over time.
8. **Accessibility pass** — more ARIA, better keyboard flow throughout (review is already good).
9. **Test suite** — `lib/srs.ts` and `lib/groq.ts` are pure and would be trivial to cover with vitest.

## Interesting challenges

- **pdfjs in Next.js App Router.** Getting the worker to load without self-hosting it was fiddly. Pinning to `cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs` works because the version of `pdfjs-dist` npm ships always has a matching worker on cdnjs.
- **Chunking that doesn't lose context.** Naively splitting every N characters produced cards like "…continuing the previous sentence…". Switched to a paragraph-first chunker that respects blank lines and only falls back to sentence splits for one giant paragraph.
- **Preventing "the passage"-style cards.** Early iterations had the model write cards like "What does the passage say about X?" which are useless once you've left the passage. Fixed in two places: an explicit rule in the system prompt and a regex filter that drops them if the model still slips up.
- **Session queue composition.** Letting every due card dominate a session means new cards never get learned. `buildReviewQueue` caps new cards at 10 per session and prioritises most-overdue first, interleaved with a dash of new, so the session always ends in a reasonable time.

## Security

- `GROQ_API_KEY` is server-side only. It's never sent to the browser — all Groq calls go through `/api/generate`.
- `.env.local` is gitignored. `.env.local.example` is committed with placeholder text.
- No user auth means no secrets to store per-user. IndexedDB is origin-scoped, so one user's decks are invisible to another even on the same machine (different browsers/profiles).

## Scripts

```bash
npm run dev     # dev server
npm run build   # production build
npm start       # run production build
```
