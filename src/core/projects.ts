import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { derivePrefix, dedupePrefix, validatePrefix } from "../lib/itemRef";
import { inheritedParent, inTreeOrder } from "../lib/itemTree";
import { normalizeProjectIcon } from "../lib/projectIcon";
import { addDays, dayOf, isOnNoDate, isOnToday } from "../lib/time";
import { normalizeRepository } from "../lib/repository";
import { normalizeHomepageUrl } from "../lib/url";
import { hasItemAccess, hasProjectAccess, isListAdmin, listMemberIds, requireListAccess } from "./access";
import { assertPerson } from "./agents";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";
import type { ListChanges } from "./events";
import { parseProjectRef, resolvePosition } from "./fracidx";
import { deleteItemScreenshots, listItems } from "./items";
import { recalibrate, smartDependents } from "./smartDue";
import {
  type Item,
  items,
  type Project,
  PROJECT_STATUSES,
  type ProjectStatus,
  projectPositions,
  projects,
  spaceMembers,
  spaces,
} from "./schema";

/** The acting user's project ordering: {id, position} rows, sorted ascending.
 * One row per project they own or joined directly (owner row at create, member
 * row at accept). A list they see through a Space gets a row only on their
 * first reorder (fillMissingSlots). This is the viewer's board, never anyone
 * else's. */
function viewerPositions(
  db: Db,
  userId: string,
): { id: string; position: string }[] {
  return db
    .select({ id: projectPositions.projectId, position: projectPositions.position })
    .from(projectPositions)
    .where(eq(projectPositions.userId, userId))
    .orderBy(asc(projectPositions.position), asc(projectPositions.projectId))
    .all();
}

/** Position for a project appended to the end of `userId`'s board. Used when a
 * project is created (owner) and when an invite is accepted (member). */
export function nextProjectPosition(db: Db, userId: string): string {
  return resolvePosition(viewerPositions(db, userId), "last");
}

/**
 * The viewer's board, in their own order. A list they can see but have no
 * slot for yet (one shared with them through a Space) sorts at the end, by
 * id, until they first move it (see fillMissingSlots).
 */
export function listProjects(db: Db, userId: string): Project[] {
  return db
    .select({ project: projects })
    .from(projects)
    .leftJoin(
      projectPositions,
      and(
        eq(projectPositions.projectId, projects.id),
        eq(projectPositions.userId, userId),
      ),
    )
    .where(hasProjectAccess(userId))
    .orderBy(
      sql`${projectPositions.position} is null`,
      asc(projectPositions.position),
      asc(projects.id),
    )
    .all()
    .map((r) => r.project);
}

/**
 * Give every list `userId` can see but has no slot for a slot at the end of
 * their board, in the order listProjects shows them, so a reorder can anchor
 * on any list on the board. Space members get no slot when a list joins a
 * Space or they join one; this fills them in on their first drag instead.
 */
// audit-exempt: runs inside reorderProject's audited transaction.
function fillMissingSlots(db: Db, userId: string): void {
  const missing = db
    .select({ id: projects.id })
    .from(projects)
    .leftJoin(
      projectPositions,
      and(
        eq(projectPositions.projectId, projects.id),
        eq(projectPositions.userId, userId),
      ),
    )
    .where(and(hasProjectAccess(userId), isNull(projectPositions.projectId)))
    .orderBy(asc(projects.id))
    .all();
  const board = viewerPositions(db, userId);
  for (const { id } of missing) {
    const position = resolvePosition(board, "last");
    db.insert(projectPositions).values({ userId, projectId: id, position }).run();
    board.push({ id, position });
  }
}

export function getProject(
  db: Db,
  userId: string,
  id: string,
): Project | undefined {
  return db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), hasProjectAccess(userId)))
    .get();
}

/**
 * Read a project back after a mutation that just created or updated it inside
 * the same transaction. The row is guaranteed to exist; a miss means an
 * invariant broke, so fail loudly rather than handing back `undefined`.
 */
function getProjectOrThrow(db: Db, userId: string, id: string): Project {
  const project = getProject(db, userId, id);
  if (!project) throw new Error(`list not found: ${id}`);
  return project;
}

export function getProjectWithItems(
  db: Db,
  userId: string,
  id: string,
  opts: { includeCompleted?: boolean } = {},
) {
  const project = getProject(db, userId, id);
  if (!project) return undefined;
  const items = listItems(db, userId, id, {
    includeCompleted: opts.includeCompleted,
  });
  return { project, items };
}

