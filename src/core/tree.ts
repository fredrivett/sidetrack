import { asc, eq, type SQL, sql } from "drizzle-orm";
import type { Db } from "./db";
import { type Item, items } from "./schema";
import { MAX_LEVELS } from "../lib/itemTree";

// A checklist is a tree of items, at most MAX_LEVELS deep: a top-level item
// (its root), its sub-items, and theirs. What goes with an item, such as
// what keeps a finished checklist on the board or who it's shared with, goes
// by its whole tree.

/**
 * The root of the tree `row` is in (`row` names an `items` row in scope,
 * such as sql`"items"`): its grandparent, its parent, or itself.
 */
export function rootOf(row: SQL): SQL {
  return sql`coalesce((select tr.parent_id from items tr where tr.id = ${row}.parent_id), ${row}.parent_id, ${row}.id)`;
}

/** Whether `row` (an `items` row in scope) is in the tree rooted at `root`. */
export function inTree(row: SQL, root: SQL): SQL {
  return sql`(${row}.id = ${root} or ${row}.parent_id = ${root} or ${row}.parent_id in (select tc.id from items tc where tc.parent_id = ${root}))`;
}

/** An item's sub-items, in order, whoever can see them. */
export function childrenOf(db: Db, parentId: string): Item[] {
  return db
    .select()
    .from(items)
    .where(eq(items.parentId, parentId))
    .orderBy(asc(items.position), asc(items.id))
    .all();
}

/** Everything under the item, each before its own sub-items, in order. */
export function descendantsOf(db: Db, id: string): Item[] {
  return childrenOf(db, id).flatMap((c) => [c, ...descendantsOf(db, c.id)]);
}

/** The items above it, its parent first. */
export function ancestorsOf(db: Db, item: Item): Item[] {
  const up: Item[] = [];
  for (let at = item.parentId; at; ) {
    const p = db.select().from(items).where(eq(items.id, at)).get();
    if (!p) break;
    up.push(p);
    at = p.parentId;
  }
  return up;
}

/** How many levels the item and everything under it take: 1 with no sub-items. */
export function levelsOf(db: Db, id: string): number {
  return 1 + Math.max(0, ...childrenOf(db, id).map((c) => levelsOf(db, c.id)));
}

/**
 * Throw unless the item `movingId` (or a new item, with no id) can go under
 * `parent` in `projectId`: the same list, not under itself, and no deeper
 * than MAX_LEVELS with everything under it.
 */
export function assertCanParent(db: Db, parent: Item, projectId: string, movingId?: string) {
  if (parent.projectId !== projectId) {
    throw new Error("a sub-item must be in the same list as its parent");
  }
  const above = ancestorsOf(db, parent);
  if (movingId && (parent.id === movingId || above.some((a) => a.id === movingId))) {
    throw new Error("an item can't go under itself or one of its own sub-items");
  }
  const levels = movingId ? levelsOf(db, movingId) : 1;
  if (above.length + 1 + levels > MAX_LEVELS) {
    throw new Error(
      `checklists go ${MAX_LEVELS} levels deep: no room under "${parent.title}"` +
        (levels > 1 ? " for this and its sub-items" : ""),
    );
  }
}
