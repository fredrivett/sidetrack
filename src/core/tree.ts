import { asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { Db } from "./db";
import { type Item, items, projects } from "./schema";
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

/**
 * The items above `rows` that aren't among them, up to the top of each tree,
 * of those `visible` lets through (`items` and `projects` in scope), such as
 * the viewer's access. It walks on past one it leaves out, so a grandparent
 * they see above a parent they don't still comes. A level at a time, in
 * batches inside SQLite's limit on bound parameters.
 */
export function itemsAbove(db: Db, rows: readonly Item[], visible: SQL | undefined): Item[] {
  const ids = new Set(rows.map((i) => i.id));
  const above: Item[] = [];
  for (let level = rows; level.length; ) {
    const parentIds = [...new Set(level.flatMap((i) => (i.parentId && !ids.has(i.parentId) ? [i.parentId] : [])))];
    parentIds.forEach((id) => ids.add(id));
    const found: Item[] = [];
    for (let i = 0; i < parentIds.length; i += 500) {
      for (const row of db
        .select({ items, seen: sql<number>`(${visible ?? sql`1`})` })
        .from(items)
        .innerJoin(projects, eq(projects.id, items.projectId))
        .where(inArray(items.id, parentIds.slice(i, i + 500)))
        .all()) {
        found.push(row.items);
        if (row.seen) above.push(row.items);
      }
    }
    level = found;
  }
  return above;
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
