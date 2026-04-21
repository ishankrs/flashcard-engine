export type CardType =
  | "definition"
  | "concept"
  | "relationship"
  | "example"
  | "edge_case"
  | "misconception";

export interface Card {
  id: string;
  deckId: string;
  front: string;
  back: string;
  type: CardType;
  tags?: string[];
  createdAt: number;

  // SM-2 state
  easeFactor: number; // typically 1.3 - 2.5+, starts at 2.5
  interval: number; // days until next review
  repetitions: number; // number of consecutive correct answers
  dueDate: number; // timestamp (ms)
  lapses: number; // number of times forgotten
  lastReviewedAt?: number;
}

export interface Deck {
  id: string;
  title: string;
  description?: string;
  source: "pdf" | "manual";
  sourceFilename?: string;
  createdAt: number;
  lastStudiedAt?: number;
}

export interface ReviewEvent {
  id: string;
  cardId: string;
  deckId: string;
  rating: 0 | 1 | 2 | 3; // Again | Hard | Good | Easy
  reviewedAt: number;
  intervalBefore: number;
  intervalAfter: number;
}

export type Rating = 0 | 1 | 2 | 3;

export const RATING_LABELS: Record<Rating, string> = {
  0: "Again",
  1: "Hard",
  2: "Good",
  3: "Easy",
};

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  definition: "Definition",
  concept: "Concept",
  relationship: "Relationship",
  example: "Example",
  edge_case: "Edge case",
  misconception: "Misconception",
};
