import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { isEmoji } from "@/lib/projectIcon";
import { hasItemAccess, hasProjectAccess, hasWholeListAccess, requireListAccess } from "./access";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";
import type { ChangeEvent } from "./events";
import { type Label, items, labels, projects } from "./schema";

/**
 * The list's labels. Someone shown only part of the list gets only the
 * labels on items they can see: a label's name can give a hidden item away.
 */
export function listLabels(
  db: Db,
  userId: string,
  projectId: string,
): Label[] {
  return listLabelsByList(db, userId, [projectId]).get(projectId) ?? [];
}

/** listLabels for each of `projectIds`, in one read: the board's. */
export function listLabelsByList(
  db: Db,
  userId: string,
  projectIds: string[],
): Map<string, Label[]> {
  const byList = new Map(projectIds.map((id) => [id, [] as Label[]]));
  const all = db
    .select({ labels })
    .from(labels)
    .innerJoin(projects, eq(projects.id, labels.projectId))
    .where(and(inArray(labels.projectId, projectIds), hasProjectAccess(userId)))
    .orderBy(asc(labels.name))
    .all()
    .map((row) => row.labels);
  if (all.length === 0) return byList;
  const whole = new Set(
    db
      .select({ id: projects.id })
      .from(projects)
      .where(and(inArray(projects.id, projectIds), hasWholeListAccess(userId)))
      .all()
      .map((p) => p.id),
  );
  // On each list seen in part, the label names on items they can see.
  const partial = [...new Set(all.map((l) => l.projectId))].filter((id) => !whole.has(id));
  const seen = new Map(partial.map((id) => [id, new Set<string>()]));
  if (partial.length > 0) {
    for (const item of db
      .select({ projectId: items.projectId, labels: items.labels })
      .from(items)
      .innerJoin(projects, eq(projects.id, items.projectId))
      .where(and(inArray(items.projectId, partial), hasItemAccess(userId)))
      .all()) {
      for (const name of item.labels) seen.get(item.projectId)?.add(name);
    }
  }
  for (const label of all) {
    if (whole.has(label.projectId) || seen.get(label.projectId)?.has(label.name)) {
      byList.get(label.projectId)?.push(label);
    }
  }
  return byList;
}

/** A label's emoji as someone chose it, or as Jev suggested it (`chosen` false). */
export interface LabelEmoji {
  emoji: string | null;
  chosen: boolean;
}

/** An item's label names: trimmed, blanks dropped, each once, in order. */
export function normalizeLabelNames(names: string[]): string[] {
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))];
}

/** The names among `names` that `projectId` has no label for yet. Callers
 * have already checked access to the project. */
export function newLabelNames(db: Db, projectId: string, names: string[]): string[] {
  const known = new Set(
    db
      .select({ name: labels.name })
      .from(labels)
      .where(eq(labels.projectId, projectId))
      .all()
      .map((l) => l.name),
  );
  return normalizeLabelNames(names).filter((n) => !known.has(n));
}

/** `emoji` keyed by label names as they're stored: trimmed. */
export function normalizeLabelEmoji(
  emoji: Record<string, LabelEmoji> = {},
): Record<string, LabelEmoji> {
  return Object.fromEntries(Object.entries(emoji).map(([name, e]) => [name.trim(), e]));
}

/** A label's emoji for storage: blank is none; anything else must be one emoji. */
function normalizeEmoji(raw: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (!isEmoji(trimmed)) throw new Error(`not an emoji: ${trimmed}`);
  return trimmed;
}

/**
 * Insert the labels that are missing. Low-level helper used by
 * addItem/updateItem to register labels typed inline, each with its emoji
 * from `emoji` (by name), if any. Intentionally NOT
 * audited on its own: the parent item create/update is the meaningful logged
 * event; auto-created labels would just be noise. Explicit `addLabel` is
 * audited.
 *
 * No userId param: callers (addItem/updateItem) have already verified
 * project access before reaching here.
 */
