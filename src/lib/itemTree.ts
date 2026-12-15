/**
 * How many levels a checklist goes: a list item, its sub-items, and theirs
 * (Christmas cards → Write Fred's cards → Card for Mum). Deeper trees get
 * cramped on a phone, where every level costs indent width.
 */
export const MAX_LEVELS = 3;

/** An item with its sub-items, each with theirs. */
export type Nested<T> = T & { children: Nested<T>[] };

/**
 * Group a flat, position-ordered list of items into top-level items, each with
 * its sub-items (in order), and theirs. A sub-item whose parent isn't in the
 * list (say, the parent was filtered out) is kept at the top level rather
 * than dropped.
 */
export function nestItems<T extends { id: string; parentId: string | null }>(list: T[]): Nested<T>[] {
  const ids = new Set(list.map((i) => i.id));
  const children = new Map<string, T[]>();
  for (const it of list) {
    if (it.parentId && ids.has(it.parentId)) {
      const siblings = children.get(it.parentId);
      if (siblings) siblings.push(it);
      else children.set(it.parentId, [it]);
    }
  }
  const nest = (it: T): Nested<T> => ({ ...it, children: (children.get(it.id) ?? []).map(nest) });
  return list.filter((it) => !it.parentId || !ids.has(it.parentId)).map(nest);
}

/**
 * A position-ordered list in the order it shows: each item followed by
 * everything under it. Positions are scoped to a parent, so a plain sort
 * can't give this.
 */
export function inTreeOrder<T extends { id: string; parentId: string | null }>(list: T[]): T[] {
  const flat = ({ children, ...it }: Nested<T>): T[] => [it as unknown as T, ...children.flatMap(flat)];
  return nestItems(list).flatMap(flat);
}

type Inherits = {
  id: string;
  parentId: string | null;
  dueDate?: string | null;
  dueFrom?: string | null;
  labels?: string[];
  assigneeIds?: string[];
  somedayAt?: number | null;
};

/**
 * The parent a sub-item takes what it doesn't set itself from, for the
 * checks that take one (isYours, isOnNoDate, matchesFilters): its parent,
 * with the due date, labels and assignees of the nearest item above that
 * has them, and Someday from the top. Undefined at the top level, or when
 * its parent isn't in `byId`.
 */
export function inheritedParent<T extends Inherits>(item: T, byId: Map<string, T>): T | undefined {
  const parent = item.parentId ? byId.get(item.parentId) : undefined;
  if (!parent) return undefined;
  const above = inheritedParent(parent, byId);
  if (!above) return parent;
  return {
    ...parent,
    ...(parent.dueDate ? {} : { dueDate: above.dueDate, dueFrom: above.dueFrom }),
    ...(parent.labels?.length ? {} : { labels: above.labels }),
    ...(parent.assigneeIds?.length ? {} : { assigneeIds: above.assigneeIds }),
    ...(parent.somedayAt != null ? {} : { somedayAt: above.somedayAt }),
  };
}

type Linked = { id: string; parentId: string | null };

/** How many items are above it: 0 at the top level. Stops at a parent not in `byId`. */
export function depthIn<T extends Linked>(byId: ReadonlyMap<string, T>, item: T): number {
  let depth = 0;
  for (let p = item.parentId && byId.get(item.parentId); p; p = p.parentId && byId.get(p.parentId)) depth++;
  return depth;
}

/** How many levels the item and everything under it take, of `items`: 1 with no sub-items. */
export function levelsIn<T extends Linked>(items: readonly T[], id: string): number {
  const under = items.filter((i) => i.parentId === id);
  return 1 + Math.max(0, ...under.map((c) => levelsIn(items, c.id)));
}

/**
 * The open items of `items` that `item` can become a sub-item of, in order:
 * in its list, not under itself, and with room for it and everything under
 * it within MAX_LEVELS.
 */
export function nestTargetsFor<T extends Linked & { projectId: string; completedAt: number | null }>(
  items: readonly T[],
  item: T,
): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const levels = levelsIn(items, item.id);
  const inside = (t: T) => {
    for (let p: T | undefined = t; p; p = p.parentId ? byId.get(p.parentId) : undefined) {
      if (p.id === item.id) return true;
    }
    return false;
  };
  return items.filter(
    (t) =>
      t.projectId === item.projectId &&
      t.completedAt === null &&
      t.id !== item.parentId &&
      !inside(t) &&
      depthIn(byId, t) + 1 + levels <= MAX_LEVELS,
  );
}

/** A row of a list as shown: a top-level item, or a sub-item under its parent. */
export type TreeRow = {
  id: string;
  /** 0 for a top-level row, 1 for a sub-item, 2 for one of its sub-items. */
  depth: number;
  /** The parent the row shows under; null at the top level. */
  parentId: string | null;
  /** How many levels it and everything under it take: 1 with no sub-items. */
  levels: number;
  /** A parent whose sub-items are hidden, so they aren't rows. */
  collapsed?: boolean;
};

/** Where a dragged row would land, and the depths it could take there. */
export type DropTarget = {
  depth: number;
  minDepth: number;
  maxDepth: number;
  /** The new parent; null for the top level. */
  parentId: string | null;
  /** Its position among its new siblings: top | end | after:<id>. */
  position: string;
};

/**
 * Where `activeId` lands when dropped over `overId` after moving `depthDelta`
 * indents sideways. The depth starts at the row's own and is clamped to what
 * the spot allows: at most one level under the row above, and only as deep
 * as leaves room, within MAX_LEVELS, for everything under the row. A spot
 * inside a checklist (the row below is deeper) must stay in it; a row that
 * can't go that deep can't land there, and that's null. `rows` are in the
 * order shown, without the dragged row's own sub-items, which move with it.
 */
export function projectDrop(
  rows: TreeRow[],
  activeId: string,
  overId: string,
  depthDelta: number,
): DropTarget | null {
  const activeIndex = rows.findIndex((r) => r.id === activeId);
  const overIndex = rows.findIndex((r) => r.id === overId);
  if (activeIndex === -1 || overIndex === -1) return null;
  const active = rows[activeIndex];
  // The order as it would be after the drop.
  const moved = rows.filter((r) => r.id !== activeId);
  moved.splice(overIndex, 0, active);
  const prev = moved[overIndex - 1];
  const next = moved[overIndex + 1];

  const maxDepth = prev === undefined ? 0 : Math.min(prev.depth + 1, MAX_LEVELS - active.levels);
  const minDepth = next?.depth ?? 0;
  if (minDepth > maxDepth) return null;
  const depth = Math.min(maxDepth, Math.max(minDepth, active.depth + depthDelta));

  // The nearest row above one level up.
  let parentId: string | null = null;
  for (let i = overIndex - 1; depth > 0 && i >= 0; i--) {
    if (moved[i].depth === depth - 1) {
      parentId = moved[i].id;
      break;
    }
  }
  // After the nearest sibling above, or first among them; nesting under a
  // collapsed parent appends, since its sub-items aren't in view.
  let position = "top";
  for (let i = overIndex - 1; i >= 0; i--) {
    const r = moved[i];
    if (r.id === parentId) {
      if (r.collapsed) position = "end";
      break;
    }
    if (r.depth === depth && r.parentId === parentId) {
      position = `after:${r.id}`;
      break;
    }
  }
  return { depth, minDepth, maxDepth, parentId, position };
}
