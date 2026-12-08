import type { OnlyWithin } from "../core/schema";
import { addDays } from "./time";

type Row = {
  id: string;
  projectId: string;
  parentId: string | null;
  assigneeIds: string[];
  dueDate: string | null;
  dueFrom: string | null;
  completedAt: number | null;
};

/** Who's on a list, as listAssignees gives them: its owner, and who can edit. */
type Member = { userId: string; isOwner: boolean; canEdit: boolean };

/**
 * The items of `person`'s on these that are in their day shared on
 * Check-ins: the browser's twin of inDayOf (core/access.ts), which decides
 * what the people they share it with may see, so a day updates as its items
 * change. Pass every item on the lists, so each group is whole. On their own
 * list, an item group whole when they're on any of it, or it's unassigned
 * and nobody else can edit there (isYours); on someone else's, just their
 * items. Either way, only while something in the group is in the day: open
 * and due by its last day, or finished since it began. Keep in step with
 * limitedSees; access.test.ts checks they agree.
 */
export function inDayOf<T extends Row>(
  rows: T[],
  person: string,
  d: { within: OnlyWithin; day: string; today: string; startsAt: number },
  members: (projectId: string) => Member[],
): T[] {
  const last = d.within === "week" ? addDays(d.day, 6) : d.today;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const key = r.parentId ?? r.id;
    const group = groups.get(key);
    if (group) group.push(r);
    else groups.set(key, [r]);
  }
  const lands = (w: T) =>
    w.dueDate !== null && (w.completedAt === null ? (w.dueFrom ?? w.dueDate) <= last : w.completedAt >= d.startsAt);
  // Assigned to them, or an unassigned step of an item that is.
  const theirs = (r: T): boolean =>
    r.assigneeIds.includes(person) ||
    (r.parentId !== null && r.assigneeIds.length === 0 && !!byId.get(r.parentId)?.assigneeIds.includes(person));
  return rows.filter((r) => {
    const group = groups.get(r.parentId ?? r.id) ?? [];
    const on = members(r.projectId);
    if (on.find((m) => m.isOwner)?.userId === person) {
      const root = byId.get(r.parentId ?? r.id);
      const alone = on.every((m) => m.userId === person || !m.canEdit);
      const yours = group.some((g) => g.assigneeIds.includes(person)) || (root?.assigneeIds.length === 0 && alone);
      return yours && group.some(lands);
    }
    return theirs(r) && group.some((w) => theirs(w) && lands(w));
  });
}
