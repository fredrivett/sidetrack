import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { nanoid } from "nanoid";
import { hasItemAccess, hasProjectAccess, hasWholeListAccess, listAccess, requireListAccess } from "./access";
import { users } from "./auth-schema";
import { type AuditOrigin, recordAudit, SYSTEM_ACTOR } from "./audit";
import { ensureLabels, type LabelEmoji, normalizeLabelNames } from "./labels";
import { announceChange, changeSeq } from "./changes";
import type { Db } from "./db";
import type { ChangeEvent, ItemChanges, PersonAt, SourceAt } from "./events";
import { getTimeZone } from "./users";
import {
  MAX_REPEAT_EVERY,
  nextDue,
  type Repeat,
  REPEAT_ONS,
  REPEAT_UNITS,
  repeatOf,
} from "../lib/repeat";
import { dayOf, isDay, sameDue, turnoverIn } from "../lib/time";
import { ATTACHMENT_DRAFT_TTL_MS, MAX_ATTACHMENTS } from "../lib/attachment";
import { ITEM_SORTS, type ItemSort } from "../lib/itemSorts";
import { MAX_LEVELS } from "../lib/itemTree";
import { parseRef, resolvePosition } from "./fracidx";
import { placeTopLevel, reslot } from "./order";
import { agentSessions, attachments, type Item, itemSmartMatches, items, projects, sourceLines, sources } from "./schema";
import { recalibrate, smartDependents } from "./smartDue";
import { ancestorsOf, assertCanParent, descendantsOf, inTree, levelsOf, rootOf } from "./tree";

// Items are accessed transitively through their project. Every read joins the
// projects table so a user only ever sees items in projects they have access
// to (owner or member, via hasProjectAccess), and every write that takes an
// existing item id goes through getItem() which applies the same join.

// itemId is required, not optional: a falsy guard here once let an empty
// string drop the id filter and match an arbitrary accessible item. The only
// caller always has an id, so require it and always filter on it.
function accessibleItemWhere(userId: string, itemId: string) {
  return and(hasItemAccess(userId), eq(items.id, itemId));
}

function accessibleProjectWhere(userId: string, projectId: string) {
  return and(eq(projects.id, projectId), hasProjectAccess(userId));
}

/** Throws unless `assigneeId` may be given work on the list: they can change it, not only view or comment. */
function assertCanHoldWork(db: Db, assigneeId: string, projectId: string): void {
  const access = listAccess(db, assigneeId, projectId);
  if (access === "edit") return;
  throw new Error(
    access === null
      ? `assignee does not have access to the list: ${assigneeId}`
      : `assignee can't change the list, only ${access === "comment" ? "comment on" : "view"} it: ${assigneeId}`,
  );
}

function projectAccessibleForUser(
  db: Db,
  userId: string,
  projectId: string,
): boolean {
  const row = db
    .select({ id: projects.id })
    .from(projects)
    .where(accessibleProjectWhere(userId, projectId))
    .get();
  return !!row;
}

/**
 * A list's items in list order: open ones, plus finished ones with
 * `includeCompleted`. `completedSince` keeps a tree (a top-level item and
 * everything under it) whole while any of it is open or was finished at or
 * after then, so checklists stay whole, an open parent keeps sub-items
 * finished long ago, and a parent finished on its own stays with its open
 * sub-items; it drops trees finished entirely before then.
 */
export function listItems(
  db: Db,
  userId: string,
  projectId: string,
  opts: { includeCompleted?: boolean; completedSince?: number } = {},
): Item[] {
  return listItemsByList(db, userId, [projectId], opts).get(projectId) ?? [];
}

/** listItems for each of `projectIds`, in one read: the board's. */
export function listItemsByList(
  db: Db,
  userId: string,
  projectIds: string[],
  opts: { includeCompleted?: boolean; completedSince?: number } = {},
): Map<string, Item[]> {
  const baseConds = [
    inArray(items.projectId, projectIds),
    hasItemAccess(userId),
  ];
  if (!opts.includeCompleted) baseConds.push(isNull(items.completedAt));
  else if (opts.completedSince !== undefined) {
    baseConds.push(
      sql`exists (select 1 from items g where ${inTree(sql`g`, rootOf(sql`"items"`))} and (g.completed_at is null or g.completed_at >= ${opts.completedSince}))`,
    );
  }
  const byList = new Map(projectIds.map((id) => [id, [] as Item[]]));
  for (const row of db
    .select({ items })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(and(...baseConds))
    .orderBy(asc(items.position), asc(items.id))
    .all()) {
    byList.get(row.items.projectId)?.push(row.items);
  }
  return byList;
}

/**
 * Items finished before `before` in the user's lists that aren't archived,
 * newest first: the history the board leaves out, for ⌘K's search of it
 * and MCP's search_done. With `query`, only those whose title has each of
 * its words, in any order, or whose ref it is ("SID-12", "sid 12"). It
 * returns every one finished from `since` on: back to the `limit`th newest,
 * and any finished at the same moment as that one, so a parent and the
 * sub-items it closed never split. `since` is 0 when that's all of them,
 * and `more` says older ones remain. Each comes with the rest of its group
 * (its parent and their sub-items), however old, so its checklist and
 * parent are whole.
 */
export function listDoneBefore(
  db: Db,
  userId: string,
  opts: { before: number; limit: number; query?: string },
): { items: Item[]; since: number; more: boolean } {
  const limit = Math.max(Math.floor(opts.limit) || 1, 1);
  const query = opts.query?.trim().toLowerCase();
  // A ref, optionally qualified ("alice/SID-12"), by its list's prefix.
  const ref = query ? /^(?:.*\/)?([a-z]+)[-\s]+(\d+)$/.exec(query) : null;
  const inLists = and(hasItemAccess(userId), ne(projects.status, "archived"));
  const finished = (...where: SQL[]) =>
    and(
      inLists,
      isNotNull(items.completedAt),
      sql`${items.completedAt} < ${opts.before}`,
      query
        ? or(
            and(...query.split(/\s+/).map((word) => sql`instr(lower(${items.title}), ${word}) > 0`)),
            ref
              ? and(
                  sql`lower(${projects.prefix}) = ${ref[1]}`,
                  eq(items.number, Number(ref[2])),
                )
              : undefined,
          )
        : undefined,
      ...where,
    );
  const last = db
    .select({ at: items.completedAt })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(finished())
    .orderBy(desc(items.completedAt))
    .limit(1)
    .offset(limit - 1)
    .get();
  const since = last?.at ?? 0;
  const more =
    !!last &&
    !!db
      .select({ id: items.id })
      .from(items)
      .innerJoin(projects, eq(projects.id, items.projectId))
      .where(finished(sql`${items.completedAt} < ${since}`))
      .get();
  const found = db
    .select({ items, root: sql<string>`${rootOf(sql`"items"`)}` })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(finished(sql`${items.completedAt} >= ${since}`))
    .orderBy(desc(items.completedAt), desc(items.id))
    .all();
  const shown = found.map((row) => row.items);
  const ids = new Set(shown.map((i) => i.id));
  const groups = [...new Set(found.map((row) => row.root))];
  const rest: Item[] = [];
  // In batches, to stay inside SQLite's limit on bound parameters.
  for (let i = 0; i < groups.length; i += 500) {
    const batch = groups.slice(i, i + 500);
    for (const row of db
      .select({ items })
      .from(items)
      .innerJoin(projects, eq(projects.id, items.projectId))
      // Three ways in, so each uses an index (items_parent).
      .where(
        and(
          inLists,
          or(
            inArray(items.id, batch),
            inArray(items.parentId, batch),
            inArray(items.parentId, db.select({ id: items.id }).from(items).where(inArray(items.parentId, batch))),
          ),
        ),
      )
      .orderBy(asc(items.position), asc(items.id))
      .all()) {
      if (!ids.has(row.items.id)) rest.push(row.items);
    }
  }
  return { items: [...shown, ...rest], since, more };
}