export function listAllProjectsWithItems(
  db: Db,
  userId: string,
  opts: { includeCompleted?: boolean } = {},
) {
  return listProjects(db, userId).map((project) => ({
    project,
    items: listItems(db, userId, project.id, {
      includeCompleted: opts.includeCompleted,
    }),
  }));
}

/**
 * Up to `perList` open item titles from each active list the user can see,
 * in list order, keyed by list id: a sample of what each list holds. One
 * query for every list, reading only the title column.
 */
export function sampleOpenItemTitles(
  db: Db,
  userId: string,
  perList: number,
): Map<string, string[]> {
  const rows = db
    .select({ projectId: items.projectId, title: items.title })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(
      and(
        hasItemAccess(userId),
        eq(projects.status, "active"),
        isNull(items.completedAt),
      ),
    )
    .orderBy(asc(items.position), asc(items.id))
    .all();
  const byList = new Map<string, string[]>();
  for (const { projectId, title } of rows) {
    const titles = byList.get(projectId) ?? [];
    if (titles.length < perList) byList.set(projectId, [...titles, title]);
  }
  return byList;
}

/**
 * Items in the user's active lists, in list order, that are open or were
 * finished recently enough to land on `today` in some zone: the 4am start of
 * today is never before midnight UTC the day before, even at UTC+14. The
 * views across lists (Today, No date) narrow this further.
 */
function activeItemsForDay(
  db: Db,
  userId: string,
  today: string,
  ...where: SQL[]
): Item[] {
  return db
    .select({ items })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(
      and(
        hasItemAccess(userId),
        eq(projects.status, "active"),
        or(
          isNull(items.completedAt),
          gte(items.completedAt, Date.parse(`${addDays(today, -1)}T00:00:00Z`)),
        ),
        ...where,
      ),
    )
    .orderBy(asc(items.position), asc(items.id))
    .all()
    .map((row) => row.items);
}

/**
 * What's due now on the Agenda view, across every active list the user can see: items due on or
 * before `today`, or in a span ("this week") that has started, that are open
 * or were finished today, overdue first, then by
 * board order and list order. Archived lists are left out.
 * `timeZone` decides which day a completion fell on, and the default `today`
 * is the current day there (with the 4am turnover).
 */
export function listToday(
  db: Db,
  userId: string,
  opts: { timeZone?: string; today?: string; now?: number } = {},
): { today: string; items: Item[] } {
  const today = opts.today ?? dayOf(opts.now ?? Date.now(), opts.timeZone);
  const boardOrder = new Map(
    listProjects(db, userId)
      .filter((p) => p.status === "active")
      .map((p, i) => [p.id, i]),
  );
  // Open and started (a span, "this week", from its first day), or finished
  // today, whenever it was due.
  const due = activeItemsForDay(
    db,
    userId,
    today,
    or(
      isNotNull(items.completedAt),
      and(isNotNull(items.dueDate), lte(sql`coalesce(${items.dueFrom}, ${items.dueDate})`, today)),
    ) as SQL,
  ).filter((it) => isOnToday(it, today, opts.timeZone));
  // Stable sort: due date, then the list's place on the board; ties keep list order.
  due.sort(
    (a, b) =>
      (a.dueDate ?? "").localeCompare(b.dueDate ?? "") ||
      (boardOrder.get(a.projectId) ?? 0) - (boardOrder.get(b.projectId) ?? 0),
  );
  return { today, items: due };
}

/**
 * `rows` by id, with the items above them that the read left out but
 * `userId` sees, such as a parent finished long ago with open work left
 * under it: its sub-items still take their dates, labels and people from it
 * (inheritedParent).
 */
export function withItemsAbove(db: Db, userId: string, rows: Item[]): Map<string, Item> {
  const byId = new Map(rows.map((it) => [it.id, it]));
  for (let level = rows; level.length; ) {
    const missing = [...new Set(level.flatMap((it) => (it.parentId && !byId.has(it.parentId) ? [it.parentId] : [])))];
    level = missing.length
      ? db
          .select({ items })
          .from(items)
          .innerJoin(projects, eq(projects.id, items.projectId))
          .where(and(hasItemAccess(userId), inArray(items.id, missing)))
          .all()
          .map((row) => row.items)
      : [];
    for (const it of level) byId.set(it.id, it);
  }
  return byId;
}

