"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Card, Deck, ReviewEvent } from "./types";

interface FlashcardDB extends DBSchema {
  decks: {
    key: string;
    value: Deck;
    indexes: { createdAt: number };
  };
  cards: {
    key: string;
    value: Card;
    indexes: { deckId: string; dueDate: number };
  };
  reviews: {
    key: string;
    value: ReviewEvent;
    indexes: { cardId: string; deckId: string; reviewedAt: number };
  };
}

const DB_NAME = "recall-flashcards";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<FlashcardDB>> | null = null;

function getDB() {
  if (typeof window === "undefined") {
    throw new Error("IndexedDB is only available in the browser");
  }
  if (!dbPromise) {
    dbPromise = openDB<FlashcardDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("decks")) {
          const decks = db.createObjectStore("decks", { keyPath: "id" });
          decks.createIndex("createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains("cards")) {
          const cards = db.createObjectStore("cards", { keyPath: "id" });
          cards.createIndex("deckId", "deckId");
          cards.createIndex("dueDate", "dueDate");
        }
        if (!db.objectStoreNames.contains("reviews")) {
          const reviews = db.createObjectStore("reviews", { keyPath: "id" });
          reviews.createIndex("cardId", "cardId");
          reviews.createIndex("deckId", "deckId");
          reviews.createIndex("reviewedAt", "reviewedAt");
        }
      },
    });
  }
  return dbPromise;
}

// ----- Decks -----

export async function putDeck(deck: Deck) {
  const db = await getDB();
  await db.put("decks", deck);
}

export async function getDeck(id: string): Promise<Deck | undefined> {
  const db = await getDB();
  return db.get("decks", id);
}

export async function getAllDecks(): Promise<Deck[]> {
  const db = await getDB();
  const decks = await db.getAll("decks");
  return decks.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteDeck(id: string) {
  const db = await getDB();
  const tx = db.transaction(["decks", "cards", "reviews"], "readwrite");
  const cardKeys = await tx
    .objectStore("cards")
    .index("deckId")
    .getAllKeys(id);
  const reviewKeys = await tx
    .objectStore("reviews")
    .index("deckId")
    .getAllKeys(id);
  await Promise.all([
    ...cardKeys.map((k) => tx.objectStore("cards").delete(k)),
    ...reviewKeys.map((k) => tx.objectStore("reviews").delete(k)),
    tx.objectStore("decks").delete(id),
  ]);
  await tx.done;
}

export async function updateDeck(id: string, patch: Partial<Deck>) {
  const db = await getDB();
  const existing = await db.get("decks", id);
  if (!existing) return;
  await db.put("decks", { ...existing, ...patch });
}

// ----- Cards -----

export async function putCards(cards: Card[]) {
  const db = await getDB();
  const tx = db.transaction("cards", "readwrite");
  await Promise.all(cards.map((c) => tx.store.put(c)));
  await tx.done;
}

export async function putCard(card: Card) {
  const db = await getDB();
  await db.put("cards", card);
}

export async function getCard(id: string): Promise<Card | undefined> {
  const db = await getDB();
  return db.get("cards", id);
}

export async function getCardsByDeck(deckId: string): Promise<Card[]> {
  const db = await getDB();
  return db.getAllFromIndex("cards", "deckId", deckId);
}

export async function deleteCard(id: string) {
  const db = await getDB();
  await db.delete("cards", id);
}

// ----- Reviews -----

export async function putReview(review: ReviewEvent) {
  const db = await getDB();
  await db.put("reviews", review);
}

export async function getReviewsByDeck(
  deckId: string,
): Promise<ReviewEvent[]> {
  const db = await getDB();
  return db.getAllFromIndex("reviews", "deckId", deckId);
}

export async function getReviewsByCard(
  cardId: string,
): Promise<ReviewEvent[]> {
  const db = await getDB();
  return db.getAllFromIndex("reviews", "cardId", cardId);
}

// ----- Aggregates -----

export interface DeckStats {
  total: number;
  newCount: number;
  learningCount: number;
  masteredCount: number;
  dueCount: number;
  masteryPct: number;
}

const MASTERY_INTERVAL_DAYS = 21;

export function computeDeckStats(cards: Card[]): DeckStats {
  const now = Date.now();
  let newCount = 0;
  let learningCount = 0;
  let masteredCount = 0;
  let dueCount = 0;
  for (const c of cards) {
    if (c.repetitions === 0) newCount++;
    else if (c.interval >= MASTERY_INTERVAL_DAYS) masteredCount++;
    else learningCount++;
    if (c.dueDate <= now) dueCount++;
  }
  const total = cards.length;
  const masteryPct = total === 0 ? 0 : Math.round((masteredCount / total) * 100);
  return { total, newCount, learningCount, masteredCount, dueCount, masteryPct };
}

export function bucketCard(
  card: Card,
): "new" | "learning" | "mastered" {
  if (card.repetitions === 0) return "new";
  if (card.interval >= MASTERY_INTERVAL_DAYS) return "mastered";
  return "learning";
}