// Positions are scoped to a parent: top-level items order among themselves,
// and each parent's sub-items order among themselves.
function getAllSiblings(
  db: Db,
  userId: string,
  projectId: string,
  parentId: string | null,
): Item[] {
  return db
    .select({ items })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(
      and(
        eq(items.projectId, projectId),
        parentId ? eq(items.parentId, parentId) : isNull(items.parentId),
        hasProjectAccess(userId),
      ),
    )
    .orderBy(asc(items.position), asc(items.id))
    .all()
    .map((row) => row.items);
}

// Title is NOT NULL in the schema, but blank is just as broken as null —
// an item with no title is unusable. Reject it at the boundary so neither the
// web UI nor an MCP tool can persist one, and return the trimmed value.
function assertTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) throw new Error("item title cannot be empty");
  return trimmed;
}

// A due date is a calendar day, "YYYY-MM-DD"; blank clears it.
function assertDueDate(due: string | null | undefined): string | null {
  const d = due?.trim() || null;
  if (d && !isDay(d)) throw new Error(`invalid due date: ${d} (expected YYYY-MM-DD)`);
  return d;
}

// A due date, or a span from dueFrom to dueDate. A span of one day is stored
// as that day alone, so each due has one form.
function assertDue(
  dueDate: string | null | undefined,
  dueFrom: string | null | undefined,
): { dueDate: string | null; dueFrom: string | null } {
  const to = assertDueDate(dueDate);
  const from = assertDueDate(dueFrom);
  if (from && !to) throw new Error("a due span needs a due date as its last day");
  if (from && to && from > to) {
    throw new Error(`invalid due span: ${from} is after its due date ${to}`);
  }
  return { dueDate: to, dueFrom: from === to ? null : from };
}

// A repeat rule is a whole number of days, weeks or months, and a weekly or
// monthly one may keep to a weekday or weekends, or a monthly one to a day
// of the month; null clears it.
export function assertRepeat(repeat: Repeat | null): Repeat | null {
  if (!repeat) return null;
  const { every, unit, on, day } = repeat;
  if (!(REPEAT_UNITS as readonly string[]).includes(unit)) {
    throw new Error(`invalid repeat unit: ${unit} (expected day, week or month)`);
  }
  if (!Number.isInteger(every) || every < 1 || every > MAX_REPEAT_EVERY) {
    throw new Error(`invalid repeat: every ${every} (expected 1 to ${MAX_REPEAT_EVERY})`);
  }
  if (day != null) {
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      throw new Error(`invalid repeat day: ${day} (expected 1 to 31)`);
    }
    if (unit !== "month") throw new Error("only a monthly repeat can keep to a day of the month");
    if (on) throw new Error("a repeat keeps to a day of the month or to certain days, not both");
    return { every, unit, day };
  }
  if (!on) return { every, unit };
  if (!(REPEAT_ONS as readonly string[]).includes(on)) {
    throw new Error(`invalid repeat on: ${on} (expected ${REPEAT_ONS.join(", ")})`);
  }
  if (unit === "day") throw new Error("a daily repeat can't keep to certain days");
  return { every, unit, on };
}

/** An item's sub-items, in order, for a user who can see the item. */
export function listSubItems(db: Db, userId: string, parentId: string): Item[] {
  return db
    .select({ items })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(and(eq(items.parentId, parentId), hasItemAccess(userId)))
    .orderBy(asc(items.position), asc(items.id))
    .all()
    .map((row) => row.items);
}

/**
 * The titles, by id, of the items that hold sub-items `userId` sees on lists
 * they see only part of: just the title, to place such a sub-item when its
 * item isn't theirs to see (limitedSees). Nothing else of the item.
 */
export function hiddenParentTitles(db: Db, userId: string): Record<string, string> {
  const parent = alias(items, "parent");
  return Object.fromEntries(
    db
      .select({ id: parent.id, title: parent.title })
      .from(items)
      .innerJoin(projects, eq(projects.id, items.projectId))
      .innerJoin(parent, eq(parent.id, items.parentId))
      .where(and(hasItemAccess(userId), sql`not (${hasWholeListAccess(userId)})`))
      .all()
      .map((r) => [r.id, r.title]),
  );
}

/**
 * New or reopened open work under finished items reopens them: `parent`,
 * and up the tree from there, so open work never hides under a
 * finished item by being added to it. (Completing just a parent leaves its
 * sub-items open under it on purpose; that keeps the tree on the board.)
 * Call inside the caller's transaction. Each update is conditional, so the
 * state is read inside the transaction rather than from a snapshot, and a
 * reopen is logged only when it actually happened.
 */
function reopenParentIfDone(
  tx: Db,
  userId: string,
  first: Item,
  source: AuditOrigin,
  /** Items it was under already, left finished: it brings them nothing new. */
  wasUnder: ReadonlySet<string> = new Set(),
) {
  const reopened: string[] = [];
  for (const parent of [first, ...ancestorsOf(tx, first)]) {
    if (wasUnder.has(parent.id)) continue;
    // audit-exempt: runs inside the caller's transaction and audits the
    // reopen itself, below.
    const { changes } = tx
      .update(items)
      .set({ completedAt: null, cancelled: false, cancelReason: null, replacedById: null })
      .where(and(eq(items.id, parent.id), isNotNull(items.completedAt)))
      .run();
    if (changes === 0) continue;
    reopened.push(parent.id);
    recordAudit(tx, {
      actor: userId,
      source,
      event: {
        type: "item.reopened",
        itemId: parent.id,
        title: parent.title,
        projectId: parent.projectId,
        forSubItem: true,
      },
    });
  }
  // Open again: their own smart dates may have moved while done, and smart
  // dates can hang off them again.
  if (reopened.length) recalibrate(tx, reopened);
}

// Human-readable label for an assignee in an audit detail: their `@username`,
// falling back to name, email, then the raw id (a removed/unknown user).
export function assigneeLabel(db: Db, id: string): string {
  const u = db
    .select({
      username: users.username,
      name: users.name,
      email: users.email,
    })
    .from(users)
    .where(eq(users.id, id))
    .get();
  return u?.username ? `@${u.username}` : (u?.name ?? u?.email ?? id);
}

function personAt(db: Db, userId: string): PersonAt {
  return { userId, name: assigneeLabel(db, userId) };
}

/** A sub-item added with its item (addItem's `subItems`), with fields of its own. */
export type SubItemLine = {
  title: string;
  description?: string | null;
  labels?: string[];
  dueDate?: string | null;
  dueFrom?: string | null;
  assigneeIds?: string[];
  repeat?: Repeat | null;
  completed?: boolean;
};

/**
 * How long a screenshot uploaded to New item (addScreenshot) can be added
 * with an item; after that it's cleared out, as untouched drafts are.
 */
export const SCREENSHOT_DRAFT_TTL_MS = 7 * 24 * 60 * 60_000;

export { ATTACHMENT_DRAFT_TTL_MS, MAX_ATTACHMENTS };

