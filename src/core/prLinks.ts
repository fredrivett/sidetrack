import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import { canEditProject, hasItemAccess, requireListAccess } from "./access";
import { type AuditOrigin, recordAudit } from "./audit";
import { announceChange } from "./changes";
import type { Db } from "./db";
import { getItem } from "./items";
import {
  type ItemPrLink,
  items,
  itemPrLinks,
  type PrState,
  projects,
} from "./schema";

// PR links are accessed transitively through their item → project. Reads join
// items+projects and filter via hasProjectAccess so a user only ever sees links
// on items in projects they have access to; writes verify item access via
// getItem() first.

const GITHUB_PR_PATH = /^\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:\/.*)?$/;

/**
 * Accept only github.com pull request URLs and return them in canonical
 * `https://github.com/<owner>/<repo>/pull/<n>` form. Strips trailing
 * sub-paths (e.g. /files), query strings, and fragments, and lowercases
 * owner/repo (GitHub treats them case-insensitively, so case-variant URLs
 * for the same PR must collapse to one link). Throws on anything else so
 * unsafe schemes (javascript:, data:, etc.) can never be persisted.
 */
export function canonicalizePrUrl(raw: string): string {
  const input = raw.trim();
  if (!input) throw new Error("pr_url is required");
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error(`pr_url is not a valid URL: ${input}`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`pr_url must use https (got ${url.protocol})`);
  }
  const host = url.host.toLowerCase().replace(/^www\./, "");
  if (host !== "github.com") {
    throw new Error(`pr_url must be a github.com URL (got ${url.host})`);
  }
  const m = url.pathname.match(GITHUB_PR_PATH);
  if (!m) {
    throw new Error(
      `pr_url must look like https://github.com/<owner>/<repo>/pull/<n>`,
    );
  }
  const [, owner, repo, number] = m;
  return `https://github.com/${owner.toLowerCase()}/${repo.toLowerCase()}/pull/${number}`;
}

/** The PR links on items the user can see, oldest first; with `itemIds`, on those only. */
export function listAllPrLinks(db: Db, userId: string, itemIds?: string[]): ItemPrLink[] {
  return db
    .select({ itemPrLinks })
    .from(itemPrLinks)
    .innerJoin(items, eq(items.id, itemPrLinks.itemId))
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(and(hasItemAccess(userId), itemIds && inArray(itemPrLinks.itemId, itemIds)))
    .orderBy(asc(itemPrLinks.createdAt))
    .all()
    .map((row) => row.itemPrLinks);
}

export function listPrLinksForItem(
  db: Db,
  userId: string,
  itemId: string,
): ItemPrLink[] {
  return db
    .select({ itemPrLinks })
    .from(itemPrLinks)
    .innerJoin(items, eq(items.id, itemPrLinks.itemId))
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(and(eq(itemPrLinks.itemId, itemId), hasItemAccess(userId)))
    .orderBy(asc(itemPrLinks.createdAt))
    .all()
    .map((row) => row.itemPrLinks);
}

export function listItemsForPr(
  db: Db,
  userId: string,
  prUrl: string,
): ItemPrLink[] {
  return db
    .select({ itemPrLinks })
    .from(itemPrLinks)
    .innerJoin(items, eq(items.id, itemPrLinks.itemId))
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(and(eq(itemPrLinks.prUrl, prUrl), hasItemAccess(userId)))
    .all()
    .map((row) => row.itemPrLinks);
}

/**
 * The GitHub repositories (`owner/repo`, lowercase) of the PRs linked to items
 * the user can see, sorted. Stored links are canonical, so each repo appears
 * once however its PRs' URLs were first written.
 */
export function listLinkedRepos(db: Db, userId: string): string[] {
  const repos = new Set(
    listAllPrLinks(db, userId).map((l) =>
      new URL(l.prUrl).pathname.split("/").slice(1, 3).join("/"),
    ),
  );
  return [...repos].sort();
}

/**
 * For each list the user can open that has no repository yet, the repository
 * most of its items' linked PRs are in (counting each PR once), as a
 * suggestion for its admin. Ties go to the alphabetically first. Lists with
 * no linked PRs are left out.
 */
