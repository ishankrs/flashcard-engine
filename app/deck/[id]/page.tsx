"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Play,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  Flame,
  Sparkles,
  BookOpen,
} from "lucide-react";
import {
  bucketCard,
  computeDeckStats,
  deleteCard,
  deleteDeck,
  getCardsByDeck,
  getDeck,
  putCard,
  updateDeck,
} from "@/lib/db";
import type { Card, CardType, Deck } from "@/lib/types";
import { MasteryBar } from "@/components/MasteryBar";
import { CardTypeBadge } from "@/components/CardTypeBadge";
import { formatDueDate, randomId } from "@/lib/utils";

export default function DeckDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [deck, setDeck] = useState<Deck | null>(null);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [addingCard, setAddingCard] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);

  const refresh = useCallback(async () => {
    const d = await getDeck(id);
    if (!d) {
      router.push("/");
      return;
    }
    setDeck(d);
    const c = await getCardsByDeck(id);
    setCards(c);
  }, [id, router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const stats = useMemo(
    () => (cards ? computeDeckStats(cards) : null),
    [cards],
  );
  const bucketed = useMemo(() => {
    if (!cards) return null;
    const groups = { due: [] as Card[], new: [] as Card[], learning: [] as Card[], mastered: [] as Card[] };
    const now = Date.now();
    for (const c of cards) {
      const b = bucketCard(c);
      if (c.dueDate <= now && b !== "new") groups.due.push(c);
      else groups[b].push(c);
    }
    groups.due.sort((a, b) => a.dueDate - b.dueDate);
    groups.learning.sort((a, b) => a.dueDate - b.dueDate);
    groups.mastered.sort((a, b) => a.dueDate - b.dueDate);
    return groups;
  }, [cards]);

  if (!deck || !cards || !stats || !bucketed) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-24 text-center text-[var(--muted)]">
        Loading…
      </div>
    );
  }

  const canStudy = stats.dueCount > 0 || stats.newCount > 0;

  return (
    <div className="max-w-4xl mx-auto px-6 py-10">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm text-[var(--muted)] hover:text-[var(--foreground)] mb-6"
      >
        <ArrowLeft className="w-4 h-4" /> All decks
      </Link>

      <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
        <div className="min-w-0 flex-1">
          {!editingTitle ? (
            <h1
              className="text-3xl font-semibold tracking-tight inline-flex items-center gap-2 group"
              onDoubleClick={() => {
                setTitleDraft(deck.title);
                setEditingTitle(true);
              }}
            >
              {deck.title}
              <button
                onClick={() => {
                  setTitleDraft(deck.title);
                  setEditingTitle(true);
                }}
                className="opacity-0 group-hover:opacity-100 text-[var(--muted)] hover:text-[var(--foreground)] p-1"
                title="Rename"
              >
                <Pencil className="w-4 h-4" />
              </button>
            </h1>
          ) : (
            <div className="flex items-center gap-2">
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                autoFocus
                className="text-3xl font-semibold bg-transparent border-b border-[var(--accent)] focus:outline-none flex-1"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    updateDeck(deck.id, { title: titleDraft.trim() || deck.title }).then(refresh);
                    setEditingTitle(false);
                  } else if (e.key === "Escape") {
                    setEditingTitle(false);
                  }
                }}
              />
              <button
                onClick={async () => {
                  await updateDeck(deck.id, {
                    title: titleDraft.trim() || deck.title,
                  });
                  setEditingTitle(false);
                  refresh();
                }}
                className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--success)]"
              >
                <Check className="w-4 h-4" />
              </button>
              <button
                onClick={() => setEditingTitle(false)}
                className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <div className="text-sm text-[var(--muted)] mt-2 flex items-center gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1">
              <BookOpen className="w-3.5 h-3.5" /> {stats.total} cards
            </span>
            {stats.dueCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[var(--warning)]">
                <Flame className="w-3.5 h-3.5" /> {stats.dueCount} due
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[var(--success)]">
              <Sparkles className="w-3.5 h-3.5" /> {stats.masteryPct}% mastered
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowConfirmDelete(true)}
            className="px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--muted)] hover:text-[var(--danger)] hover:border-[var(--danger)]/40 text-sm"
          >
            Delete deck
          </button>
          <button
            onClick={() => router.push(`/review/${deck.id}`)}
            disabled={!canStudy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] text-black font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Play className="w-4 h-4" />{" "}
            {canStudy ? "Study now" : "All caught up"}
          </button>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] mb-8">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="text-[var(--muted)]">Progress</span>
          <span className="font-medium">{stats.masteryPct}%</span>
        </div>
        <MasteryBar
          newCount={stats.newCount}
          learningCount={stats.learningCount}
          masteredCount={stats.masteredCount}
        />
        <div className="mt-3 text-xs text-[var(--muted)] flex items-center gap-3">
          <LegendDot color="var(--success)" /> Mastered ({stats.masteredCount})
          <LegendDot color="var(--accent)" /> Learning ({stats.learningCount})
          <LegendDot color="var(--border)" /> New ({stats.newCount})
        </div>
      </div>

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold">Cards</h2>
        <button
          onClick={() => setAddingCard(true)}
          className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-2)]"
        >
          <Plus className="w-3.5 h-3.5" /> Add card
        </button>
      </div>

      <AnimatePresence>
        {addingCard && (
          <AddCardForm
            deckId={deck.id}
            onCancel={() => setAddingCard(false)}
            onSaved={() => {
              setAddingCard(false);
              refresh();
            }}
          />
        )}
      </AnimatePresence>

      <Section
        label="Due"
        count={bucketed.due.length}
        cards={bucketed.due}
        onChanged={refresh}
      />
      <Section
        label="New"
        count={bucketed.new.length}
        cards={bucketed.new}
        onChanged={refresh}
      />
      <Section
        label="Learning"
        count={bucketed.learning.length}
        cards={bucketed.learning}
        onChanged={refresh}
      />
      <Section
        label="Mastered"
        count={bucketed.mastered.length}
        cards={bucketed.mastered}
        onChanged={refresh}
      />

      {showConfirmDelete && (
        <div className="fixed inset-0 bg-black/60 grid place-items-center z-50 p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 max-w-sm w-full">
            <h3 className="text-lg font-semibold mb-1">Delete this deck?</h3>
            <p className="text-sm text-[var(--muted)] mb-5">
              &quot;{deck.title}&quot; and all {stats.total} cards will be permanently
              removed. This can&apos;t be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowConfirmDelete(false)}
                className="px-3 py-1.5 rounded-md bg-[var(--surface-2)] text-sm"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await deleteDeck(deck.id);
                  router.push("/");
                }}
                className="px-3 py-1.5 rounded-md bg-[var(--danger)] text-black font-medium text-sm"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LegendDot({ color }: { color: string }) {
  return (
    <span
      className="inline-block w-2 h-2 rounded-full mr-1"
      style={{ background: color }}
    />
  );
}