/** Throws unless each of `ids` is a fresh image draft of `userId`'s (addAttachmentDraft). */
function assertAttachmentDrafts(db: Db, userId: string, ids: string[], now: number): void {
  if (ids.length > MAX_ATTACHMENTS) throw new Error(`an item holds at most ${MAX_ATTACHMENTS} images`);
  if (ids.length === 0) return;
  const fresh = new Set(
    db
      .select({ id: attachments.id })
      .from(attachments)
      .where(
        and(
          inArray(attachments.id, ids),
          eq(attachments.userId, userId),
          isNull(attachments.itemId),
          isNull(attachments.uploadTokenHash),
          isNotNull(attachments.data),
          gte(attachments.createdAt, now - ATTACHMENT_DRAFT_TTL_MS),
        ),
      )
      .all()
      .map((a) => a.id),
  );
  const missing = ids.find((id) => !fresh.has(id));
  if (missing) throw new Error(`image not found: ${missing}`);
}

export function addItem(
  db: Db,
  userId: string,
  input: {
    projectId: string;
    title: string;
    description?: string | null;
    /** Label names; any the list doesn't have yet are added to it. */
    labels?: string[];
    /** The emoji for labels this adds to the list, by name. */
    labelEmoji?: Record<string, LabelEmoji>;
    /** top | end | after:<id> | before:<id>; by default the top, or a sub-item the end. */
    positionRef?: string;
    parentId?: string | null;
    dueDate?: string | null;
    /** The first day of a span ending on dueDate, such as this week's Monday. */
    dueFrom?: string | null;
    /** Who it's assigned to; several people make a joint item. */
    assigneeIds?: string[];
    /** Create it already done, e.g. to log something the user just finished. */
    completed?: boolean;
    repeat?: Repeat | null;
    /**
     * Sub-items to create under it, in order, in the same transaction: a
     * title, or a line with its own fields, such as one already ticked off
     * (`completed`) before it was added. Its new labels' emoji are in
     * `labelEmoji`.
     */
    subItems?: (string | SubItemLine)[];
    /** The source it was added from, such as a photo of a page, for its history. */
    from?: SourceAt;
    /** A screenshot of the adder's, uploaded with it (addScreenshot), kept with the item. */
    screenshotId?: string | null;
    /** Images of the adder's, uploaded as drafts (addAttachmentDraft), attached to the item. */
    attachmentIds?: string[];
  },
  source: AuditOrigin,
  /** Internal: a line added with its parent, by the parent's addItem. */
  withParent = false,
): Item {
  const due = assertDue(input.dueDate, input.dueFrom);
  const repeat = assertRepeat(input.repeat ?? null);
  if (!projectAccessibleForUser(db, userId, input.projectId)) {
    throw new Error(`list not found: ${input.projectId}`);
  }
  requireListAccess(db, userId, input.projectId, "edit");
  const assigneeIds = [...new Set((input.assigneeIds ?? []).filter(Boolean))];
  for (const a of assigneeIds) {
    assertCanHoldWork(db, a, input.projectId);
  }
  let parent: Item | null = null;
  if (input.parentId) {
    parent = getItem(db, userId, input.parentId) ?? null;
    if (!parent) throw new Error(`item not found: ${input.parentId}`);
    assertCanParent(db, parent, input.projectId);
  }
  // A new item goes first in its list, where its header's + is; a sub-item
  // goes last, so a checklist reads in the order it was written.
  const ref = input.positionRef
    ? parseRef(input.positionRef)
    : parent
      ? "last"
      : "first";
  // A top-level item takes its place in the one order across lists (order.ts).
  const position = parent
    ? resolvePosition(getAllSiblings(db, userId, input.projectId, parent.id), ref)
    : placeTopLevel(db, userId, input.projectId, ref);
  const itemLabels = normalizeLabelNames(input.labels ?? []);
  const description = input.description?.trim() || null;
  const title = assertTitle(input.title);
  const id = nanoid(12);
  const now = Date.now();
  const screenshotId = input.screenshotId ?? null;
  if (screenshotId) {
    // Only one of theirs, and only once: it belongs to the item it's added with.
    const shot = db
      .select({
        kind: sources.kind,
        reviewedAt: sources.reviewedAt,
        contentType: sources.contentType,
        createdAt: sources.createdAt,
      })
      .from(sources)
      .where(and(eq(sources.id, screenshotId), eq(sources.userId, userId)))
      .get();
    if (
      shot?.kind !== "screenshot" ||
      shot.reviewedAt !== null ||
      !shot.contentType ||
      shot.createdAt < now - SCREENSHOT_DRAFT_TTL_MS
    ) {
      throw new Error(`screenshot not found: ${screenshotId}`);
    }
  }
  const attachmentIds = [...new Set(input.attachmentIds ?? [])];
  assertAttachmentDrafts(db, userId, attachmentIds, now);
  const from: SourceAt | undefined =
    input.from ?? (screenshotId ? { sourceId: screenshotId, kind: "screenshot" } : undefined);

  db.transaction((tx) => {
    ensureLabels(tx as unknown as Db, input.projectId, itemLabels, input.labelEmoji);
    // Bump the project's counter and read the new value back in one atomic
    // statement, so the allocated number can't drift and we avoid a separate
    // read-modify-write. Monotonic — a deleted item's number is never reused.
    // Access was already verified above, so filter on the project id alone.
    const seqRow = tx
      .update(projects)
      .set({ itemSeq: sql`${projects.itemSeq} + 1` })
      .where(eq(projects.id, input.projectId))
      .returning({ seq: projects.itemSeq })
      .get();
    const number = seqRow?.seq ?? 1;
    tx.insert(items)
      .values({
        id,
        projectId: input.projectId,
        title,
        description,
        labels: itemLabels,
        parentId: parent?.id ?? null,
        ...due,
        assigneeIds,
        createdBy: userId,
        repeatEvery: repeat?.every ?? null,
        repeatUnit: repeat?.unit ?? null,
        repeatOn: repeat?.on ?? null,
        repeatDay: repeat?.day ?? null,
        position,
        number,
        createdAt: now,
        completedAt: input.completed ? now : null,
      })
      .run();
    // The screenshot is the item's now, as a photo's line is once added
    // (sources.ts): kept with it, and seen by whoever sees the item.
    if (screenshotId) {
      tx.update(sources).set({ reviewedAt: now }).where(eq(sources.id, screenshotId)).run();
      tx.insert(sourceLines)
        .values({ id: nanoid(12), sourceId: screenshotId, ord: 0, title, projectId: input.projectId, status: "added", itemId: id })
        .run();
    }
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.created",
        itemId: id,
        title,
        projectId: input.projectId,
        parent: parent ? { itemId: parent.id, title: parent.title } : null,
        due,
        labels: itemLabels,
        assignees: assigneeIds.map((a) => personAt(tx as unknown as Db, a)),
        repeat,
        ...(withParent ? { withParent: true as const } : {}),
        ...(from ? { from } : {}),
      },
    });
    // Its images are the item's now, each logged as if attached afterwards.
    for (const attachmentId of attachmentIds) {
      tx.update(attachments).set({ itemId: id }).where(eq(attachments.id, attachmentId)).run();
      recordAudit(tx as unknown as Db, {
        actor: userId,
        source,
        event: { type: "item.image.added", itemId: id, title, projectId: input.projectId, attachmentId },
      });
    }
    // Created done: log the completion as its own row, as completeItem does,
    // so the item's history reads the same as adding it then ticking it.
    if (input.completed) {
      recordAudit(tx as unknown as Db, {
        actor: userId,
        source,
        event: {
          type: "item.completed",
          itemId: id,
          title,
          projectId: input.projectId,
          added: true,
          ...(from ? { from } : {}),
        },
      });
    }
    // A done sub-item doesn't contradict a finished parent; only an open one does.
    if (parent && !input.completed) {
      reopenParentIfDone(tx as unknown as Db, userId, parent, source);
    }
    // Each sub-item is added and logged as if added on its own afterwards,
    // done if it was ticked or the item is; one bad line rolls back the lot.
    // Ticking every line leaves the item open: it's the item being added.
    for (const sub of input.subItems ?? []) {
      const line: SubItemLine = typeof sub === "string" ? { title: sub } : sub;
      addItem(
        tx as unknown as Db,
        userId,
        {
          // Only a line's own fields, whatever else the caller sends.
          title: line.title,
          description: line.description,
          labels: line.labels,
          dueDate: line.dueDate,
          dueFrom: line.dueFrom,
          assigneeIds: line.assigneeIds,
          repeat: line.repeat,
          projectId: input.projectId,
          labelEmoji: input.labelEmoji,
          parentId: id,
          completed: input.completed || line.completed,
        },
        source,
        true,
      );
    }
  });

  return getItemOrThrow(db, userId, id);
}

