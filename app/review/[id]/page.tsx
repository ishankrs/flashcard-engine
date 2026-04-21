"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import confetti from "canvas-confetti";
import { ArrowLeft, Keyboard, Sparkles } from "lucide-react";
import {
  bucketCard,
  getCardsByDeck,
  getDeck,
  putCard,
  putReview,
  updateDeck,
} from "@/lib/db";
import { applyReviewToCard, buildReviewQueue } from "@/lib/srs";
import type { Card, Deck, Rating } from "@/lib/types";
import { CardTypeBadge } from "@/components/CardTypeBadge";
import { randomId } from "@/lib/utils";

interface SessionStats {
  reviewed: number;
  again: number;
  hard: number;
  good: number;
  easy: number;
  graduatedToMastery: number;
}

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [deck, setDeck] = useState<Deck | null>(null);
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [stats, setStats] = useState<SessionStats>({
    reviewed: 0,
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
    graduatedToMastery: 0,
  });
  const [done, setDone] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const celebratedRef = useRef(false);

  useEffect(() => {
    (async () => {
      const d = await getDeck(id);
      if (!d) {
        router.push("/");
        return;
      }
      setDeck(d);
      const cards = await getCardsByDeck(id);
      const q = buildReviewQueue(cards, { limit: 30, maxNew: 10 });
      setQueue(q);
      if (q.length === 0) setDone(true);
    })();
  }, [id, router]);

  const current = queue && index < queue.length ? queue[index] : null;

  const rate = useCallback(
    async (rating: Rating) => {
      if (!current || transitioning || !flipped) return;
      setTransitioning(true);

      const beforeBucket = bucketCard(current);
      const updated = applyReviewToCard(current, rating);
      const afterBucket = bucketCard(updated);
      const graduated =
        beforeBucket !== "mastered" && afterBucket === "mastered";

      await putCard(updated);
      await putReview({
        id: randomId(),
        cardId: current.id,
        deckId: current.deckId,
        rating,
        reviewedAt: Date.now(),
        intervalBefore: current.interval,
        intervalAfter: updated.interval,
      });
      await updateDeck(current.deckId, { lastStudiedAt: Date.now() });

      setStats((s) => ({
        reviewed: s.reviewed + 1,
        again: s.again + (rating === 0 ? 1 : 0),
        hard: s.hard + (rating === 1 ? 1 : 0),
        good: s.good + (rating === 2 ? 1 : 0),
        easy: s.easy + (rating === 3 ? 1 : 0),
        graduatedToMastery: s.graduatedToMastery + (graduated ? 1 : 0),
      }));

      // Brief pause so the rating highlight feels satisfying.
      setTimeout(() => {
        setFlipped(false);
        setTransitioning(false);
        if (queue && index + 1 >= queue.length) setDone(true);
        else setIndex((i) => i + 1);
      }, 180);
    },
    [current, flipped, queue, index, transitioning],
  );

  // Keyboard shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (done) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        rate((Number(e.key) - 1) as Rating);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flipped, rate, done]);

  useEffect(() => {
    if (done && !celebratedRef.current && stats.reviewed > 0) {
      celebratedRef.current = true;
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
        colors: ["#a78bfa", "#f472b6", "#34d399"],
      });
    }
  }, [done, stats.reviewed]);

  if (!deck || queue === null) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-24 text-center text-[var(--muted)]">
        Loading…
      </div>
    );
  }

  if (done) {
    return (
      <SessionComplete deck={deck} stats={stats} />
    );
  }

  const progress = (index / Math.max(1, queue.length)) * 100;

  return (
    <div className="max-w-3xl mx-auto px-6 py-8">
      <div className="flex items-center justify-between mb-6">
        <Link
          href={`/deck/${deck.id}`}
          className="inline-flex items-center gap-1.5 text-sm text-[var(--muted)] hover:text-[var(--foreground)]"
        >
          <ArrowLeft className="w-4 h-4" /> {deck.title}
        </Link>
        <div className="text-sm text-[var(--muted)]">
          {index + 1} / {queue.length}
        </div>
      </div>

      <div className="h-1 w-full bg-[var(--surface-2)] rounded-full overflow-hidden mb-8">
        <motion.div
          className="h-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)]"
          animate={{ width: `${progress}%` }}
          transition={{ ease: "easeOut", duration: 0.3 }}
        />
      </div>

      {current && (
        <div
          className="perspective select-none"
          onClick={() => !transitioning && setFlipped((f) => !f)}
        >
          <motion.div
            key={current.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative h-[360px] w-full cursor-pointer"
          >
            <motion.div
              className="preserve-3d relative h-full w-full"
              animate={{ rotateY: flipped ? 180 : 0 }}
              transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <CardFace side="front" card={current} flipped={flipped}>
                <div className="flex items-center gap-2 mb-4">
                  <CardTypeBadge type={current.type} />
                  <span className="text-xs text-[var(--muted)]">Question</span>
                </div>
                <div className="text-2xl font-medium leading-snug">
                  {current.front}
                </div>
                <div className="absolute bottom-5 left-0 right-0 text-center text-xs text-[var(--muted)]">
                  Click or press <kbd className="kbd">Space</kbd> to reveal
                </div>
              </CardFace>
              <CardFace side="back" card={current} flipped={flipped}>
                <div className="flex items-center gap-2 mb-4">
                  <CardTypeBadge type={current.type} />
                  <span className="text-xs text-[var(--muted)]">Answer</span>
                </div>
                <div className="text-lg leading-relaxed whitespace-pre-wrap">
                  {current.back}
                </div>
              </CardFace>
            </motion.div>
          </motion.div>
        </div>
      )}

      <AnimatePresence>
        {flipped && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="mt-8 grid grid-cols-4 gap-2"
          >
            <RatingButton
              label="Again"
              hint="1"
              color="danger"
              onClick={() => rate(0)}
            />
            <RatingButton
              label="Hard"
              hint="2"
              color="warning"
              onClick={() => rate(1)}
            />
            <RatingButton
              label="Good"
              hint="3"
              color="accent"
              onClick={() => rate(2)}
            />
            <RatingButton
              label="Easy"
              hint="4"
              color="success"
              onClick={() => rate(3)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-10 text-xs text-[var(--muted)] flex items-center gap-2 justify-center">
        <Keyboard className="w-3.5 h-3.5" />
        <span>
          <kbd className="kbd">Space</kbd> flip ·{" "}
          <kbd className="kbd">1–4</kbd> rate
        </span>
      </div>

      <style>{`
        .kbd {
          display: inline-block;
          padding: 1px 6px;
          font-family: var(--font-geist-mono), monospace;
          font-size: 11px;
          border: 1px solid var(--border);
          border-bottom-width: 2px;
          border-radius: 4px;
          background: var(--surface);
        }
      `}</style>
    </div>
  );
}

function CardFace({
  side,
  flipped,
  children,
}: {
  side: "front" | "back";
  card: Card;
  flipped: boolean;
  children: React.ReactNode;
}) {
  const isBack = side === "back";
  return (
    <div
      className={`absolute inset-0 backface-hidden rounded-2xl p-8 flex flex-col bg-[var(--surface)] border border-[var(--border)] shadow-2xl shadow-black/20 ${
        isBack ? "rotate-y-180" : ""
      }`}
      style={{
        background:
          isBack === flipped
            ? "linear-gradient(145deg, var(--surface), var(--surface-2))"
            : "var(--surface)",
      }}
    >
      {children}
    </div>
  );
}

function RatingButton({
  label,
  hint,
  color,
  onClick,
}: {
  label: string;
  hint: string;
  color: "danger" | "warning" | "accent" | "success";
  onClick: () => void;
}) {
  const colorClass = {
    danger: "hover:bg-[var(--danger)]/20 hover:border-[var(--danger)]/40 text-[var(--danger)]",
    warning:
      "hover:bg-[var(--warning)]/15 hover:border-[var(--warning)]/40 text-[var(--warning)]",
    accent:
      "hover:bg-[var(--accent)]/15 hover:border-[var(--accent)]/40 text-[var(--accent)]",
    success:
      "hover:bg-[var(--success)]/15 hover:border-[var(--success)]/40 text-[var(--success)]",
  }[color];
  return (
    <button
      onClick={onClick}
      className={`py-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] font-medium transition ${colorClass}`}
    >
      <div className="text-sm">{label}</div>
      <div className="text-[10px] text-[var(--muted)] mt-0.5">{hint}</div>
    </button>
  );
}

function SessionComplete({
  deck,
  stats,
}: {
  deck: Deck;
  stats: SessionStats;
}) {
  const nothingReviewed = stats.reviewed === 0;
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
          {nothingReviewed
            ? "All caught up."
            : "Session complete."}
        </h1>
        <p className="text-[var(--muted)] mb-8">
          {nothingReviewed
            ? "No cards are due right now. Come back tomorrow or study a different deck."
            : buildSummaryLine(stats)}
        </p>

        {!nothingReviewed && (
          <div className="grid grid-cols-4 gap-2 max-w-md mx-auto mb-8">
            <StatPill label="Again" value={stats.again} tone="danger" />
            <StatPill label="Hard" value={stats.hard} tone="warning" />
            <StatPill label="Good" value={stats.good} tone="accent" />
            <StatPill label="Easy" value={stats.easy} tone="success" />
          </div>
        )}

        <div className="flex items-center gap-3 justify-center">
          <Link
            href={`/deck/${deck.id}`}
            className="px-4 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-2)]"
          >
            Back to deck
          </Link>
          <Link
            href="/"
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-black font-medium hover:opacity-90"
          >
            All decks
          </Link>
        </div>
      </motion.div>
    </div>
  );
}

function buildSummaryLine(stats: SessionStats): string {
  const parts = [
    `You reviewed ${stats.reviewed} card${stats.reviewed === 1 ? "" : "s"}.`,
  ];
  if (stats.graduatedToMastery > 0) {
    parts.push(
      `${stats.graduatedToMastery} graduated to mastery.`,
    );
  } else if (stats.good + stats.easy >= stats.reviewed * 0.8) {
    parts.push("Strong showing — keep it up.");
  } else if (stats.again > stats.reviewed / 2) {
    parts.push("Hard ones will come round again soon.");
  }
  return parts.join(" ");
}

function StatPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "danger" | "warning" | "accent" | "success";
}) {
  const toneClass = {
    danger: "text-[var(--danger)]",
    warning: "text-[var(--warning)]",
    accent: "text-[var(--accent)]",
    success: "text-[var(--success)]",
  }[tone];
  return (
    <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
      <div className={`text-2xl font-semibold ${toneClass}`}>{value}</div>
      <div className="text-xs text-[var(--muted)] mt-0.5">{label}</div>
    </div>
  );
}
