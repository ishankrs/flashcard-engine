import type { CardType } from "@/lib/types";
import { CARD_TYPE_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";

const COLOR: Record<CardType, string> = {
  definition: "bg-blue-500/10 text-blue-300 border-blue-500/20",
  concept: "bg-purple-500/10 text-purple-300 border-purple-500/20",
  relationship: "bg-pink-500/10 text-pink-300 border-pink-500/20",
  example: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20",
  edge_case: "bg-amber-500/10 text-amber-300 border-amber-500/20",
  misconception: "bg-red-500/10 text-red-300 border-red-500/20",
};

export function CardTypeBadge({
  type,
  className,
}: {
  type: CardType;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded-full border tracking-wide uppercase",
        COLOR[type],
        className,
      )}
    >
      {CARD_TYPE_LABELS[type]}
    </span>
  );
}