export function ensureLabels(
  db: Db,
  projectId: string,
  names: string[],
  given: Record<string, LabelEmoji> = {},
): void {
  const emoji = normalizeLabelEmoji(given);
  for (const name of names) {
    const existing = db
      .select({ id: labels.id })
      .from(labels)
      .where(and(eq(labels.projectId, projectId), eq(labels.name, name)))
      .get();
    if (existing) continue;
    // audit-exempt: an inline label is noise; the item create or update
    // that adds it is the logged event (see above).
    db.insert(labels)
      .values({
        id: nanoid(12),
        projectId,
        name,
        emoji: normalizeEmoji(emoji[name]?.emoji ?? null),
        emojiChosen: emoji[name]?.chosen ?? false,
      })
      .run();
  }
}

/**
 * Add a label to a list, idempotently. `emoji` is someone's choice unless
 * `emojiChosen` is false (Jev's suggestion for the name); null is no emoji.
 */
export function addLabel(
  db: Db,
  userId: string,
  projectId: string,
  input: { name: string; emoji?: string | null; emojiChosen?: boolean },
  source: AuditOrigin,
): Label {
  const name = input.name.trim();
  if (!name) throw new Error("label name required");
  const accessibleProject = db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), hasProjectAccess(userId)))
    .get();
  if (!accessibleProject) throw new Error(`list not found: ${projectId}`);
  requireListAccess(db, userId, projectId, "edit");

  const existing = db
    .select()
    .from(labels)
    .where(and(eq(labels.projectId, projectId), eq(labels.name, name)))
    .get();
  if (existing) return existing;

  const label: Label = {
    id: nanoid(12),
    projectId,
    name,
    emoji: normalizeEmoji(input.emoji ?? null),
    emojiChosen: input.emoji !== undefined && input.emojiChosen !== false,
    archivedAt: null,
  };
  db.transaction((tx) => {
    tx.insert(labels).values(label).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "label.created", projectId, labelId: label.id, name, emoji: label.emoji },
    });
  });
  return label;
}

export function getLabel(db: Db, userId: string, id: string): Label | undefined {
  return db
    .select({ labels })
    .from(labels)
    .innerJoin(projects, eq(projects.id, labels.projectId))
    .where(and(eq(labels.id, id), hasProjectAccess(userId)))
    .get()?.labels;
}

/**
 * Rename a label or change its emoji. A rename carries over to every item
 * with the label. `emoji` is someone's choice unless `emojiChosen` is false,
 * when it's Jev's suggestion for the (new) name: that never replaces an
 * emoji someone chose, including their choice of none. An archived label
 * stays on the items that have it, but isn't offered for new ones.
 */
export function updateLabel(
  db: Db,
  userId: string,
  id: string,
  patch: { name?: string; emoji?: string | null; emojiChosen?: boolean; archived?: boolean },
  source: AuditOrigin,
): Label {
  const existing = getLabel(db, userId, id);
  if (!existing) throw new Error(`label not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");

  const next: Partial<Label> = {};
  const changes: Extract<ChangeEvent, { type: "label.updated" }>["changes"] = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new Error("label name required");
    if (name !== existing.name) {
      const clash = db
        .select({ id: labels.id })
        .from(labels)
        .where(and(eq(labels.projectId, existing.projectId), eq(labels.name, name)))
        .get();
      if (clash) throw new Error(`there's already a label called "${name}"`);
      next.name = name;
      changes.name = { from: existing.name, to: name };
    }
  }
  const chosen = patch.emojiChosen !== false;
  if (patch.emoji !== undefined && (chosen || !existing.emojiChosen)) {
    const emoji = normalizeEmoji(patch.emoji);
    if (emoji !== existing.emoji) {
      next.emoji = emoji;
      changes.emoji = { to: emoji };
    }
    if (chosen !== existing.emojiChosen) {
      next.emojiChosen = chosen;
      // Choosing the emoji it already had (Jev's) is still a choice.
      if (emoji === existing.emoji) changes.emoji = { to: emoji, kept: true };
    }
  }
  if (patch.archived !== undefined && patch.archived !== (existing.archivedAt !== null)) {
    next.archivedAt = patch.archived ? Date.now() : null;
    changes.archived = patch.archived;
  }
  if (Object.keys(next).length === 0) return existing;

  const renamed = next.name;
  db.transaction((tx) => {
    tx.update(labels).set(next).where(eq(labels.id, id)).run();
    if (renamed) {
      const tagged = tx
        .select({ id: items.id, labels: items.labels })
        .from(items)
        .where(eq(items.projectId, existing.projectId))
        .all()
        .filter((it) => it.labels.includes(existing.name));
      for (const it of tagged) {
        tx.update(items)
          .set({
            labels: normalizeLabelNames(
              it.labels.map((l) => (l === existing.name ? renamed : l)),
            ),
          })
          .where(eq(items.id, it.id))
          .run();
      }
    }
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "label.updated",
        projectId: existing.projectId,
        labelId: id,
        name: existing.name,
        changes,
      },
    });
  });
  return { ...existing, ...next };
}