/**
 * An item `userId` can open and everything under it they can see, each
 * before its own sub-items, for showing one that isn't on their board
 * (finished before this week, say); empty if they can't open it.
 */
export function getItemWithSubItems(db: Db, userId: string, id: string): Item[] {
  const item = getItem(db, userId, id);
  const under = (parentId: string): Item[] =>
    listSubItems(db, userId, parentId).flatMap((c) => [c, ...under(c.id)]);
  return item ? [item, ...under(item.id)] : [];
}

/**
 * Rows a save or a live update hands the board instead of reloading it: the
 * items as of change number `seq`, and the ids it asked for that `userId`
 * can't see, deleted or out of their reach. `seq` is read before the rows,
 * so the rows show at least every change up to it (changeSeq).
 */
export interface Saved {
  seq: number;
  items: Item[];
  gone: string[];
  /**
   * For a save: the change number before it, so the changes after it up to
   * `seq` are the save's own (LiveUpdates skips their echo).
   */
  from?: number;
}

/**
 * The ids of the item's whole checklist tree, from its top-level item down,
 * as the board holds them: every row an item save can change (ticking,
 * reopening and nesting reach up and down the tree), and what keeps a
 * finished checklist on the board whole (listItems' completedSince).
 */
export function groupIds(db: Db, userId: string, id: string): string[] {
  const item = getItem(db, userId, id);
  if (!item) return [id];
  // From the highest item above it they can see: a sub-item whose item they
  // can't see (limitedSees) is a group of its own.
  let top = item;
  for (const up of ancestorsOf(db, item)) {
    const seen = getItem(db, userId, up.id);
    if (!seen) break;
    top = seen;
  }
  return getItemWithSubItems(db, userId, top.id).map((i) => i.id);
}

/** Read `ids` back for the board, as `Saved`. */
export function readItems(db: Db, userId: string, ids: Iterable<string>): Saved {
  const seq = changeSeq();
  const found: Item[] = [];
  const gone: string[] = [];
  for (const id of new Set(ids)) {
    const item = getItem(db, userId, id);
    if (item) found.push(item);
    else gone.push(id);
  }
  return { seq, items: found, gone };
}

/** readItems for the whole checklist of each of `ids` (groupIds). */
export function readGroups(db: Db, userId: string, ids: string[]): Saved {
  return readItems(db, userId, ids.flatMap((id) => groupIds(db, userId, id)));
}

export function getItem(db: Db, userId: string, id: string): Item | undefined {
  return db
    .select({ items })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(accessibleItemWhere(userId, id))
    .get()?.items;
}

/**
 * Read an item back after a mutation that just created or updated it inside the
 * same transaction. The row is guaranteed to exist; a miss means an invariant
 * broke, so fail loudly rather than handing back `undefined`.
 */
function getItemOrThrow(db: Db, userId: string, id: string): Item {
  const item = getItem(db, userId, id);
  if (!item) throw new Error(`item not found: ${id}`);
  return item;
}

