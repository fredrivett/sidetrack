// One order for every top-level item, across every list and person: each
// list, each person's Brief and an agent's list read are that order with the
// rest filtered out. Placing an item puts it directly next to its anchor in
// that whole order, so wherever both show, it sits where it was put, and
// items it passes that a view doesn't show move relative to it too.
// Sub-items still order only among their siblings (fracidx.ts).

import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { and, eq, gt, isNull, lt, max, min, ne, sql } from "drizzle-orm";
import { hasItemAccess } from "./access";
import type { Db } from "./db";
import type { PositionRef } from "./fracidx";
import { items, projects } from "./schema";
import { rootOf } from "./tree";

const topLevel = (movingId?: string) =>
  and(isNull(items.parentId), movingId ? ne(items.id, movingId) : undefined);

function after(db: Db, position: string, movingId?: string): string {
  const next = db
    .select({ p: min(items.position) })
    .from(items)
    .where(and(topLevel(movingId), gt(items.position, position)))
    .get()?.p;
  return generateKeyBetween(position, next ?? null);
}

function before(db: Db, position: string, movingId?: string): string {
  const prev = db
    .select({ p: max(items.position) })
    .from(items)
    .where(and(topLevel(movingId), lt(items.position, position)))
    .get()?.p;
  return generateKeyBetween(prev ?? null, position);
}

/** Whether `id` is somewhere under `aboveId`. */
function isUnder(db: Db, id: string, aboveId: string): boolean {
  for (let at = parentOf(db, id); at; at = parentOf(db, at)) if (at === aboveId) return true;
  return false;
}

const parentOf = (db: Db, id: string) =>
  db.select({ parentId: items.parentId }).from(items).where(eq(items.id, id)).get()?.parentId ?? null;

/**
 * A position for a top-level item of `projectId` at `ref`: first or last puts
 * it next to the list's first or last item (an empty list's goes after every
 * item); after or before puts it next to that item, which may be on another
 * list `userId` can see, as on the Brief, or a sub-item at any depth, which
 * stands for the top-level item of its tree. `movingId` is the item being
 * moved, left out of the order it's placed in, with everything under it.
 */
export function placeTopLevel(
  db: Db,
  userId: string,
  projectId: string,
  ref: PositionRef,
  movingId?: string,
): string {
  if (ref === "first" || ref === "last") {
    const edge = db
      .select({ p: ref === "first" ? min(items.position) : max(items.position) })
      .from(items)
      .where(and(topLevel(movingId), eq(items.projectId, projectId)))
      .get()?.p;
    if (edge != null) return ref === "first" ? before(db, edge, movingId) : after(db, edge, movingId);
    const last = db.select({ p: max(items.position) }).from(items).where(topLevel(movingId)).get()?.p;
    return generateKeyBetween(last ?? null, null);
  }
  const anchorId = "after" in ref ? ref.after : ref.before;
  const found =
    anchorId === movingId
      ? undefined
      : db
          .select({ position: items.position, root: sql<string>`${rootOf(sql`"items"`)}` })
          .from(items)
          .innerJoin(projects, eq(projects.id, items.projectId))
          .where(and(eq(items.id, anchorId), hasItemAccess(userId)))
          .get();
  // A sub-item has its place in the order through the top of its tree, as
  // the Brief shows one whose parent isn't due with it.
  // One under the item moving, at any depth, moves with it: it can't place it.
  if (found && movingId && found.root !== anchorId && isUnder(db, anchorId, movingId)) {
    throw new Error(`position anchor not found: ${anchorId}`);
  }
  const anchor =
    found && found.root !== anchorId
      ? db.select({ position: items.position }).from(items).where(eq(items.id, found.root)).get()
      : found;
  if (!anchor) throw new Error(`position anchor not found: ${anchorId}`);
  return "after" in ref ? after(db, anchor.position, movingId) : before(db, anchor.position, movingId);
}

/**
 * Positions for a list's top-level items reordered among themselves, such as
 * by a sort: the slots they hold now, lowest first, so the list keeps its
 * place among other lists' items. Where items share a slot (a rare tie), the
 * extra ones get keys just after it, before the next item in the whole order,
 * so nothing crosses another list's items.
 */
export function reslot(db: Db, positions: string[]): string[] {
  const slots = positions.toSorted();
  const out: string[] = [];
  for (let i = 0; i < slots.length; ) {
    let j = i;
    while (j < slots.length && slots[j] === slots[i]) j++;
    out.push(slots[i]);
    if (j - i > 1) {
      const next = db
        .select({ p: min(items.position) })
        .from(items)
        .where(and(isNull(items.parentId), gt(items.position, slots[i])))
        .get()?.p;
      out.push(...generateNKeysBetween(slots[i], next ?? null, j - i - 1));
    }
    i = j;
  }
  return out;
}
