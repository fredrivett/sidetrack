import { and, eq, inArray, or } from "drizzle-orm";
import { hasItemAccess } from "./access";
import type { Db } from "./db";
import { getItem } from "./items";
import { itemFollows, items, projects } from "./schema";

// Following: who hears an item's activity (the Involved tier in
// notifications.ts). People follow automatically when they create an item,
// are assigned to it, comment on it or are mentioned in a comment on it;
// anyone who can open it can also follow or unfollow it themselves. An
// unfollow sticks: those automatic follows never undo it. Following an
// item covers everything under it. Per person and seen by nobody else, so not
// audited, like a list's position.

/**
 * Follow `itemId` for each of `userIds` who hasn't chosen either way yet.
 * Runs inside the change that makes them involved (notifications.ts).
 */
// audit-exempt: per-person delivery state, inside the change's audited transaction.
export function autoFollow(db: Db, itemId: string, userIds: string[]): void {
  if (userIds.length === 0) return;
  db.insert(itemFollows)
    .values([...new Set(userIds)].map((userId) => ({ itemId, userId, following: true, createdAt: Date.now() })))
    .onConflictDoNothing()
    .run();
}

/** Follow or unfollow an item the user can open. */
// audit-exempt: per-person delivery state, seen by nobody else.
export function setFollowing(db: Db, userId: string, itemId: string, following: boolean): void {
  if (!getItem(db, userId, itemId)) throw new Error(`item not found: ${itemId}`);
  db.insert(itemFollows)
    .values({ itemId, userId, following, createdAt: Date.now() })
    .onConflictDoUpdate({
      target: [itemFollows.itemId, itemFollows.userId],
      set: { following },
    })
    .run();
}

/** The item's id, then those of the items above it, nearest first. */
function chainOf(db: Db, itemId: string): string[] {
  const chain = [itemId];
  for (let at: string | null = itemId; at; ) {
    at = db.select({ parentId: items.parentId }).from(items).where(eq(items.id, at)).get()?.parentId ?? null;
    if (at) chain.push(at);
  }
  return chain;
}

/**
 * Who follows `itemId`: each person whose nearest choice, on it or an item
 * above it, is to follow. Following an item covers everything under it,
 * except what they've unfollowed on the way down.
 */
export function followersOf(db: Db, itemId: string): string[] {
  const chain = chainOf(db, itemId);
  const rows = db
    .select({ itemId: itemFollows.itemId, userId: itemFollows.userId, following: itemFollows.following })
    .from(itemFollows)
    .where(inArray(itemFollows.itemId, chain))
    .all();
  const nearest = new Map<string, { at: number; following: boolean }>();
  for (const r of rows) {
    const at = chain.indexOf(r.itemId);
    const was = nearest.get(r.userId);
    if (!was || at < was.at) nearest.set(r.userId, { at, following: r.following });
  }
  return [...nearest].flatMap(([userId, n]) => (n.following ? [userId] : []));
}

/** Follow rows on `ids` or the items above them: checklists go three levels deep. */
function aboveOrAt(db: Db, ids: string[]) {
  const parents = db.select({ id: items.parentId }).from(items).where(inArray(items.id, ids));
  const grandparents = db.select({ id: items.parentId }).from(items).where(inArray(items.id, parents));
  return or(
    inArray(itemFollows.itemId, ids),
    inArray(itemFollows.itemId, parents),
    inArray(itemFollows.itemId, grandparents),
  );
}

/**
 * The items `userId` follows, among those they can open: their own follows,
 * and what's under those, where their nearest choice is to follow. With
 * `itemIds`, among those only.
 */
export function listFollowedItemIds(db: Db, userId: string, itemIds?: string[]): string[] {
  const own = db
    .select({ itemId: itemFollows.itemId, following: itemFollows.following })
    .from(itemFollows)
    .innerJoin(items, eq(items.id, itemFollows.itemId))
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(
      and(
        eq(itemFollows.userId, userId),
        hasItemAccess(userId),
        // Just theirs and those above them, when that's all that's asked.
        itemIds && aboveOrAt(db, itemIds),
      ),
    )
    .all();
  const choice = new Map(own.map((r) => [r.itemId, r.following]));
  const followed = own.filter((r) => r.following).map((r) => r.itemId);
  // What's under them, two levels down, with the item each is under.
  const under: { id: string; parentId: string | null }[] = [];
  for (let level = followed; level.length; ) {
    const next = db
      .select({ id: items.id, parentId: items.parentId })
      .from(items)
      .where(inArray(items.parentId, level))
      .all();
    under.push(...next);
    level = next.map((c) => c.id);
  }
  const parentOf = new Map(under.map((c) => [c.id, c.parentId]));
  // Nearest choice wins: its own, else the one of the item above it.
  const follows = (id: string): boolean => {
    const own = choice.get(id);
    if (own !== undefined) return own;
    const parent = parentOf.get(id);
    return parent ? follows(parent) : false;
  };
  const all = new Set([...followed, ...under.map((c) => c.id).filter(follows)]);
  return itemIds ? itemIds.filter((id) => all.has(id)) : [...all];
}
