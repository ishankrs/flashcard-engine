import type { CardType } from "./types";

export interface GeneratedCard {
  front: string;
  back: string;
  type: CardType;
}

export const CARD_GEN_SYSTEM_PROMPT = `You are a master teacher who crafts flashcards that stick.

Your job: turn a passage into a small set of high-quality flashcards optimised for long-term retention using active recall.

RULES
- Each card tests ONE atomic idea. If you're tempted to write "and", split it.
- Questions are specific and unambiguous. Avoid yes/no and trivia.
- Answers are concise but complete — a sentence or two, not a paragraph.
- Prefer conceptual understanding ("Why…", "How…", "What happens when…") over rote facts where possible.
- For quantitative material, include at least one worked example card with the solution steps.
- Call out common misconceptions or edge cases when the passage contains them.
- Never invent facts not supported by the passage.
- Never reference "the passage" or "the text" in the card — the student won't have it.

CARD TYPES (use a mix appropriate to the content)
- "definition": asks for the meaning of a term
- "concept": asks why/how something works
- "relationship": asks how two ideas connect or contrast
- "example": a worked example with step-by-step reasoning in the answer
- "edge_case": a subtle case, exception, or boundary condition
- "misconception": flags a common mistake and the correct intuition

OUTPUT
Return strict JSON of the form:
{ "cards": [ { "front": "...", "back": "...", "type": "concept" }, ... ] }

Produce 5 to 10 cards per passage. Fewer, great cards > many weak cards.`;

export function buildUserPrompt(chunk: string, chunkIndex: number, totalChunks: number, deckTitle?: string) {
  const context = deckTitle ? `Source: "${deckTitle}" (section ${chunkIndex + 1} of ${totalChunks}).` : `Section ${chunkIndex + 1} of ${totalChunks}.`;
  return `${context}

PASSAGE:
"""
${chunk}
"""

Generate the flashcards now. Respond with JSON only.`;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "and",
  "or",
  "but",
  "with",
  "by",
  "as",
  "it",
  "its",
  "this",
  "that",
  "these",
  "those",
  "how",
  "what",
  "why",
  "when",
  "does",
  "do",
  "can",
  "be",
  "been",
  "has",
  "have",
]);

function normaliseForCompare(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .join(" ");
}

function tokens(s: string): Set<string> {
  return new Set(normaliseForCompare(s).split(" ").filter(Boolean));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Dedupe cards whose fronts look near-identical (Jaccard overlap >= 0.7).
 * Keep the one with the longer back (usually richer).
 */
export function dedupeCards(cards: GeneratedCard[]): GeneratedCard[] {
  const kept: { card: GeneratedCard; tokenSet: Set<string> }[] = [];
  for (const card of cards) {
    const tSet = tokens(card.front);
    let duplicateOf = -1;
    for (let i = 0; i < kept.length; i++) {
      if (jaccard(tSet, kept[i].tokenSet) >= 0.7) {
        duplicateOf = i;
        break;
      }
    }
    if (duplicateOf === -1) {
      kept.push({ card, tokenSet: tSet });
    } else if (card.back.length > kept[duplicateOf].card.back.length) {
      kept[duplicateOf] = { card, tokenSet: tSet };
    }
  }
  return kept.map((k) => k.card);
}

/**
 * Drop cards that are clearly low quality:
 *  - too short front / back
 *  - yes/no questions
 *  - front that references "the passage"/"the text"
 */
export function filterQuality(cards: GeneratedCard[]): GeneratedCard[] {
  const BAD_REFS = /(the (passage|text|document|above|below|author))/i;
  return cards.filter((c) => {
    if (!c.front || !c.back) return false;
    if (c.front.length < 8) return false;
    if (c.back.length < 4) return false;
    if (BAD_REFS.test(c.front) || BAD_REFS.test(c.back)) return false;
    if (/^(is|are|does|do|did|was|were|can|will|has|have)\s/i.test(c.front.trim())) {
      return false;
    }
    return true;
  });
}

const VALID_TYPES: CardType[] = [
  "definition",
  "concept",
  "relationship",
  "example",
  "edge_case",
  "misconception",
];

export function coerceGeneratedCards(raw: unknown): GeneratedCard[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as { cards?: unknown };
  if (!Array.isArray(obj.cards)) return [];
  const out: GeneratedCard[] = [];
  for (const c of obj.cards) {
    if (!c || typeof c !== "object") continue;
    const cc = c as Record<string, unknown>;
    const front = typeof cc.front === "string" ? cc.front.trim() : "";
    const back = typeof cc.back === "string" ? cc.back.trim() : "";
    const type =
      typeof cc.type === "string" && VALID_TYPES.includes(cc.type as CardType)
        ? (cc.type as CardType)
        : "concept";
    if (front && back) out.push({ front, back, type });
  }
  return out;
}