/**
 * The Agenda view's No date section, across every active list the user can see: tasks with no
 * due date that are open (see isOnNoDate; finished today, they're on Today), grouped by
 * list in board order, each list's items in list order (a parent, then its
 * sub-items). Lists with nothing undated are left out, as are archived lists. A sub-item
 * of a dated parent is planned with its parent, so stays out. `timeZone` and
 * `today` work as in listToday.
 */
export function listNoDate(
  db: Db,
  userId: string,
  opts: { timeZone?: string; today?: string; now?: number } = {},
): { today: string; lists: Array<{ project: Project; items: Item[] }> } {
  const today = opts.today ?? dayOf(opts.now ?? Date.now(), opts.timeZone);
  // Dated items too: a sub-item's place here depends on its parent's date.
  const rows = activeItemsForDay(db, userId, today);
  const byId = withItemsAbove(db, userId, rows);
  const undated = rows.filter((it) =>
    isOnNoDate(it, inheritedParent(it, byId)),
  );
  const lists = listProjects(db, userId)
    .filter((p) => p.status === "active")
    .map((project) => ({
      project,
      // Sub-item positions are scoped to their parent, so list each parent
      // followed by its sub-items.
      items: inTreeOrder(undated.filter((it) => it.projectId === project.id)),
    }))
    .filter((l) => l.items.length > 0);
  return { today, lists };
}

function assertStatus(status: string): asserts status is ProjectStatus {
  if (!(PROJECT_STATUSES as readonly string[]).includes(status)) {
    throw new Error(`invalid status: ${status}`);
  }
}

// A nameless project is unusable; reject blank at the boundary (web or MCP)
// and return the trimmed value.
function assertName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("list name cannot be empty");
  return trimmed;
}

/** A prefix someone chose, uppercased, or an error saying what's wrong. */
function checkedPrefix(prefix: string): string {
  const normalized = prefix.trim().toUpperCase();
  const err = validatePrefix(normalized);
  if (err) throw new Error(`invalid prefix: ${err}`);
  return normalized;
}

/**
 * Resolve a base prefix to one unique within the owner's namespace, auto-
 * suffixing on collision (`ENG` → `ENG2`). Scoped to the owner's *own* projects
 * — matching the `(user_id, prefix)` unique index — NOT the access-scoped
 * listProjects: a member may independently own an `ENG` while a shared `ENG` is
 * on their board, and that intentional clash is what the qualified ref
 * (`owner/ENG-42`) disambiguates. This keeps creation from ever hard-failing.
 */
function ensureUniquePrefix(
  db: Db,
  userId: string,
  base: string,
  excludeId?: string,
): string {
  const owned = db
    .select({ id: projects.id, prefix: projects.prefix })
    .from(projects)
    .where(eq(projects.userId, userId))
    .all();
  const taken = new Set(
    owned.filter((p) => p.id !== excludeId).map((p) => p.prefix),
  );
  return dedupePrefix(base, taken);
}

/**
 * A Space `userId` has accepted, or a plain not-found (as spaces.ts says).
 * Only its admins and members add lists to it: a list there is theirs to change.
 */
function joinedSpace(db: Db, userId: string, spaceId: string) {
  const space = db
    .select({ id: spaces.id, name: spaces.name, role: spaceMembers.role })
    .from(spaces)
    .innerJoin(spaceMembers, eq(spaceMembers.spaceId, spaces.id))
    .where(
      and(
        eq(spaces.id, spaceId),
        eq(spaceMembers.userId, userId),
        eq(spaceMembers.status, "accepted"),
      ),
    )
    .get();
  if (!space) throw new Error(`space not found: ${spaceId}`);
  if (space.role !== "admin" && space.role !== "member") {
    throw new Error("only the space's admins and members can add lists to it");
  }
  return { id: space.id, name: space.name };
}

