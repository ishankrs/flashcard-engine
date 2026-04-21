export function MasteryBar({
  newCount,
  learningCount,
  masteredCount,
}: {
  newCount: number;
  learningCount: number;
  masteredCount: number;
}) {
  const total = Math.max(1, newCount + learningCount + masteredCount);
  const newPct = (newCount / total) * 100;
  const learningPct = (learningCount / total) * 100;
  const masteredPct = (masteredCount / total) * 100;

  return (
    <div className="w-full h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden flex">
      <div
        className="h-full bg-[var(--success)] transition-all"
        style={{ width: `${masteredPct}%` }}
      />
      <div
        className="h-full bg-[var(--accent)] transition-all"
        style={{ width: `${learningPct}%` }}
      />
      <div
        className="h-full bg-[var(--border)] transition-all"
        style={{ width: `${newPct}%` }}
      />
    </div>
  );
}
