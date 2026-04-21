/**
 * SM-2 Spaced Repetition algorithm.
 *
 * Adapted from the classic SuperMemo 2 algorithm, with a 4-button grading
 * scheme (Again / Hard / Good / Easy) matching what Anki popularised.
 *
 * Pure functions over an SrsState so the algorithm is easy to unit test.
 */
import type { Card, Rating } from "./types";

export interface SrsState {
  easeFactor: number;
  interval: number; // days
  repetitions: number;
  lapses: number;
}

export const INITIAL_EASE = 2.5;
export const MIN_EASE = 1.3;
const DAY_MS = 24 * 60 * 60 * 1000;

export function initialSrsState(): SrsState {
  return {
    easeFactor: INITIAL_EASE,
    interval: 0,
    repetitions: 0,
    lapses: 0,
  };
}

/**
 * Rating scale:
 *  0 = Again — total blackout. Reset reps, add lapse, short interval.
 *  1 = Hard  — correct but struggled. Gentler interval bump, ease penalty.
 *  2 = Good  — correct with some effort. Standard SM-2 progression.
 *  3 = Easy  — trivial. Bigger interval bump and ease bump.
 */
export function scheduleNext(state: SrsState, rating: Rating): SrsState {
  let { easeFactor, interval, repetitions, lapses } = state;

  // Update ease factor per SM-2 (mapping 0..3 to quality 0..5)
  // q: 0=2, 1=3, 2=4, 3=5
  const q = rating + 2;
  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (easeFactor < MIN_EASE) easeFactor = MIN_EASE;

  if (rating === 0) {
    // Lapse: send back to start with a short relearning step (~10 minutes
    // expressed as a small fraction of a day so it pops back quickly).
    repetitions = 0;
    lapses += 1;
    interval = 10 / (60 * 24); // ~10 min
  } else {
    repetitions += 1;
    if (repetitions === 1) {
      interval = rating === 1 ? 1 : rating === 2 ? 1 : 3;
    } else if (repetitions === 2) {
      interval = rating === 1 ? 3 : rating === 2 ? 6 : 10;
    } else {
      const multiplier =
        rating === 1
          ? Math.max(1.2, easeFactor - 0.5)
          : rating === 2
            ? easeFactor
            : easeFactor * 1.3;
      interval = Math.round(interval * multiplier);
      if (interval < 1) interval = 1;
    }
  }

  return { easeFactor, interval, repetitions, lapses };
}

export function applyReviewToCard(card: Card, rating: Rating, now = Date.now()): Card {
  const next = scheduleNext(
    {
      easeFactor: card.easeFactor,
      interval: card.interval,
      repetitions: card.repetitions,
      lapses: card.lapses,
    },
    rating,
  );
  return {
    ...card,
    ...next,
    dueDate: now + next.interval * DAY_MS,
    lastReviewedAt: now,
  };
}

export function isDue(card: Card, now = Date.now()): boolean {
  return card.dueDate <= now;
}

/**
 * Build a review queue for a session.
 * - Prioritise cards that are overdue.
 * - Limit to `limit` cards per session so the user gets a clear endpoint.
 * - Interleave new cards so first-time learning doesn't dominate a session.
 */
export function buildReviewQueue(
  cards: Card[],
  opts: { limit?: number; now?: number; maxNew?: number } = {},
): Card[] {
  const now = opts.now ?? Date.now();
  const limit = opts.limit ?? 30;
  const maxNew = opts.maxNew ?? 10;

  const due: Card[] = [];
  const fresh: Card[] = [];
  for (const c of cards) {
    if (c.repetitions === 0 && c.dueDate <= now) fresh.push(c);
    else if (c.dueDate <= now) due.push(c);
  }
  // Most overdue first
  due.sort((a, b) => a.dueDate - b.dueDate);
  // Stable order for new
  const newSlice = fresh.slice(0, maxNew);
  const combined = [...due, ...newSlice];
  return combined.slice(0, limit);
}