export function updateItem(
  db: Db,
  userId: string,
  id: string,
  patch: {
    title?: string;
    description?: string | null;
    /** Every label it has, replacing the ones it had; [] takes them all off. */
    labels?: string[];
    /** The emoji for labels this adds to the list, by name. */
    labelEmoji?: Record<string, LabelEmoji>;
    /** Everyone it's assigned to, replacing who it had; [] unassigns everyone. */
    assigneeIds?: string[];
    /** People to add or take off, leaving anyone else as they are now. */
    addAssigneeIds?: string[];
    removeAssigneeIds?: string[];
    /** Sets the due date; without dueFrom, it's due on that day alone. */
    dueDate?: string | null;
    /**
     * The first day of a span ending on dueDate. Alone, it moves the start of
     * the span to the current due date; null makes that a single day.
     */
    dueFrom?: string | null;
    repeat?: Repeat | null;
    /**
     * true sends it to Someday, taking its due date, repeat and smart rule
     * off; false brings it back undated. A due date or repeat brings it back
     * too.
     */
    someday?: boolean;
  },
  source: AuditOrigin,
  /** The source the change came from, such as a photo of a page. */
  from?: SourceAt,
): Item {
  const existing = getItem(db, userId, id);
  if (!existing) throw new Error(`item not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");

  const next: Partial<Item> = {};
  const changes: ItemChanges = {};
  if (patch.someday) {
    if (patch.dueDate || patch.dueFrom || patch.repeat) {
      throw new Error("Someday means no due date or repeat: send one or the other");
    }
    if (existing.parentId) {
      throw new Error("only a top-level item can be Someday: a sub-item goes with its parent");
    }
    if (existing.somedayAt === null) {
      next.somedayAt = Date.now();
      changes.someday = true;
      // Someday answers "when", so the old answer goes. The audit rows
      // before this one still say what it was.
      if (existing.dueDate !== null || existing.dueFrom !== null) {
        next.dueDate = null;
        next.dueFrom = null;
        changes.due = { dueDate: null, dueFrom: null };
      }
      if (existing.repeatUnit !== null) {
        Object.assign(next, { repeatEvery: null, repeatUnit: null, repeatOn: null, repeatDay: null });
        changes.repeat = null;
      }
      if (existing.smartRule !== null) {
        next.smartRule = null;
        next.smartLead = null;
        changes.smart = null;
      }
    }
  } else if (
    existing.somedayAt !== null &&
    (patch.someday === false || patch.dueDate || patch.repeat)
  ) {
    // Planning it, with a day or a repeat, brings it back.
    next.somedayAt = null;
    changes.someday = false;
  }
  if (patch.title !== undefined) {
    const title = assertTitle(patch.title);
    if (title !== existing.title) {
      next.title = title;
      changes.title = { from: existing.title, to: title };
    }
  }
  if (patch.description !== undefined) {
    const d = patch.description?.trim() || null;
    if (d !== existing.description) {
      next.description = d;
      changes.description = d ? "edited" : "cleared";
    }
  }
  if (patch.labels !== undefined) {
    const names = normalizeLabelNames(patch.labels);
    // Order isn't meaningful, so the same labels in another order is a no-op.
    const added = names.filter((l) => !existing.labels.includes(l));
    const removed = existing.labels.filter((l) => !names.includes(l));
    if (added.length || removed.length) {
      next.labels = names;
      changes.labels = { added, removed };
    }
  }
  if (
    patch.assigneeIds !== undefined ||
    patch.addAssigneeIds !== undefined ||
    patch.removeAssigneeIds !== undefined
  ) {
    // A whole set replaces the old one. Adds and removes apply to the set as
    // it is now, so two people changing assignees from screens that haven't
    // caught up with each other don't undo each other's changes.
    const base = (patch.assigneeIds ?? existing.assigneeIds).filter(
      (a) => !patch.removeAssigneeIds?.includes(a),
    );
    const ids = [...new Set([...base, ...(patch.addAssigneeIds ?? [])].filter(Boolean))];
    // Someone newly assigned must be able to change the list (canHoldWork);
    // anyone already on it stays, whatever their role now.
    for (const a of ids) {
      if (!existing.assigneeIds.includes(a)) assertCanHoldWork(db, a, existing.projectId);
    }
    // Order isn't meaningful, so the same people in another order is a no-op.
    const added = ids.filter((a) => !existing.assigneeIds.includes(a));
    const removed = existing.assigneeIds.filter((a) => !ids.includes(a));
    if (added.length || removed.length) {
      next.assigneeIds = ids;
      changes.assignees = {
        added: added.map((a) => personAt(db, a)),
        removed: removed.map((a) => personAt(db, a)),
      };
    }
  }
  if (patch.dueDate !== undefined || patch.dueFrom !== undefined) {
    // dueFrom alone moves the span's start (null: due on its due date alone).
    const d = assertDue(
      patch.dueDate === undefined ? existing.dueDate : patch.dueDate,
      patch.dueFrom,
    );
    if (d.dueDate !== existing.dueDate || d.dueFrom !== existing.dueFrom) {
      Object.assign(next, d);
      changes.due = d;
    }
    // A date someone sets is theirs: it stops being worked out for them.
    if (existing.smartRule !== null) {
      next.smartRule = null;
      next.smartLead = null;
      changes.smart = null;
    }
  }
  if (patch.repeat !== undefined) {
    const r = assertRepeat(patch.repeat);
    const was = repeatOf(existing);
    if (
      r?.every !== was?.every ||
      r?.unit !== was?.unit ||
      r?.on !== was?.on ||
      r?.day !== was?.day
    ) {
      if (r && existing.smartRule !== null && next.smartRule !== null) {
        throw new Error("an item with a smart due date can't repeat yet");
      }
      next.repeatEvery = r?.every ?? null;
      next.repeatUnit = r?.unit ?? null;
      next.repeatOn = r?.on ?? null;
      next.repeatDay = r?.day ?? null;
      changes.repeat = r;
    }
  }
  if (Object.keys(next).length === 0) return existing;

  db.transaction((tx) => {
    if (next.labels) {
      ensureLabels(tx as unknown as Db, existing.projectId, next.labels, patch.labelEmoji);
    }
    tx.update(items).set(next).where(eq(items.id, id)).run();
    if (changes.smart === null) {
      tx.delete(itemSmartMatches).where(eq(itemSmartMatches.itemId, id)).run();
    }
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.updated",
        itemId: id,
        title: existing.title,
        projectId: existing.projectId,
        changes,
        ...(from && { from }),
      },
    });
    if (changes.due) recalibrate(tx as unknown as Db, [id]);
  });

  return getItemOrThrow(db, userId, id);
}

/**
 * The open items above `item` that finish once `closing` (it and what's
 * closing with it) is: nearest first, each with nothing under it left open.
 * Finished ones on the way are passed over, since an item finished on its
 * own can have open work under it. With `cancelling`, those that close only
 * on cancelled work don't count as finished: cancelling every step doesn't
 * finish the job, so it stops there.
 */
function finishedAbove(
  t: Db,
  item: Item,
  closing: Set<string>,
  cancelling?: Set<string>,
): Item[] {
  const finished: Item[] = [];
  for (const parent of ancestorsOf(t, item)) {
    if (parent.completedAt !== null) continue;
    const under = descendantsOf(t, parent.id);
    if (under.some((u) => u.completedAt === null && !closing.has(u.id))) break;
    if (cancelling && under.every((u) => cancelling.has(u.id) || u.cancelled)) break;
    finished.push(parent);
    closing.add(parent.id);
  }
  return finished;
}

/**
 * What completing or cancelling an item does to the open items under it:
 * close them with it, or leave them open under it, still on the board.
 */
export type SubItemsChoice = "close" | "leave";

export function completeItem(
  db: Db,
  userId: string,
  id: string,
  source: AuditOrigin,
  /** The source it was ticked off from, such as a crossed-out line on a photo. */
  from?: SourceAt,
  subItems: SubItemsChoice = "close",
): Item {
  const existing = getItem(db, userId, id);
  if (!existing) throw new Error(`item not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");
  if (existing.completedAt !== null) return existing;

  // Completing never moves the item: it keeps its place in the list, and the
  // UI decides how to show it (crossed out today, in Done after that).
  // Completing an item ticks everything open under it too, unless the person
  // chose to leave that open. An item above completes with it once nothing
  // under it is open any more, so ticking a checklist's last open line
  // finishes it, all the way up. Each is logged on its own so every item's
  // history says when it was done.
  const now = Date.now();
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    // Read inside the transaction, so a sub-item added meanwhile counts.
    const under = subItems === "close" ? descendantsOf(t, id) : [];
    const below = under.filter((c) => c.completedAt === null);
    const branch = [existing, ...below];
    const above = finishedAbove(t, existing, new Set(branch.map((it) => it.id)));
    const close = (it: Item) => {
      tx.update(items).set({ completedAt: now }).where(eq(items.id, it.id)).run();
      // Finished work needs no agent: end any open sessions with the item.
      tx.update(agentSessions)
        .set({ finishedAt: now })
        .where(and(eq(agentSessions.itemId, it.id), isNull(agentSessions.finishedAt)))
        .run();
    };
    const log = (it: Item, w?: { item: Item; as: "parent" | "last-sub-item" }) =>
      recordAudit(t, {
        actor: userId,
        source,
        event: {
          type: "item.completed",
          itemId: it.id,
          title: it.title,
          projectId: existing.projectId,
          ...(w ? { with: { itemId: w.item.id, title: w.item.title, as: w.as } } : {}),
          ...(it === existing && from ? { from } : {}),
        },
      });
    // The branch closes before any of it is logged, so who hears about it
    // (notifications.ts) sees what's still open above.
    branch.forEach(close);
    // Its whole tree, for each one's parent: one finished before stays as it was.
    const byId = new Map([existing, ...under].map((it) => [it.id, it]));
    log(existing);
    // Each with its parent, which closed with it or was done already.
    for (const it of below) log(it, { item: byId.get(it.parentId ?? "") ?? existing, as: "parent" });
    // Each with the item whose ticking finished it.
    for (const it of above) {
      close(it);
      log(it, { item: existing, as: "last-sub-item" });
    }
    // Done, they're no longer what smart dates hang off.
    recalibrate(t, [...branch, ...above].map((it) => it.id));
  });
  return getItemOrThrow(db, userId, id);
}

/**
 * Close an item without it being done: it leaves the board as a ticked item
 * would, but never counts as finished. Cancelling an item cancels everything
 * open under it too, unless the person chose to leave that open. Cancelling
 * the last open work under an item completes it when some of that work was
 * done, and so on up the tree; when all of it was cancelled it stays open,
 * since cancelling every step doesn't finish the job. A finished
 * item can be cancelled too, as if it hadn't been done: it keeps when it was
 * closed, and the items under and above it stay as they are.
 */
