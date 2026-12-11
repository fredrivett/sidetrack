/**
 * An agent's changes per day as a row of thin bars, oldest first, scaled to
 * its own busiest day; a quiet day is a dot on the baseline. Settings →
 * Agents shows it on each row (agentActivity, core/agents.ts). Its label,
 * and the hover title, say the total.
 */
export function ActivitySparkline({ days }: { days: number[] | undefined }) {
  const counts = days ?? [];
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);
  const label = `${total} ${total === 1 ? "change" : "changes"} in the last ${counts.length || 14} days`;
  const BAR = 3;
  const GAP = 2;
  const H = 18;
  const n = counts.length || 14;
  return (
    <svg
      role="img"
      aria-label={label}
      width={n * (BAR + GAP) - GAP}
      height={H}
      className="shrink-0 text-muted-foreground"
    >
      <title>{label}</title>
      {Array.from({ length: n }, (_, i) => {
        const c = counts[i] ?? 0;
        // At least 4px for any change, so one on a busy chart still shows.
        const h = c === 0 ? BAR : Math.max(4, Math.round((c / max) * H));
        return (
          <rect
            key={i}
            x={i * (BAR + GAP)}
            y={H - h}
            width={BAR}
            height={h}
            rx={1}
            className={c === 0 ? "fill-current opacity-25" : "fill-current opacity-70"}
          />
        );
      })}
    </svg>
  );
}
