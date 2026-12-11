import { type BoardAgentSession, listAllAgentSessions } from "./agentSessions";
import { type AttachmentView, listAttachments } from "./attachments";
import { countCommentsByItem } from "./comments";
import type { Db } from "./db";
import { listFollowedItemIds } from "./follows";
import type { Saved } from "./items";
import { listAllPrLinks } from "./prLinks";
import type { Item, ItemPrLink } from "./schema";
import { type ItemSource, listItemSources } from "./sources";

/**
 * An item as the board shows it: with its PR links, how many comments it
 * has, its agents (open sessions, plus the latest finished) and whether the
 * viewer follows it. Each comes with its item wherever the board gets one,
 * the page, a read or a save's rows, so the board never holds an item
 * without them, nor them for items it doesn't hold.
 */
export type BoardItem = Item & {
  prLinks: ItemPrLink[];
  commentCount: number;
  agentSessions: BoardAgentSession[];
  followed: boolean;
  /** The photo or screenshot it was added from, for its dialog to show. */
  source: ItemSource | null;
  /** Images attached to it, oldest first. */
  attachments: AttachmentView[];
};

/** `Saved` with the board's items: what a save or a live update hands it. */
export type BoardSaved = Omit<Saved, "items"> & { items: BoardItem[] };

const READ_AT_ONCE = 5000;

/**
 * Gives each of `items` its extras, reading them for all of them at once
 * (six reads, however many items), in the order given.
 */
export function toBoardItems(db: Db, userId: string, items: Item[]): BoardItem[] {
  // SQLite binds at most 32,766 values a query, and the follows read binds
  // each id twice: a board bigger than that reads in parts.
  if (items.length > READ_AT_ONCE) {
    const rest = toBoardItems(db, userId, items.slice(READ_AT_ONCE));
    return [...toBoardItems(db, userId, items.slice(0, READ_AT_ONCE)), ...rest];
  }
  const ids = items.map((i) => i.id);
  const prLinks = Map.groupBy(listAllPrLinks(db, userId, ids), (l) => l.itemId);
  const sessions = Map.groupBy(listAllAgentSessions(db, userId, ids), (s) => s.itemId);
  const comments = countCommentsByItem(db, userId, ids);
  const followed = new Set(listFollowedItemIds(db, userId, ids));
  const sources = listItemSources(db, userId, ids);
  // Only the items the viewer already has, so no access check of its own.
  const images = listAttachments(db, ids);
  return items.map((item) => ({
    ...item,
    prLinks: prLinks.get(item.id) ?? [],
    commentCount: comments[item.id] ?? 0,
    agentSessions: sessions.get(item.id) ?? [],
    followed: followed.has(item.id),
    source: sources.get(item.id) ?? null,
    attachments: images.get(item.id) ?? [],
  }));
}

/** A save's or a live update's rows, as the board's items. */
export function toBoardSaved(db: Db, userId: string, saved: Saved): BoardSaved {
  return { ...saved, items: toBoardItems(db, userId, saved.items) };
}