export function cancelItem(
  db: Db,
  userId: string,
  id: string,
  opts: { reason?: string | null; replacedById?: string | null; subItems?: SubItemsChoice },
  source: AuditOrigin,
): Item {
  const existing = getItem(db, userId, id);
  if (!existing) throw new Error(`item not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");
  if (existing.cancelled) return existing;
  const reason = opts.reason?.trim() || null;
  const replacement = opts.replacedById ? getItem(db, userId, opts.replacedById) : undefined;
  if (opts.replacedById && !replacement) throw new Error(`replacement not found: ${opts.replacedById}`);
  if (replacement?.id === id) throw new Error("an item can't replace itself");

  // Ticked off already, it was closed then: it's cancelled instead of done,
  // on its own, the items under and above it as they are.
  const done = existing.completedAt !== null;
  const now = existing.completedAt ?? Date.now();
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    const below =
      done || opts.subItems === "leave"
        ? []
        : descendantsOf(t, id).filter((c) => c.completedAt === null);
    const branch = new Set([id, ...below.map((c) => c.id)]);
    const above = done ? [] : finishedAbove(t, existing, new Set(branch), branch);
    for (const it of [existing, ...below]) {
      const own = it === existing;
      tx.update(items)
        .set({
          completedAt: now,
          cancelled: true,
          cancelReason: own ? reason : null,
          replacedById: own ? (replacement?.id ?? null) : null,
        })
        .where(eq(items.id, it.id))
        .run();
      tx.update(agentSessions)
        .set({ finishedAt: now })
        .where(and(eq(agentSessions.itemId, it.id), isNull(agentSessions.finishedAt)))
        .run();
      recordAudit(t, {
        actor: userId,
        source,
        event: {
          type: "item.cancelled",
          itemId: it.id,
          title: it.title,
          projectId: existing.projectId,
          ...(own
            ? {
                ...(reason && { reason }),
                ...(replacement && {
                  replacedBy: { itemId: replacement.id, title: replacement.title },
                }),
              }
            : { with: { itemId: existing.id, title: existing.title } }),
        },
      });
    }
    for (const parent of above) {
      tx.update(items).set({ completedAt: now }).where(eq(items.id, parent.id)).run();
      recordAudit(t, {
        actor: userId,
        source,
        event: {
          type: "item.completed",
          itemId: parent.id,
          title: parent.title,
          projectId: existing.projectId,
          with: { itemId: existing.id, title: existing.title, as: "last-sub-item" },
        },
      });
    }
    recalibrate(t, [...branch, ...above.map((p) => p.id)]);
  });
  return getItemOrThrow(db, userId, id);
}

/**
 * Change which day a finished item was finished, `day` (YYYY-MM-DD) in
 * `timeZone`: it was done another day, such as yesterday, and shows as done
 * then (Done, Check-ins, a repeat coming round from it). Today is now;
 * another day, its noon, well inside it either side of the 4am turnover.
 * An open item is ticked off first (completeItem, with its checklist), then
 * moved, so it can be marked done yesterday in one go. Only the item itself
 * moves; not to a day to come. Not a cancelled item, whose time is when it
 * was closed.
 */
export function setCompletedOn(
  db: Db,
  userId: string,
  id: string,
  day: string,
  timeZone: string,
  source: AuditOrigin,
  /** For an open item, what ticking it does to the open work under it (completeItem). */
  subItems: SubItemsChoice = "close",
): Item {
  const found = getItem(db, userId, id);
  if (!found) throw new Error(`item not found: ${id}`);
  requireListAccess(db, userId, found.projectId, "edit");
  if (found.cancelled) throw new Error("a cancelled item wasn't done");
  const now = Date.now();
  const today = dayOf(now, timeZone);
  if (!isDay(day) || day > today) throw new Error(`not a day it could have been done: ${day}`);
  const existing = found.completedAt === null ? completeItem(db, userId, id, source, undefined, subItems) : found;
  if (existing.completedAt === null) throw new Error(`item not done: ${id}`);
  // Already done that day, it stays as it is.
  if (dayOf(existing.completedAt, timeZone) === day) return existing;
  const at = day === today ? now : turnoverIn(day, timeZone) + 8 * 3_600_000;
  const was = existing.completedAt;
  db.transaction((tx) => {
    tx.update(items).set({ completedAt: at }).where(eq(items.id, id)).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.completion-moved",
        itemId: id,
        title: existing.title,
        projectId: existing.projectId,
        at,
        was,
        day,
        wasDay: dayOf(was, timeZone),
      },
    });
  });
  return getItemOrThrow(db, userId, id);
}

export function uncompleteItem(
  db: Db,
  userId: string,
  id: string,
  source: AuditOrigin,
): Item {
  const existing = getItem(db, userId, id);
  if (!existing) throw new Error(`item not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");
  if (existing.completedAt === null) return existing;

  // Reopening returns it to the same place, since completing never moved it.
  // Reopening a sub-item reopens the finished items above it, so it can't end
  // up hidden under them in Done. Reopening a parent leaves what's under it
  // as it is.
  const parent = existing.parentId ? getItem(db, userId, existing.parentId) : undefined;
  db.transaction((tx) => {
    tx.update(items)
      .set({ completedAt: null, cancelled: false, cancelReason: null, replacedById: null })
      .where(eq(items.id, id))
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.reopened",
        itemId: id,
        title: existing.title,
        projectId: existing.projectId,
      },
    });
    // After it's open, so smart dates hanging off both it and the parent
    // are worked out once, with both open.
    if (parent) reopenParentIfDone(tx as unknown as Db, userId, parent, source);
    // Open again, its own smart date may have moved while it was done, and
    // smart dates can hang off it again (its parent's: reopenParentIfDone).
    recalibrate(tx as unknown as Db, [id]);
  });
  return getItemOrThrow(db, userId, id);
}

/**
 * Reopen the finished repeating items `userId` can see whose next due day has
 * come: the day the rule's gap after the day it was done, in `timeZone` (4am
 * turnover; the user's saved zone by default). Each reopens as the same item, in the same place, now due on
 * that day, along with its checklist. Archived lists are left alone.
 *
 * Called on read, at the start of each request that shows items (the board
 * and the MCP route), so whoever looks sees the reopened item; nothing needs
 * reopening while nobody is looking. Nobody made the change, so it's logged
 * with the `system` source. Each update only applies while the item is still
 * finished as it was read, so two requests at once can't both reopen it.
 * Returns how many items reopened.
 */