export function createProject(
  db: Db,
  userId: string,
  input: {
    name: string;
    status?: ProjectStatus;
    summary?: string;
    homepageUrl?: string | null;
    icon?: string | null;
    /** False when `icon` is Jev's suggestion rather than someone's choice;
     * defaults to whether an icon was passed. */
    iconChosen?: boolean;
    /** A Space the creator has joined, to share the new list with. */
    spaceId?: string | null;
    /** The item-ID prefix; derived from the name when blank. */
    prefix?: string;
  },
  source: AuditOrigin,
): Project {
  // An agent works only on the lists it has joined (agents.ts), so it owns none.
  assertPerson(db, userId, "make lists");
  const status = input.status ?? "active";
  const space = input.spaceId ? joinedSpace(db, userId, input.spaceId) : null;
  assertStatus(status);
  const position = nextProjectPosition(db, userId);
  const id = nanoid(12);
  const now = Date.now();
  const name = assertName(input.name);
  // A chosen prefix is validated as updateProject validates one, and
  // auto-suffixed on collision like a derived one.
  const prefix = ensureUniquePrefix(
    db,
    userId,
    input.prefix?.trim() ? checkedPrefix(input.prefix) : derivePrefix(name),
  );
  // Optional details, validated the same way updateProject validates them;
  // blank means unset.
  const summary = input.summary?.trim() ?? "";
  const homepageUrl = input.homepageUrl
    ? normalizeHomepageUrl(input.homepageUrl)
    : null;
  const icon = input.icon ? normalizeProjectIcon(input.icon) : null;
  const iconChosen = input.iconChosen ?? input.icon !== undefined;
  db.transaction((tx) => {
    tx.insert(projects)
      .values({
        id,
        userId,
        name,
        status,
        prefix,
        summary,
        summaryUpdatedAt: summary ? now : null,
        homepageUrl,
        icon,
        iconChosen,
        spaceId: space?.id ?? null,
        createdAt: now,
      })
      .run();
    tx.insert(projectPositions).values({ userId, projectId: id, position }).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "list.created",
        projectId: id,
        listName: name,
        space: space ? { spaceId: space.id, name: space.name } : null,
      },
    });
  });
  return getProjectOrThrow(db, userId, id);
}

export function updateProject(
  db: Db,
  userId: string,
  id: string,
  patch: {
    name?: string;
    status?: ProjectStatus;
    summary?: string;
    prefix?: string;
    homepageUrl?: string | null;
    repository?: string | null;
    icon?: string | null;
    /** False when `icon` is Jev's suggestion for the list as it now reads:
     * it never replaces an icon someone chose, including their choice of
     * none. Otherwise (the default) `icon` is someone's choice. */
    iconChosen?: boolean;
    doneClearedAt?: number | null;
  },
  source: AuditOrigin,
): Project {
  const existing = getProject(db, userId, id);
  if (!existing) throw new Error(`list not found: ${id}`);
  requireListAccess(db, userId, id, "edit");
  // getProject authorizes any member; the editable fields below (name, status,
  // summary, homepage) are open to members, but the prefix is owner-only and
  // the repository admin-only.
  const isOwner = existing.userId === userId;

  const next: Partial<Project> = {};
  const changes: ListChanges = {};
  if (patch.name !== undefined) {
    const name = assertName(patch.name);
    if (name !== existing.name) {
      next.name = name;
      changes.name = { from: existing.name, to: name };
    }
  }
  if (patch.prefix !== undefined) {
    const normalized = checkedPrefix(patch.prefix);
    if (normalized !== existing.prefix) {
      // The prefix is the owner's item-ID namespace — owner-only. Reject a
      // member's change loudly rather than letting the write silently no-op.
      if (!isOwner) {
        throw new Error("only the list owner can change the prefix");
      }
      // Auto-suffix on collision rather than reject, matching create. The ref
      // is derived display data, so changing the prefix never renumbers items
      // or touches the nanoid PK — it's a pure display change.
      const unique = ensureUniquePrefix(db, userId, normalized, id);
      next.prefix = unique;
      changes.prefix = { from: existing.prefix, to: unique };
    }
  }
  if (patch.status !== undefined && patch.status !== existing.status) {
    assertStatus(patch.status);
    next.status = patch.status;
    changes.status = { from: existing.status, to: patch.status };
  }
  if (patch.summary !== undefined && patch.summary !== existing.summary) {
    next.summary = patch.summary;
    next.summaryUpdatedAt = Date.now();
    changes.summary = "edited";
  }
  if (patch.homepageUrl !== undefined) {
    const normalized =
      patch.homepageUrl === null
        ? null
        : normalizeHomepageUrl(patch.homepageUrl);
    if (normalized !== existing.homepageUrl) {
      next.homepageUrl = normalized;
      changes.homepage = normalized === null ? "cleared" : existing.homepageUrl ? "edited" : "set";
    }
  }
  if (patch.repository !== undefined) {
    const normalized =
      patch.repository === null ? null : normalizeRepository(patch.repository);
    if (normalized !== existing.repository) {
      // The repository decides where agents started on the list's items
      // work, with that repository's secrets, so it's the admin's call.
      if (!isListAdmin(db, userId, existing)) {
        throw new Error("only the list's admin can change its repository");
      }
      next.repository = normalized;
      changes.repository = { from: existing.repository, to: normalized };
    }
  }
  const chosen = patch.iconChosen !== false;
  if (patch.icon !== undefined && (chosen || !existing.iconChosen)) {
    const normalized =
      patch.icon === null ? null : normalizeProjectIcon(patch.icon);
    if (normalized !== existing.icon) {
      next.icon = normalized;
      changes.icon = normalized === null ? "cleared" : existing.icon ? "changed" : "set";
    }
    if (chosen !== existing.iconChosen) {
      next.iconChosen = chosen;
      // Choosing the icon it already had (Jev's) is still a choice.
      if (normalized === existing.icon) changes.icon = normalized ? "chose" : "chose-none";
    }
  }
  if (
    patch.doneClearedAt !== undefined &&
    patch.doneClearedAt !== existing.doneClearedAt
  ) {
    // A time from the future would keep sending items finished later to Done.
    if (
      patch.doneClearedAt !== null &&
      !(Number.isSafeInteger(patch.doneClearedAt) &&
        patch.doneClearedAt >= 0 &&
        patch.doneClearedAt <= Date.now())
    ) {
      throw new Error("invalid done-cleared time");
    }
    next.doneClearedAt = patch.doneClearedAt;
    // A later time clears; an earlier one is an undo bringing them back.
    changes.done =
      patch.doneClearedAt !== null && patch.doneClearedAt > (existing.doneClearedAt ?? 0)
        ? "cleared"
        : "restored";
  }
  if (Object.keys(next).length === 0) return existing;

  db.transaction((tx) => {
    // Access was authorized by getProject above (and prefix changes are
    // owner-gated), so filter by id alone — matching how item mutations trust
    // their getItem precheck rather than re-scoping the write.
    tx.update(projects).set(next).where(eq(projects.id, id)).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "list.updated", projectId: id, listName: existing.name, changes },
    });
  });
  return getProjectOrThrow(db, userId, id);
}