/** An item a label is on, as the person deciding about the label sees it. */
export interface LabelUsageItem {
  id: string;
  number: number;
  title: string;
  completedAt: number | null;
}

/**
 * Which items a label is on: open ones, then done ones (newest first), and
 * a token naming exactly that, which deleteLabel needs, so a delete only
 * goes ahead on the items the person was shown.
 */
export interface LabelUsage {
  active: LabelUsageItem[];
  done: LabelUsageItem[];
  token: string;
}

/** Every label on a list with its usage, by label id. */
export function listLabelUsage(
  db: Db,
  userId: string,
  projectId: string,
): Record<string, LabelUsage> {
  const all = listLabels(db, userId, projectId);
  if (all.length === 0) return {};
  const rows = db
    .select({
      id: items.id,
      number: items.number,
      title: items.title,
      completedAt: items.completedAt,
      labels: items.labels,
    })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    // Only the items they can see: shown part of the list, the rest isn't counted.
    .where(and(eq(items.projectId, projectId), hasItemAccess(userId)))
    .orderBy(desc(items.completedAt), asc(items.number))
    .all();
  return Object.fromEntries(
    all.map((label) => {
      const on = rows
        .filter((r) => r.labels.includes(label.name))
        .map(({ id, number, title, completedAt }) => ({ id, number, title, completedAt }));
      const active = on.filter((it) => it.completedAt === null);
      const done = on.filter((it) => it.completedAt !== null);
      const token = createHash("sha256")
        .update(JSON.stringify({ userId, id: label.id, name: label.name, on: on.map((it) => it.id) }))
        .digest("hex")
        .slice(0, 16);
      return [label.id, { active, done, token }];
    }),
  );
}

export function labelUsage(db: Db, userId: string, id: string): LabelUsage | undefined {
  const label = getLabel(db, userId, id);
  return label && listLabelUsage(db, userId, label.projectId)[id];
}

/**
 * Delete a label from its list, taking it off every item that has it. Needs
 * the token from its usage, and is refused if the items it's on have
 * changed since.
 */
export function deleteLabel(
  db: Db,
  userId: string,
  id: string,
  token: string,
  source: AuditOrigin,
): void {
  const existing = getLabel(db, userId, id);
  if (!existing) throw new Error(`label not found: ${id}`);
  requireListAccess(db, userId, existing.projectId, "edit");
  if (labelUsage(db, userId, id)?.token !== token) {
    throw new Error("the label's items have changed since you looked: check its usage again");
  }
  db.transaction((tx) => {
    tx.delete(labels).where(eq(labels.id, id)).run();
    const tagged = tx
      .select({ id: items.id, labels: items.labels })
      .from(items)
      .where(eq(items.projectId, existing.projectId))
      .all()
      .filter((it) => it.labels.includes(existing.name));
    for (const it of tagged) {
      tx.update(items)
        .set({ labels: it.labels.filter((l) => l !== existing.name) })
        .where(eq(items.id, it.id))
        .run();
    }
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "label.deleted",
        projectId: existing.projectId,
        labelId: id,
        name: existing.name,
        emoji: existing.emoji,
      },
    });
  });
}