export function reopenDueRepeats(
  db: Db,
  userId: string,
  opts: { timeZone?: string; now?: number } = {},
): number {
  // The viewer's saved zone, as list_today uses; UTC until a browser reports one.
  const timeZone = opts.timeZone ?? getTimeZone(db, userId) ?? "UTC";
  const today = dayOf(opts.now ?? Date.now(), timeZone);
  const finished = db
    .select({ items })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(
      and(
        hasItemAccess(userId),
        ne(projects.status, "archived"),
        isNotNull(items.repeatUnit),
        isNotNull(items.completedAt),
        // Cancelled, it doesn't come round again.
        eq(items.cancelled, false),
      ),
    )
    .all()
    .map((row) => row.items);

  let reopened = 0;
  for (const it of finished) {
    const rule = repeatOf(it);
    const done = it.completedAt;
    if (!rule || done === null) continue;
    // A rule on weekends comes back as one, from its Saturday.
    const next = nextDue(dayOf(done, timeZone), rule);
    if ((next.dueFrom ?? next.dueDate) > today) continue;
    db.transaction((tx) => {
      const up = ancestorsOf(tx as unknown as Db, it);
      // Under a finished item that repeats, a sub-item waits and comes round
      // with that item's checklist, so it can't reopen the item before the
      // item's own day.
      if (up.some((a) => a.completedAt !== null && repeatOf(a))) return;
      const { changes } = tx
        .update(items)
        .set({ completedAt: null, ...next })
        .where(and(eq(items.id, it.id), eq(items.completedAt, done)))
        .run();
      if (changes === 0) return;
      reopened++;
      recordAudit(tx as unknown as Db, {
        actor: SYSTEM_ACTOR,
        source: "system",
        event: {
          type: "item.reopened",
          itemId: it.id,
          title: it.title,
          projectId: it.projectId,
          repeat: rule,
          due: next,
        },
      });
      // The checklist comes round with it, all the way down. A sub-item
      // that repeats waited for this (see above), so it's due when it is.
      const under = descendantsOf(tx as unknown as Db, it.id);
      for (const child of under) {
        if (child.completedAt === null) continue;
        const childDue = repeatOf(child)
          ? next
          : { dueDate: child.dueDate, dueFrom: child.dueFrom };
        tx.update(items)
          .set({ completedAt: null, ...childDue })
          .where(eq(items.id, child.id))
          .run();
        recordAudit(tx as unknown as Db, {
          actor: SYSTEM_ACTOR,
          source: "system",
          event: {
            type: "item.reopened",
            itemId: child.id,
            title: child.title,
            projectId: it.projectId,
            with: { itemId: it.id, title: it.title },
            ...(sameDue(childDue, child) ? {} : { due: childDue }),
          },
        });
      }
      if (up.length) {
        reopenParentIfDone(tx as unknown as Db, SYSTEM_ACTOR, up[0], "system");
      }
      // Open and due again, smart dates can hang off them again.
      // Its own smart date and its sub-items' may have moved while done.
      recalibrate(tx as unknown as Db, [it.id, ...under.map((c) => c.id)]);
    });
  }
  return reopened;
}