function Section({
  label,
  count,
  cards,
  onChanged,
}: {
  label: string;
  count: number;
  cards: Card[];
  onChanged: () => void;
}) {
  const [expanded, setExpanded] = useState(label === "Due");
  if (count === 0) return null;
  return (
    <div className="mb-6">
      <button
        onClick={() => setExpanded((e) => !e)}
        className="text-sm text-[var(--muted)] hover:text-[var(--foreground)] mb-2 inline-flex items-center gap-2"
      >
        <span className="font-medium">{label}</span>
        <span className="text-xs">({count})</span>
        <span className="text-xs">{expanded ? "hide" : "show"}</span>
      </button>
      {expanded && (
        <div className="grid md:grid-cols-2 gap-3">
          {cards.map((c) => (
            <CardRow key={c.id} card={c} onChanged={onChanged} />
          ))}
        </div>
      )}
    </div>
  );
}

function CardRow({
  card,
  onChanged,
}: {
  card: Card;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  return (
    <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--muted)]/40 transition group">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <CardTypeBadge type={card.type} />
          <span className="text-[10px] text-[var(--muted)]">
            {formatDueDate(card.dueDate)}
          </span>
        </div>
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
          {!editing ? (
            <>
              <button
                onClick={() => setEditing(true)}
                className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--foreground)]"
                title="Edit"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={async () => {
                  await deleteCard(card.id);
                  onChanged();
                }}
                className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--danger)]"
                title="Delete"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <button
                onClick={async () => {
                  await putCard({
                    ...card,
                    front: front.trim() || card.front,
                    back: back.trim() || card.back,
                  });
                  setEditing(false);
                  onChanged();
                }}
                className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--success)]"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setFront(card.front);
                  setBack(card.back);
                  setEditing(false);
                }}
                className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--muted)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
      {!editing ? (
        <>
          <div className="font-medium text-sm mb-2">{card.front}</div>
          <div className="text-sm text-[var(--muted)] whitespace-pre-wrap">
            {card.back}
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <textarea
            value={front}
            onChange={(e) => setFront(e.target.value)}
            className="w-full bg-[var(--background)] border border-[var(--border)] rounded-md p-2 text-sm focus:border-[var(--accent)] focus:outline-none resize-none"
            rows={2}
          />
          <textarea
            value={back}
            onChange={(e) => setBack(e.target.value)}
            className="w-full bg-[var(--background)] border border-[var(--border)] rounded-md p-2 text-sm text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none resize-none"
            rows={3}
          />
        </div>
      )}
    </div>
  );
}