export function reorderProject(
  db: Db,
  userId: string,
  id: string,
  refRaw: string,
  source: AuditOrigin,
): Project {
  const existing = getProject(db, userId, id);
  if (!existing) throw new Error(`list not found: ${id}`);
  const ref = parseProjectRef(refRaw);
  db.transaction((tx) => {
    fillMissingSlots(tx as unknown as Db, userId);
    const others = viewerPositions(tx as unknown as Db, userId).filter(
      (p) => p.id !== id,
    );
    const position = resolvePosition(others, ref);
    // Reordering moves the project only on the acting user's board — update
    // their own position row, never the owner's or another member's.
    tx.update(projectPositions)
      .set({ position })
      .where(
        and(
          eq(projectPositions.userId, userId),
          eq(projectPositions.projectId, id),
        ),
      )
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "list.reordered", projectId: id, listName: existing.name },
    });
  });
  return getProjectOrThrow(db, userId, id);
}

export function deleteProject(
  db: Db,
  userId: string,
  id: string,
  source: AuditOrigin,
): void {
  const existing = getProject(db, userId, id);
  if (!existing) return;
  // Deleting is owner-only. getProject authorizes members too, so reject a
  // member explicitly rather than letting the delete silently no-op while still
  // writing a "deleted project" audit row. (Members leave via removeMember.)
  if (existing.userId !== userId) {
    throw new Error("only the list owner can delete the list");
  }
  db.transaction((tx) => {
    // Read before the delete takes their access with it.
    const members = listMemberIds(tx as unknown as Db, id);
    // Smart dates elsewhere that hang off its items, worked out again without them.
    const itemIds = tx.select({ id: items.id }).from(items).where(eq(items.projectId, id)).all().map((r) => r.id);
    const dependents = smartDependents(tx as unknown as Db, itemIds);
    // Its items' screenshots go with them, as deleteItem's do.
    deleteItemScreenshots(tx as unknown as Db, itemIds);
    tx.delete(projects).where(eq(projects.id, id)).run();
    recalibrate(tx as unknown as Db, dependents);
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "list.deleted", projectId: id, listName: existing.name, members },
    });
  });
}
