// Rewind's history: what got done and added each day, and how many items
// were open, across the lists someone sees that aren't archived (or some of
// them), sub-items included
// (each is its own item, as Done always showed them). Read from when items
// were added and closed, so a deleted item drops out of the past, and an
// item reopened, or a repeat come round again, counts as never closed.

import { and, eq, gte, inArray, isNull, lt, min, ne, or, sql } from "drizzle-orm";
import { splitDayNote } from "../lib/dayTags";
import { countHistory, type HistoryCounts } from "../lib/history";
import { addDays, dayOf, turnoverIn } from "../lib/time";
import { hasItemAccess } from "./access";
import { getDayNote, getDayTags } from "./dayNotes";
import { getWrapUp, seenWrapUp } from "./dayWrapUps";
import type { Db } from "./db";
import { getTimeZone } from "./users";
import { users } from "./auth-schema";
import { type Item, items, projects } from "./schema";

/** The user's lists that aren't archived, or only `listIds` of them. */
const inLists = (userId: string, listIds?: readonly string[]) =>
  and(hasItemAccess(userId), ne(projects.status, "archived"), listIds ? inArray(items.projectId, [...listIds]) : undefined);

/** The counts for the days `bounds` marks out (countHistory), in `listIds` when given. */
export function historyCounts(db: Db, userId: string, bounds: readonly number[], listIds?: readonly string[]): HistoryCounts {
  const start = bounds[0] ?? 0;
  const end = bounds.at(-1) ?? 0;
  const rows = db
    .select({ createdAt: items.createdAt, completedAt: items.completedAt, cancelled: items.cancelled })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(
      and(
        inLists(userId, listIds),
        lt(items.createdAt, end),
        or(isNull(items.completedAt), gte(items.completedAt, start)),
      ),
    )
    .all();
  return countHistory(rows, bounds);
}

/**
 * The items finished or added from `start` up to `end`, one day's, each
 * with the items above it, so a sub-item can name its parent and open in its
 * checklist.
 */
export function historyDay(db: Db, userId: string, opts: { start: number; end: number }): Item[] {
  const within = (col: typeof items.createdAt | typeof items.completedAt) =>
    and(gte(col, opts.start), lt(col, opts.end));
  const day = db
    .select({ items })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(and(inLists(userId), or(within(items.createdAt), within(items.completedAt))))
    .orderBy(sql`coalesce(${items.completedAt}, ${items.createdAt})`, items.id)
    .all()
    .map((row) => row.items);
  const ids = new Set(day.map((i) => i.id));
  const parents: Item[] = [];
  // Up a level at a time, to the top of each tree.
  for (let level = day; level.length; ) {
    const parentIds = [...new Set(level.flatMap((i) => (i.parentId && !ids.has(i.parentId) ? [i.parentId] : [])))];
    parentIds.forEach((id) => ids.add(id));
    const found: Item[] = [];
    // In batches, to stay inside SQLite's limit on bound parameters.
    for (let i = 0; i < parentIds.length; i += 500) {
      for (const row of db
        .select({ items })
        .from(items)
        .innerJoin(projects, eq(projects.id, items.projectId))
        .where(and(inLists(userId), inArray(items.id, parentIds.slice(i, i + 500))))
        .all()) {
        found.push(row.items);
      }
    }
    parents.push(...found);
    level = found;
  }
  return [...day, ...parents];
}

/** The user's days are in their time zone: UTC until their browser has saved it. */
const zoneOf = (db: Db, userId: string) => getTimeZone(db, userId) ?? "UTC";

/**
 * The user's last `weeks` weeks (1 to 53), oldest day first, today last,
 * or the weeks up to `end` instead: each day's done, added and open counts
 * (historyCounts), in `listIds` when given. The whole period is always
 * there, so a chart of it keeps its scale; `from` is the first of its days
 * anyone can pick, the user's `first` day: when they signed up, or the
 * first item in their lists if that came before, as in a list someone
 * shared with them.
 */
export function historyWeeks(
  db: Db,
  userId: string,
  weeks: number,
  opts: { listIds?: readonly string[]; now?: number; end?: string } = {},
): HistoryCounts & { days: string[]; from: number; first: string; today: string } {
  const timeZone = zoneOf(db, userId);
  const today = dayOf(opts.now ?? Date.now(), timeZone);
  const firstItem = db
    .select({ at: min(items.createdAt) })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(inLists(userId))
    .get()?.at;
  const signedUp = db.select({ at: users.createdAt }).from(users).where(eq(users.id, userId)).get()?.at.getTime();
  const first = Math.min(firstItem ?? Infinity, signedUp ?? Infinity);
  const n = Math.min(Math.max(Math.floor(weeks) || 1, 1), 53) * 7;
  const firstDay = Number.isFinite(first) ? dayOf(first, timeZone) : today;
  // Ending on `end`, to look further back, but never after today or before the user's first day.
  const last = opts.end && opts.end < today ? (opts.end > firstDay ? opts.end : firstDay) : today;
  const days = Array.from({ length: n }, (_, k) => addDays(last, k - n + 1));
  const from = Math.max(0, days.findIndex((d) => d >= firstDay));
  const bounds = [...days, addDays(last, 1)].map((d) => turnoverIn(d, timeZone));
  return { days, from, first: firstDay, today, ...historyCounts(db, userId, bounds, opts.listIds) };
}

/**
 * One of the user's days (YYYY-MM-DD): when it started and ended, what was
 * finished or added on it (historyDay), and their own check-in and wrap-up.
 */
export function historyOn(db: Db, userId: string, day: string) {
  const timeZone = zoneOf(db, userId);
  const start = turnoverIn(day, timeZone);
  const end = turnoverIn(addDays(day, 1), timeZone);
  const note = getDayNote(db, userId, day);
  return {
    day,
    start,
    end,
    items: historyDay(db, userId, { start, end }),
    note: note ? splitDayNote(note, getDayTags(db, userId).own) : null,
    wrapUp: seenWrapUp(getWrapUp(db, userId, day), true, true),
  };
}
