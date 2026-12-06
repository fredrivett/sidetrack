/** When an item was added and closed, all History needs to count it. */
export interface HistoryRow {
  createdAt: number;
  /** Ticked off or cancelled; null while it's open. */
  completedAt: number | null;
  cancelled: boolean;
}

/** Per day: items finished (cancelled ones aren't), items added, and items open as it ended. */
export interface HistoryCounts {
  done: number[];
  added: number[];
  open: number[];
}

/** The index of the first of `sorted` greater than `t`. */
function after(sorted: readonly number[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Counts `rows` into the days `bounds` marks out: day k runs from bounds[k]
 * up to bounds[k + 1], so n + 1 bounds make n days. An item is open at a
 * day's end when it was added before then and not yet closed.
 */
export function countHistory(rows: readonly HistoryRow[], bounds: readonly number[]): HistoryCounts {
  const n = Math.max(bounds.length - 1, 0);
  const done = new Array<number>(n).fill(0);
  const added = new Array<number>(n).fill(0);
  // Open from the first day ending after it was added, through the last
  // ending before it closed: +1 there, −1 after, summed below.
  const step = new Array<number>(n + 1).fill(0);
  const day = (t: number) => after(bounds, t) - 1;
  const ends = bounds.slice(1);
  for (const row of rows) {
    const a = day(row.createdAt);
    if (a >= 0 && a < n) added[a]++;
    const from = after(ends, row.createdAt);
    const to = row.completedAt === null ? n : after(ends, row.completedAt);
    if (from < to) {
      step[from]++;
      step[to]--;
    }
    if (row.completedAt !== null && !row.cancelled) {
      const d = day(row.completedAt);
      if (d >= 0 && d < n) done[d]++;
    }
  }
  const open = new Array<number>(n);
  for (let k = 0, sum = 0; k < n; k++) open[k] = sum += step[k];
  return { done, added, open };
}

/**
 * One day's Done and Added, the day running from `start` up to `end`: the
 * items finished on it (cancelled ones aren't) in the order they were, then
 * the items added on it and not finished the same day, in the order they
 * were added. An item added and done the same day is under Done only.
 */
export function daySections<T extends HistoryRow & { id: string }>(
  items: readonly T[],
  start: number,
  end: number,
): { done: T[]; added: T[] } {
  const within = (ts: number | null) => ts !== null && ts >= start && ts < end;
  const done = items
    .filter((i) => within(i.completedAt) && !i.cancelled)
    .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0) || a.id.localeCompare(b.id));
  const ids = new Set(done.map((i) => i.id));
  const added = items
    .filter((i) => within(i.createdAt) && !ids.has(i.id))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return { done, added };
}
