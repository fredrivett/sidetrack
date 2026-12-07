// Someone's plan for their day: which part of it, morning, afternoon or
// evening, they've put each item in (lib/dayParts.ts). Their own, like a day
// note: someone else on the list puts the same item where suits their day,
// so it isn't audited. The order within a part is the items' shared order
// (order.ts). A plan lasts its day, except a repeating item's part, which it
// keeps each time it comes round until it's put somewhere else.

import { and, desc, eq, isNotNull, lt } from "drizzle-orm";
import { hasItemAccess } from "./access";
import type { DayPart } from "../lib/dayParts";
import { announceChange } from "./changes";
import type { Db } from "./db";
import { getItem } from "./items";
import { dayPlans, items, projects } from "./schema";

/**
 * The part of `day` (YYYY-MM-DD) each item is in, by item id, for `userId`:
 * only items they can still see.
 */
export function getDayPlan(db: Db, userId: string, day: string): Record<string, DayPart> {
  const plan: Record<string, DayPart> = {};
  const seen = (...where: Parameters<typeof and>) =>
    db
      .select({ itemId: dayPlans.itemId, part: dayPlans.part })
      .from(dayPlans)
      .innerJoin(items, eq(items.id, dayPlans.itemId))
      .innerJoin(projects, eq(projects.id, items.projectId))
      .where(and(eq(dayPlans.userId, userId), hasItemAccess(userId), ...where));
  // A repeating item's latest part, from an earlier day; today's wins below.
  for (const r of seen(lt(dayPlans.day, day), isNotNull(items.repeatEvery))
    .orderBy(desc(dayPlans.day))
    .all()) {
    plan[r.itemId] ??= r.part;
  }
  for (const r of seen(eq(dayPlans.day, day)).all()) {
    plan[r.itemId] = r.part;
  }
  return plan;
}

/**
 * Put an item in a part of `userId`'s `day`, or, with null, back in
 * whichever part it is. Throws for an item they can't see. Returns the day's
 * plan as it is now.
 */
export function setDayPart(
  db: Db,
  userId: string,
  day: string,
  itemId: string,
  part: DayPart | null,
): Record<string, DayPart> {
  const item = getItem(db, userId, itemId);
  if (!item) throw new Error(`item not found: ${itemId}`);
  const mine = and(eq(dayPlans.userId, userId), eq(dayPlans.itemId, itemId));
  const before = getDayPlan(db, userId, day);
  if (before[itemId] === (part ?? undefined)) return before;
  if (part === null) {
    // audit-exempt: one person's own plan for their day, like a day note.
    // A repeating item forgets the part it kept from earlier days too.
    db.delete(dayPlans)
      .where(item.repeatEvery === null ? and(mine, eq(dayPlans.day, day)) : mine)
      .run();
  } else {
    // audit-exempt: as above. A repeating item only needs its latest part,
    // so the ones it kept from earlier days go, and its history stays short.
    if (item.repeatEvery !== null) db.delete(dayPlans).where(and(mine, lt(dayPlans.day, day))).run();
    // audit-exempt: as above.
    db.insert(dayPlans)
      .values({ userId, day, itemId, part })
      .onConflictDoUpdate({ target: [dayPlans.userId, dayPlans.day, dayPlans.itemId], set: { part } })
      .run();
  }
  // Their other devices' Briefs follow.
  announceChange({ actor: userId, projectId: null });
  return getDayPlan(db, userId, day);
}