export function reorderItem(
  db: Db,
  userId: string,
  id: string,
  refRaw: string,
  source: AuditOrigin,
): Item {
  const existing = getItem(db, userId, id);
  if (!existing) throw new Error(`item not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");
  const ref = parseRef(refRaw);
  // A top-level item moves in the one order across lists, so its anchor may
  // be on another list, as on the Brief (order.ts).
  const position = existing.parentId
    ? resolvePosition(
        getAllSiblings(db, userId, existing.projectId, existing.parentId).filter((s) => s.id !== id),
        ref,
      )
    : placeTopLevel(db, userId, existing.projectId, ref, id);
  db.transaction((tx) => {
    tx.update(items).set({ position }).where(eq(items.id, id)).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.reordered",
        itemId: id,
        title: existing.title,
        projectId: existing.projectId,
      },
    });
  });
  return getItemOrThrow(db, userId, id);
}

/**
 * Fold away or show the sub-items of each of `ids` on the board, in one
 * statement, so "collapse all" lands or fails as a whole. Any id the user
 * can't see fails the lot before anything is written.
 */
export function setItemsCollapsed(
  db: Db,
  userId: string,
  ids: string[],
  collapsed: boolean,
): void {
  // The items that change, and the lists they're on.
  const changed: Array<{ id: string; projectId: string }> = [];
  for (const id of ids) {
    const item = getItem(db, userId, id);
    if (!item) throw new Error(`item not found: ${id}`);
    // Anyone who can see the list folds it, viewers too: it's how the list
    // is viewed, not a change to its items.
    if (item.collapsed === collapsed) continue;
    changed.push({ id, projectId: item.projectId });
  }
  if (changed.length === 0) return;
  // audit-exempt: collapsing is how the list is viewed, not a change to the
  // item, so it stays out of the item's history and the activity feed.
  db.update(items).set({ collapsed }).where(inArray(items.id, changed.map((c) => c.id))).run();
  // Unaudited, so announced here: everyone with the list open sees it fold.
  for (const { id, projectId } of changed) {
    announceChange({ actor: userId, projectId, itemId: id, rows: true });
  }
}

export { ITEM_SORTS, type ItemSort } from "../lib/itemSorts";

const byTitle = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

// Each compares two top-level items; the sort is stable, so ties keep the
// list's current order. Priority compares by Jev's scores (see sortItems).
const COMPARE: Record<Exclude<ItemSort, "priority">, (a: Item, b: Item) => number> = {
  // Soonest first, a span by its last day; undated items last.
  due: (a, b) =>
    a.dueDate === b.dueDate
      ? 0
      : a.dueDate === null
        ? 1
        : b.dueDate === null
          ? -1
          : a.dueDate.localeCompare(b.dueDate),
  // Newest first.
  created: (a, b) => b.createdAt - a.createdAt,
  title: (a, b) => byTitle.compare(a.title, b.title),
};

/**
 * Give a list's top-level items new positions in `order`, in one transaction
 * with its audit row. Sub-items keep their positions, which order them only
 * among their siblings, so each checklist moves with its parent.
 */
function applyItemOrder(
  db: Db,
  userId: string,
  projectId: string,
  order: Item[],
  listName: string,
  by: ItemSort | null,
  source: AuditOrigin,
) {
  // Into the slots the list already holds, so it keeps its place among
  // other lists' items in the one order (order.ts).
  const slots = reslot(db, order.map((i) => i.position));
  db.transaction((tx) => {
    order.forEach((item, i) => {
      tx.update(items).set({ position: slots[i] }).where(eq(items.id, item.id)).run();
    });
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "list.items.sorted", projectId, listName, by },
    });
  });
}

function projectNameOrThrow(db: Db, userId: string, projectId: string): string {
  const row = db
    .select({ name: projects.name })
    .from(projects)
    .where(accessibleProjectWhere(userId, projectId))
    .get();
  if (!row) throw new Error(`list not found: ${projectId}`);
  requireListAccess(db, userId, projectId, "edit");
  return row.name;
}

const sameOrder = (a: Item[], b: Item[]) => a.every((item, i) => item.id === b[i]?.id);

/**
 * Sort a list's top-level items once, rewriting their order; dragging works
 * as before afterwards. Returns the ids in their order before the sort, for
 * setItemOrder to undo it, or null when they were already in that order and
 * nothing changed. Sorting by priority takes `priority`, each open item's
 * score from itemPriorities (autoPriority.ts): highest first, then done
 * items. Jev answers before this reads the list, so an item added meanwhile
 * has no score and goes after the scored ones, and one finished meanwhile
 * goes with the done items.
 */
export function sortItems(
  db: Db,
  userId: string,
  projectId: string,
  by: ItemSort,
  source: AuditOrigin,
  priority?: ReadonlyMap<string, number>,
): string[] | null {
  if (!Object.hasOwn(ITEM_SORTS, by)) throw new Error(`invalid sort: ${by}`);
  if (by === "priority" && !priority) throw new Error("a priority sort needs each item's score");
  const name = projectNameOrThrow(db, userId, projectId);
  const current = getAllSiblings(db, userId, projectId, null);
  const score = (it: Item) => (it.completedAt === null ? (priority?.get(it.id) ?? 0) : -1);
  const sorted = current.toSorted(
    by === "priority" ? (a, b) => score(b) - score(a) : COMPARE[by],
  );
  if (sameOrder(sorted, current)) return null;
  applyItemOrder(db, userId, projectId, sorted, name, by, source);
  return current.map((i) => i.id);
}

/**
 * Put a list's top-level items in the order of `ids`, such as the order
 * sortItems returned, to undo a sort. Ids no longer in the list are skipped,
 * and items added since stay first, where new items go, in their current order.
 */
export function setItemOrder(
  db: Db,
  userId: string,
  projectId: string,
  ids: string[],
  source: AuditOrigin,
): void {
  const name = projectNameOrThrow(db, userId, projectId);
  const current = getAllSiblings(db, userId, projectId, null);
  const rank = new Map(ids.map((id, i) => [id, i]));
  const ordered = current.toSorted(
    (a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1),
  );
  if (sameOrder(ordered, current)) return;
  applyItemOrder(db, userId, projectId, ordered, name, null, source);
}

/**
 * Deletes the screenshots added with these items, which go with them: each
 * was only ever its item's. Photos stay, as one serves many items. Called
 * inside the caller's audited transaction (deleteItem, deleteProject).
 */
// audit-exempt: a helper run inside its caller's transaction, whose item.deleted
// or project.deleted rows record the deletion.
export function deleteItemScreenshots(db: Db, itemIds: string[]): void {
  if (itemIds.length === 0) return;
  db.delete(sources)
    .where(
      and(
        eq(sources.kind, "screenshot"),
        inArray(
          sources.id,
          db.select({ id: sourceLines.sourceId }).from(sourceLines).where(inArray(sourceLines.itemId, itemIds)),
        ),
      ),
    )
    .run();
}

export function deleteItem(
  db: Db,
  userId: string,
  id: string,
  source: AuditOrigin,
): void {
  const existing = getItem(db, userId, id);
  if (!existing) return;
  requireListAccess(db, userId, existing.projectId, "edit");
  // Everything under it goes with it. Delete and log each explicitly rather
  // than leaving it to the foreign key's cascade, so each one's history ends:
  // the deepest first, so no row goes before what's under it.
  db.transaction((tx) => {
    const under = descendantsOf(tx as unknown as Db, id).reverse();
    const gone = [...under, existing].map((it) => it.id);
    // Smart dates that hang off them, worked out again once they're gone.
    const dependents = smartDependents(tx as unknown as Db, gone);
    deleteItemScreenshots(tx as unknown as Db, gone);
    for (const it of [...under, existing]) {
      tx.delete(items).where(eq(items.id, it.id)).run();
      recordAudit(tx as unknown as Db, {
        actor: userId,
        source,
        event: {
          type: "item.deleted",
          itemId: it.id,
          title: it.title,
          projectId: existing.projectId,
          parentId: it.parentId,
          ...(it === existing ? {} : { with: { itemId: existing.id, title: existing.title } }),
        },
      });
    }
    recalibrate(tx as unknown as Db, dependents);
  });
}

/**
 * Make an item a sub-item of `parentId`, or move it back out to the top level
 * with null, along with everything under it, as long as the tree stays
 * MAX_LEVELS deep. Nesting puts it last among the parent's sub-items; moving
 * out, to the top level or one level up, puts it straight after its old parent. `positionRef` (top | end | after:<id> |
 * before:<id>, anchored on a sibling at the destination) places it elsewhere,
 * as a drop does. When the parent is unchanged this does nothing; moving within
 * one level is `reorderItem`.
 */
export function setItemParent(
  db: Db,
  userId: string,
  id: string,
  parentId: string | null,
  source: AuditOrigin,
  positionRef?: string,
): Item {
  const existing = getItem(db, userId, id);
  if (!existing) throw new Error(`item not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");
  if ((parentId || null) === existing.parentId) return existing;

  let parent: Item | null = null;
  let position: string;
  let event: ChangeEvent;
  const oldParent = existing.parentId ? getItem(db, userId, existing.parentId) : undefined;
  if (parentId) {
    if (parentId === id) throw new Error("an item can't be its own sub-item");
    parent = getItem(db, userId, parentId) ?? null;
    if (!parent) throw new Error(`item not found: ${parentId}`);
    // Everything under it moves with it, so that has to fit too.
    assertCanParent(db, parent, existing.projectId, id);
    // Out one level, it goes straight after the item it left, as moving
    // out to the top level does.
    const outOf = oldParent && oldParent.parentId === parent.id ? oldParent : undefined;
    position = resolvePosition(
      getAllSiblings(db, userId, existing.projectId, parent.id).filter((s) => s.id !== id),
      positionRef !== undefined ? parseRef(positionRef) : outOf ? { after: outOf.id } : "last",
    );
    event = outOf
      ? {
          type: "item.unnested",
          itemId: id,
          title: existing.title,
          projectId: existing.projectId,
          parent: { itemId: outOf.id, title: outOf.title },
        }
      : {
          type: "item.nested",
          itemId: id,
          title: existing.title,
          projectId: existing.projectId,
          parent: { itemId: parent.id, title: parent.title },
        };
  } else {
    position = placeTopLevel(
      db,
      userId,
      existing.projectId,
      positionRef !== undefined
        ? parseRef(positionRef)
        : oldParent
          ? { after: oldParent.id }
          : "last",
      id,
    );
    event = {
      type: "item.unnested",
      itemId: id,
      title: existing.title,
      projectId: existing.projectId,
      // It was nested, or the early return above would have left it.
      parent: { itemId: existing.parentId ?? "", title: oldParent?.title ?? null },
    };
  }

  db.transaction((tx) => {
    tx.update(items)
      // A sub-item goes with its parent, so it leaves Someday as it nests
      // (the nesting is the change the log records).
      .set({ parentId: parent?.id ?? null, position, ...(parent && { somedayAt: null }) })
      .where(eq(items.id, id))
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event,
    });
    if (parent && existing.completedAt === null) {
      const wasUnder = new Set(ancestorsOf(tx as unknown as Db, existing).map((a) => a.id));
      reopenParentIfDone(tx as unknown as Db, userId, parent, source, wasUnder);
    }
  });
  return getItemOrThrow(db, userId, id);
}

/**
 * Add a new item in `id`'s place and make `id` its first sub-item, for when
 * a task turns out to be one step of something bigger. Logged as adding the
 * new item and then nesting `id` under it; either fails, neither happens.
 * The parent takes the item's labels and assignees, as what it's part of
 * is usually theirs too; not its dates, which are the step's own.
 * Returns the new parent.
 */
export function addParentItem(
  db: Db,
  userId: string,
  id: string,
  title: string,
  source: AuditOrigin,
): Item {
  const existing = getItem(db, userId, id);
  if (!existing) throw new Error(`item not found: ${id}`);
  // The new item takes its place, so it and everything under it go a level
  // down, which has to fit.
  if (ancestorsOf(db, existing).length + 1 + levelsOf(db, id) > MAX_LEVELS) {
    throw new Error(`checklists go ${MAX_LEVELS} levels deep: no room for a level above "${existing.title}"`);
  }
  return db.transaction((tx) => {
    const parent = addItem(
      tx as unknown as Db,
      userId,
      {
        projectId: existing.projectId,
        title,
        labels: existing.labels,
        assigneeIds: existing.assigneeIds,
        parentId: existing.parentId,
        positionRef: `before:${id}`,
      },
      source,
    );
    setItemParent(tx as unknown as Db, userId, id, parent.id, source);
    return getItemOrThrow(tx as unknown as Db, userId, parent.id);
  });
}
