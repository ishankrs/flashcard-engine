"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload,
  FileText,
  Sparkles,
  Loader2,
  Trash2,
  Pencil,
  Check,
  X,
  ArrowRight,
} from "lucide-react";
import { chunkText, extractPdfText, guessTitleFromText } from "@/lib/pdf";
import type { Card, CardType, Deck } from "@/lib/types";
import { putCards, putDeck } from "@/lib/db";
import { randomId } from "@/lib/utils";
import { CardTypeBadge } from "@/components/CardTypeBadge";

type Phase =
  | { kind: "idle" }
  | { kind: "parsing"; page: number; total: number }
  | {
      kind: "generating";
      chunk: number;
      total: number;
      cards: PreviewCard[];
    }
  | { kind: "review"; cards: PreviewCard[] }
  | { kind: "saving" }
  | { kind: "error"; message: string };

interface PreviewCard {
  id: string;
  front: string;
  back: string;
  type: CardType;
}

const SAMPLE_PROMPTS = [
  "Textbook chapter on photosynthesis",
  "Lecture notes on the French Revolution",
  "Paper on transformer architectures",
  "Study guide for the SAT",
];

export default function UploadPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [deckTitle, setDeckTitle] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pickedFileName, setPickedFileName] = useState<string | null>(null);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);

  useEffect(() => {
    if (phase.kind !== "idle") return;
    const id = setInterval(
      () => setPlaceholderIdx((i) => (i + 1) % SAMPLE_PROMPTS.length),
      2800,
    );
    return () => clearInterval(id);
  }, [phase.kind]);

  const processFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith(".pdf")) {
        setPhase({ kind: "error", message: "Please upload a PDF file." });
        return;
      }
      if (file.size > 50 * 1024 * 1024) {
        setPhase({
          kind: "error",
          message: "That PDF is larger than 50 MB. Try a smaller one.",
        });
        return;
      }
      setPickedFileName(file.name);

      try {
        setPhase({ kind: "parsing", page: 0, total: 1 });
        const extracted = await extractPdfText(file, (page, total) => {
          setPhase({ kind: "parsing", page, total });
        });

        const guessedTitle = guessTitleFromText(
          extracted.title || extracted.text,
          file.name.replace(/\.pdf$/i, ""),
        );
        if (!deckTitle) setDeckTitle(guessedTitle);

        const chunks = chunkText(extracted.text);
        if (chunks.length === 0) {
          setPhase({
            kind: "error",
            message:
              "Couldn't extract any text from that PDF. Is it a scanned image? Try a PDF with selectable text.",
          });
          return;
        }

        const accumulated: PreviewCard[] = [];
        setPhase({
          kind: "generating",
          chunk: 0,
          total: chunks.length,
          cards: [],
        });

        // Generate per-chunk so progress is visible. Some chunks get dropped if
        // the model finds nothing worth flashcarding — that's OK. But config /
        // auth errors should fail fast and loudly.
        let lastTransientError: string | null = null;
        let successfulChunks = 0;

        for (let i = 0; i < chunks.length; i++) {
          setPhase({
            kind: "generating",
            chunk: i + 1,
            total: chunks.length,
            cards: [...accumulated],
          });
          try {
            const res = await fetch("/api/generate", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                chunk: chunks[i],
                chunkIndex: i,
                totalChunks: chunks.length,
                deckTitle: guessedTitle,
              }),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              const message = err.error || `Generation failed (${res.status}).`;
              // Fail fast on config/auth problems — retrying every chunk won't
              // help and hides the real issue from the user.
              if (
                res.status === 500 ||
                res.status === 401 ||
                res.status === 403
              ) {
                setPhase({ kind: "error", message });
                return;
              }
              throw new Error(message);
            }
            const data: { cards: { front: string; back: string; type: CardType }[] } =
              await res.json();
            for (const c of data.cards) {
              accumulated.push({
                id: randomId(),
                front: c.front,
                back: c.back,
                type: c.type,
              });
            }
            successfulChunks += 1;
          } catch (err) {
            // Transient single-chunk failure — keep going and remember the
            // last error so we can surface it if nothing succeeds.
            console.warn(`Chunk ${i} failed:`, err);
            lastTransientError =
              err instanceof Error ? err.message : String(err);
          }
          setPhase({
            kind: "generating",
            chunk: i + 1,
            total: chunks.length,
            cards: [...accumulated],
          });
        }

        if (successfulChunks === 0) {
          setPhase({
            kind: "error",
            message:
              lastTransientError ??
              "The AI couldn't produce usable cards from that PDF. Try a different one.",
          });
          return;
        }

        if (accumulated.length === 0) {
          setPhase({
            kind: "error",
            message:
              "The AI ran but produced no usable cards. The PDF may be mostly images or non-English. Try a different one.",
          });
          return;
        }

        setPhase({ kind: "review", cards: accumulated });
      } catch (err) {
        console.error(err);
        setPhase({
          kind: "error",
          message:
            err instanceof Error ? err.message : "Something went wrong.",
        });
      }
    },
    [deckTitle],
  );

  const handleSave = useCallback(async () => {
    if (phase.kind !== "review") return;
    setPhase({ kind: "saving" });
    const deck: Deck = {
      id: randomId(),
      title: deckTitle.trim() || "Untitled deck",
      source: "pdf",
      sourceFilename: pickedFileName ?? undefined,
      createdAt: Date.now(),
    };
    const now = Date.now();
    const cards: Card[] = phase.cards.map((c) => ({
      id: c.id,
      deckId: deck.id,
      front: c.front,
      back: c.back,
      type: c.type,
      createdAt: now,
      easeFactor: 2.5,
      interval: 0,
      repetitions: 0,
      lapses: 0,
      dueDate: now, // available immediately
    }));
    await putDeck(deck);
    await putCards(cards);
    router.push(`/deck/${deck.id}`);
  }, [phase, deckTitle, pickedFileName, router]);

  return (
    <div className="max-w-4xl mx-auto px-6 py-10">
      <AnimatePresence mode="wait">
        {phase.kind === "idle" && (
          <motion.div
            key="idle"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
          >
            <h1 className="text-4xl font-semibold tracking-tight mb-2">
              Turn a PDF into a{" "}
              <span className="gradient-text">flashcard deck</span>.
            </h1>
            <p className="text-[var(--muted)] mb-8">
              Drop in a chapter, paper, or lecture notes. We&apos;ll read it,
              pull out what matters, and hand you back cards ready to practise.
            </p>

            <label
              onDragEnter={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void processFile(file);
              }}
              className={`block cursor-pointer rounded-2xl border-2 border-dashed transition p-12 text-center ${
                dragActive
                  ? "border-[var(--accent)] bg-[var(--accent)]/5"
                  : "border-[var(--border)] hover:border-[var(--muted)] bg-[var(--surface)]"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void processFile(file);
                }}
              />
              <div className="mx-auto w-14 h-14 rounded-full bg-[var(--accent)]/10 grid place-items-center mb-4">
                <Upload className="w-6 h-6 text-[var(--accent)]" />
              </div>
              <div className="text-lg font-medium mb-1">
                Drop a PDF here or click to pick one
              </div>
              <div className="text-sm text-[var(--muted)] h-5 overflow-hidden">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={placeholderIdx}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.3 }}
                  >
                    e.g. {SAMPLE_PROMPTS[placeholderIdx]}
                  </motion.span>
                </AnimatePresence>
              </div>
              <div className="text-xs text-[var(--muted)] mt-3">
                Processed entirely in your browser up until card generation. Max 50 MB.
              </div>
            </label>
          </motion.div>
        )}

        {(phase.kind === "parsing" || phase.kind === "generating") && (
          <motion.div
            key="progress"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="py-16"
          >
            <ProgressView phase={phase} fileName={pickedFileName} />
          </motion.div>
        )}

        {phase.kind === "review" && (
          <motion.div
            key="review"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <ReviewPreview
              cards={phase.cards}
              deckTitle={deckTitle}
              onTitleChange={setDeckTitle}
              onUpdate={(newCards) =>
                setPhase({ kind: "review", cards: newCards })
              }
              onSave={handleSave}
            />
          </motion.div>
        )}

        {phase.kind === "saving" && (
          <motion.div
            key="saving"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="py-24 text-center"
          >
            <Loader2 className="w-8 h-8 mx-auto mb-3 animate-spin text-[var(--accent)]" />
            <div>Saving your deck…</div>
          </motion.div>
        )}

        {phase.kind === "error" && (
          <motion.div
            key="err"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="py-16 text-center"
          >
            <div className="mx-auto max-w-md p-8 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <div className="text-lg font-medium mb-2">Hmm, that didn&apos;t work</div>
              <div className="text-sm text-[var(--muted)] mb-6">
                {phase.message}
              </div>
              <button
                onClick={() => {
                  setPhase({ kind: "idle" });
                  setPickedFileName(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-black font-medium hover:opacity-90"
              >
                Try again
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ProgressView({
  phase,
  fileName,
}: {
  phase:
    | { kind: "parsing"; page: number; total: number }
    | { kind: "generating"; chunk: number; total: number; cards: PreviewCard[] };
  fileName: string | null;
}) {
  const isParsing = phase.kind === "parsing";
  const headline = isParsing ? "Reading your PDF…" : "Crafting your flashcards…";
  const sub = isParsing
    ? `Page ${phase.page} of ${phase.total}`
    : `Section ${phase.chunk} of ${phase.total} · ${phase.cards.length} card${phase.cards.length === 1 ? "" : "s"} so far`;
  const pct = isParsing
    ? (phase.page / Math.max(1, phase.total)) * 100
    : (phase.chunk / Math.max(1, phase.total)) * 100;

  return (
    <div className="max-w-xl mx-auto text-center">
      <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--accent)]/20 to-[var(--accent-2)]/20 mb-6">
        {isParsing ? (
          <FileText className="w-7 h-7 text-[var(--accent)]" />
        ) : (
          <Sparkles className="w-7 h-7 text-[var(--accent)]" />
        )}
      </div>
      <h2 className="text-2xl font-semibold mb-1">{headline}</h2>
      <div className="text-sm text-[var(--muted)] mb-2">{sub}</div>
      {fileName && (
        <div className="text-xs text-[var(--muted)]/70 mb-6 truncate">
          {fileName}
        </div>
      )}
      <div className="h-1.5 w-full bg-[var(--surface-2)] rounded-full overflow-hidden">
        <motion.div
          className="h-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)]"
          animate={{ width: `${pct}%` }}
          transition={{ ease: "easeOut", duration: 0.4 }}
        />
      </div>
      {phase.kind === "generating" && phase.cards.length > 0 && (
        <div className="mt-8 space-y-2 text-left">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            Latest cards
          </div>
          <AnimatePresence initial={false}>
            {phase.cards.slice(-3).reverse().map((c) => (
              <motion.div
                key={c.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-sm"
              >
                <div className="flex items-center gap-2 mb-1">
                  <CardTypeBadge type={c.type} />
                </div>
                <div className="font-medium line-clamp-2">{c.front}</div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function ReviewPreview({
  cards,
  deckTitle,
  onTitleChange,
  onUpdate,
  onSave,
}: {
  cards: PreviewCard[];
  deckTitle: string;
  onTitleChange: (t: string) => void;
  onUpdate: (c: PreviewCard[]) => void;
  onSave: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftFront, setDraftFront] = useState("");
  const [draftBack, setDraftBack] = useState("");

  const beginEdit = (c: PreviewCard) => {
    setEditingId(c.id);
    setDraftFront(c.front);
    setDraftBack(c.back);
  };
  const commitEdit = () => {
    if (!editingId) return;
    onUpdate(
      cards.map((c) =>
        c.id === editingId
          ? { ...c, front: draftFront.trim(), back: draftBack.trim() }
          : c,
      ),
    );
    setEditingId(null);
  };
  const remove = (id: string) => onUpdate(cards.filter((c) => c.id !== id));

  return (
    <div>
      <div className="flex items-end justify-between gap-6 mb-6 flex-wrap">
        <div className="flex-1 min-w-[240px]">
          <label className="text-xs uppercase tracking-wide text-[var(--muted)]">
            Deck name
          </label>
          <input
            value={deckTitle}
            onChange={(e) => onTitleChange(e.target.value)}
            className="mt-1 block w-full bg-transparent border-0 border-b border-[var(--border)] focus:border-[var(--accent)] text-2xl font-semibold py-1 focus:outline-none"
          />
          <div className="text-sm text-[var(--muted)] mt-2">
            {cards.length} card{cards.length === 1 ? "" : "s"} · review and tweak
            before saving
          </div>
        </div>
        <button
          onClick={onSave}
          disabled={cards.length === 0 || !deckTitle.trim()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--accent)] text-black font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Save deck <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        {cards.map((card) => {
          const isEditing = editingId === card.id;
          return (
            <div
              key={card.id}
              className="group p-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--muted)]/40 transition"
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <CardTypeBadge type={card.type} />
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                  {!isEditing ? (
                    <>
                      <button
                        title="Edit"
                        onClick={() => beginEdit(card)}
                        className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--foreground)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        title="Delete"
                        onClick={() => remove(card.id)}
                        className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        title="Save"
                        onClick={commitEdit}
                        className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--success)]"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        title="Cancel"
                        onClick={() => setEditingId(null)}
                        className="p-1.5 rounded-md hover:bg-[var(--surface-2)] text-[var(--muted)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
              {!isEditing ? (
                <>
                  <div className="font-medium text-sm mb-2">{card.front}</div>
                  <div className="text-sm text-[var(--muted)]">{card.back}</div>
                </>
              ) : (
                <div className="space-y-2">
                  <textarea
                    value={draftFront}
                    onChange={(e) => setDraftFront(e.target.value)}
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded-md p-2 text-sm focus:border-[var(--accent)] focus:outline-none resize-none"
                    rows={2}
                  />
                  <textarea
                    value={draftBack}
                    onChange={(e) => setDraftBack(e.target.value)}
                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded-md p-2 text-sm text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none resize-none"
                    rows={3}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