function AddCardForm({
  deckId,
  onCancel,
  onSaved,
}: {
  deckId: string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [type, setType] = useState<CardType>("concept");
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--accent)]/40 mb-6"
    >
      <div className="flex items-center gap-2 mb-3">
        <select
          value={type}
          onChange={(e) => setType(e.target.value as CardType)}
          className="px-2 py-1 text-xs bg-[var(--background)] border border-[var(--border)] rounded-md"
        >
          <option value="definition">Definition</option>
          <option value="concept">Concept</option>
          <option value="relationship">Relationship</option>
          <option value="example">Example</option>
          <option value="edge_case">Edge case</option>
          <option value="misconception">Misconception</option>
        </select>
      </div>
      <textarea
        value={front}
        onChange={(e) => setFront(e.target.value)}
        placeholder="Question"
        className="w-full bg-[var(--background)] border border-[var(--border)] rounded-md p-2 text-sm mb-2 focus:border-[var(--accent)] focus:outline-none resize-none"
        rows={2}
        autoFocus
      />
      <textarea
        value={back}
        onChange={(e) => setBack(e.target.value)}
        placeholder="Answer"
        className="w-full bg-[var(--background)] border border-[var(--border)] rounded-md p-2 text-sm focus:border-[var(--accent)] focus:outline-none resize-none"
        rows={3}
      />
      <div className="flex justify-end gap-2 mt-3">
        <button
          onClick={onCancel}
          className="px-3 py-1.5 text-sm rounded-md bg-[var(--surface-2)]"
        >
          Cancel
        </button>
        <button
          disabled={!front.trim() || !back.trim()}
          onClick={async () => {
            const now = Date.now();
            await putCard({
              id: randomId(),
              deckId,
              front: front.trim(),
              back: back.trim(),
              type,
              createdAt: now,
              easeFactor: 2.5,
              interval: 0,
              repetitions: 0,
              lapses: 0,
              dueDate: now,
            });
            onSaved();
          }}
          className="px-3 py-1.5 text-sm rounded-md bg-[var(--accent)] text-black font-medium disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </motion.div>
  );
}
