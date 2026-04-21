"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Search, Plus, BookOpen, Sparkles, Flame, Clock } from "lucide-react";
import {
  computeDeckStats,
  getAllDecks,
  getCardsByDeck,
  type DeckStats,
} from "@/lib/db";
import type { Card, Deck } from "@/lib/types";
import { MasteryBar } from "@/components/MasteryBar";
import { formatRelativeTime } from "@/lib/utils";

type EnrichedDeck = Deck & { stats: DeckStats; cards: Card[] };
type SortKey = "recent" | "due" | "mastery" | "title";

export default function HomePage() {
  const [decks, setDecks] = useState<EnrichedDeck[] | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("recent");

  useEffect(() => {
    (async () => {
      const ds = await getAllDecks();
      const enriched: EnrichedDeck[] = await Promise.all(
        ds.map(async (d) => {
          const cards = await getCardsByDeck(d.id);
          return { ...d, cards, stats: computeDeckStats(cards) };
        }),
      );
      setDecks(enriched);
    })();
  }, []);

  const filtered = useMemo(() => {
    if (!decks) return [];
    const q = query.trim().toLowerCase();
    const matched = q
      ? decks.filter(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            (d.description || "").toLowerCase().includes(q),
        )
      : decks.slice();
    return matched.sort((a, b) => {
      switch (sort) {
        case "due":
          return b.stats.dueCount - a.stats.dueCount;
        case "mastery":
          return b.stats.masteryPct - a.stats.masteryPct;
        case "title":
          return a.title.localeCompare(b.title);
        case "recent":
        default:
          return (
            (b.lastStudiedAt ?? b.createdAt) - (a.lastStudiedAt ?? a.createdAt)
          );
      }
    });
  }, [decks, query, sort]);

  const totals = useMemo(() => {
    if (!decks) return { decks: 0, cards: 0, due: 0, mastered: 0 };
    return decks.reduce(
      (acc, d) => ({
        decks: acc.decks + 1,
        cards: acc.cards + d.stats.total,
        due: acc.due + d.stats.dueCount,
        mastered: acc.mastered + d.stats.masteredCount,
      }),
      { decks: 0, cards: 0, due: 0, mastered: 0 },
    );
  }, [decks]);

  if (decks === null) {
    return (
      <div className="max-w-6xl mx-auto px-6 py-16">
        <div className="text-[var(--muted)]">Loading your decks…</div>
      </div>
    );
  }

  if (decks.length === 0) {
    return <EmptyHome />;
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-10">
      <div className="flex items-end justify-between gap-6 flex-wrap mb-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Your decks</h1>
          <div className="mt-1 text-sm text-[var(--muted)] flex items-center gap-4 flex-wrap">
            <span>
              {totals.decks} deck{totals.decks === 1 ? "" : "s"} ·{" "}
              {totals.cards} card{totals.cards === 1 ? "" : "s"}
            </span>
            {totals.due > 0 && (
              <span className="inline-flex items-center gap-1 text-[var(--warning)]">
                <Flame className="w-3.5 h-3.5" /> {totals.due} due now
              </span>
            )}
            {totals.mastered > 0 && (
              <span className="inline-flex items-center gap-1 text-[var(--success)]">
                <Sparkles className="w-3.5 h-3.5" /> {totals.mastered} mastered
              </span>
            )}
          </div>
        </div>
        <Link
          href="/upload"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] text-black font-medium hover:opacity-90"
        >
          <Plus className="w-4 h-4" /> New deck
        </Link>
      </div>

      <div className="flex items-center gap-3 mb-6">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search decks"
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-sm focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-sm focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="recent">Recent</option>
          <option value="due">Most due</option>
          <option value="mastery">Most mastered</option>
          <option value="title">A–Z</option>
        </select>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((deck, i) => (
          <motion.div
            key={deck.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.02 }}
          >
            <Link
              href={`/deck/${deck.id}`}
              className="block p-5 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--muted)]/50 hover:bg-[var(--surface-2)] transition group"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{deck.title}</div>
                  <div className="text-xs text-[var(--muted)] mt-0.5 inline-flex items-center gap-1">
                    <BookOpen className="w-3 h-3" /> {deck.stats.total} cards
                    {deck.lastStudiedAt && (
                      <>
                        <span>·</span>
                        <Clock className="w-3 h-3" />{" "}
                        {formatRelativeTime(deck.lastStudiedAt)}
                      </>
                    )}
                  </div>
                </div>
                {deck.stats.dueCount > 0 && (
                  <span className="shrink-0 text-xs font-medium px-2 py-1 rounded-full bg-[var(--warning)]/10 text-[var(--warning)] border border-[var(--warning)]/20">
                    {deck.stats.dueCount} due
                  </span>
                )}
              </div>
              <div className="mb-3">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-[var(--muted)]">Mastery</span>
                  <span className="font-medium">{deck.stats.masteryPct}%</span>
                </div>
                <MasteryBar
                  newCount={deck.stats.newCount}
                  learningCount={deck.stats.learningCount}
                  masteredCount={deck.stats.masteredCount}
                />
              </div>
              <div className="text-xs text-[var(--muted)] flex items-center gap-3">
                <span>{deck.stats.newCount} new</span>
                <span>{deck.stats.learningCount} learning</span>
                <span>{deck.stats.masteredCount} mastered</span>
              </div>
            </Link>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function EmptyHome() {
  return (
    <div className="max-w-2xl mx-auto px-6 py-20 text-center">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div className="mx-auto w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] grid place-items-center mb-6 shadow-xl shadow-purple-500/30">
          <Sparkles className="w-8 h-8 text-white" />
        </div>
        <h1 className="text-3xl font-semibold tracking-tight mb-2">
          Make something stick.
        </h1>
        <p className="text-[var(--muted)] mb-8 max-w-md mx-auto">
          Drop in a PDF — a textbook chapter, lecture notes, a paper — and get
          back a spaced-repetition deck tuned to how you actually remember.
        </p>
        <Link
          href="/upload"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--accent)] text-black font-medium hover:opacity-90"
        >
          <Plus className="w-4 h-4" /> Create your first deck
        </Link>
      </motion.div>
    </div>
  );
}