export function suggestedRepositories(db: Db, userId: string): Record<string, string> {
  const rows = db
    .selectDistinct({ projectId: items.projectId, prUrl: itemPrLinks.prUrl })
    .from(itemPrLinks)
    .innerJoin(items, eq(items.id, itemPrLinks.itemId))
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(and(isNull(projects.repository), hasItemAccess(userId)))
    .all();
  const counts = new Map<string, Map<string, number>>();
  for (const { projectId, prUrl } of rows) {
    const repo = new URL(prUrl).pathname.split("/").slice(1, 3).join("/");
    const byRepo = counts.get(projectId) ?? new Map<string, number>();
    byRepo.set(repo, (byRepo.get(repo) ?? 0) + 1);
    counts.set(projectId, byRepo);
  }
  const suggestions: Record<string, string> = {};
  for (const [projectId, byRepo] of counts) {
    suggestions[projectId] = [...byRepo].sort(
      ([a, n], [b, m]) => m - n || a.localeCompare(b),
    )[0][0];
  }
  return suggestions;
}

/**
 * Idempotent: if the (item, pr_url) pair already exists, returns the existing
 * row and does NOT write a duplicate audit entry.
 */
export function linkItemToPr(
  db: Db,
  userId: string,
  itemId: string,
  prUrlRaw: string,
  source: AuditOrigin,
): ItemPrLink {
  const item = getItem(db, userId, itemId);
  if (!item) throw new Error(`item not found: ${itemId}`);
  requireListAccess(db, userId, item.projectId, "edit");
  const prUrl = canonicalizePrUrl(prUrlRaw);

  const existing = db
    .select()
    .from(itemPrLinks)
    .where(and(eq(itemPrLinks.itemId, itemId), eq(itemPrLinks.prUrl, prUrl)))
    .get();
  if (existing) return existing;

  const id = nanoid(12);
  db.transaction((tx) => {
    tx.insert(itemPrLinks)
      .values({
        id,
        itemId,
        prUrl,
        linkedBySource: typeof source === "string" ? source : source.source,
        // A PR the webhook already reported on keeps its state for new links.
        prState: listItemsForPr(db, userId, prUrl).find((l) => l.prState)?.prState ?? null,
      })
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.pr.linked",
        projectId: item.projectId,
        itemId,
        title: item.title,
        prUrl,
      },
    });
  });

  const created = db
    .select()
    .from(itemPrLinks)
    .where(eq(itemPrLinks.id, id))
    .get();
  // Guaranteed to exist — we just inserted it in the committed transaction.
  // A miss means an invariant broke, so fail loudly rather than return undefined.
  if (!created) throw new Error(`pr link not found after insert: ${id}`);
  return created;
}

/** No-op (no audit) if the link doesn't exist. */
export function unlinkItemFromPr(
  db: Db,
  userId: string,
  itemId: string,
  prUrlRaw: string,
  source: AuditOrigin,
): void {
  const item = getItem(db, userId, itemId);
  if (!item) throw new Error(`item not found: ${itemId}`);
  requireListAccess(db, userId, item.projectId, "edit");
  const prUrl = canonicalizePrUrl(prUrlRaw);

  const existing = db
    .select()
    .from(itemPrLinks)
    .where(and(eq(itemPrLinks.itemId, itemId), eq(itemPrLinks.prUrl, prUrl)))
    .get();
  if (!existing) return;

  db.transaction((tx) => {
    tx.delete(itemPrLinks)
      .where(and(eq(itemPrLinks.itemId, itemId), eq(itemPrLinks.prUrl, prUrl)))
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.pr.unlinked",
        projectId: item.projectId,
        itemId,
        title: item.title,
        prUrl,
      },
    });
  });
}

/**
 * Record a PR's state, as GitHub reports it, on every link to it on a list
 * the user can edit: a viewer's webhook doesn't change what the list's
 * people see. Called for each webhook delivery about the PR.
 */
export function setPrState(db: Db, userId: string, prUrlRaw: string, state: PrState): void {
  const links = db
    .select({ itemPrLinks })
    .from(itemPrLinks)
    .innerJoin(items, eq(items.id, itemPrLinks.itemId))
    .innerJoin(projects, eq(projects.id, items.projectId))
    .where(
      and(eq(itemPrLinks.prUrl, canonicalizePrUrl(prUrlRaw)), canEditProject(userId)),
    )
    .all()
    .map((row) => row.itemPrLinks)
    .filter((l) => l.prState !== state);
  if (links.length === 0) return;
  // audit-exempt: mirrors the PR's state on GitHub, not a change made in
  // Sidetrack; the links and completions a delivery makes are audited.
  db.update(itemPrLinks)
    .set({ prState: state })
    .where(inArray(itemPrLinks.id, links.map((l) => l.id)))
    .run();
  // Not audited, so announce it here: the PR badge shows on the board.
  const linked = db
    .selectDistinct({ id: items.id, projectId: items.projectId })
    .from(items)
    .where(inArray(items.id, links.map((l) => l.itemId)))
    .all();
  for (const { id, projectId } of linked) announceChange({ actor: userId, projectId, itemId: id });
}
