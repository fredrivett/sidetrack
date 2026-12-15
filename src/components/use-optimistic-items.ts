"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  addParentItemAction,
  cancelItemAction,
  completeItemAction,
  deleteItemAction,
  setItemParentAction,
  uncompleteItemAction,
} from "@/app/actions";
import type { BoardItem, BoardSaved } from "@/core/boardItems";
import type { SubItemsChoice } from "@/core/items";
import { runAction } from "./run-action";

/**
 * The item changes the board shows ahead of the server (see AGENTS.md, "Saving
 * changes"): ticking, deleting, and nesting or moving out from a menu. Every
 * place that makes one of these changes goes through here, so it looks the
 * same from the row, the dialog, a shortcut or the palette.
 */
export interface ItemChanges {
  /**
   * Ticking an item with open work under it asks first (useOptimisticItems'
   * `asking`): close that too, or just the item.
   */
  setCompleted: (item: BoardItem, done: boolean) => void;
  deleteItem: (item: BoardItem) => void;
  setParent: (item: BoardItem, parentId: string | null) => void;
  /**
   * Held, not shown ahead: the server checks the replacement, so whatever
   * asks (the cancel dialog) waits on it, dimmed, and closes once it lands.
   */
  cancel: (item: BoardItem, opts: CancelOpts) => Promise<boolean>;
  /**
   * Held too: a new item in this one's place, holding it as its first
   * sub-item. The server gives the new item its ref, so whatever asks (the
   * new parent dialog) waits on it. The new parent, or null if it failed.
   */
  addParent: (item: BoardItem, title: string) => Promise<BoardItem | null>;
  /**
   * Answers the question a tick asked (`asking`): close the open work under
   * it too, just the item, or null to leave it as it was.
   */
  answer?: (choice: SubItemsChoice | null) => void;
  /** How many open items are under it, at any depth, as the board shows them now. */
  openUnder: (item: BoardItem) => number;
  /**
   * What finishing it another way, such as done on a past day, does to the
   * open work under it: asked as a tick asks (`asking`), "close" at once
   * when there's none, and null when the person cancels.
   */
  askSubItems: (item: BoardItem) => Promise<SubItemsChoice | null>;
  /**
   * Whether Move out can put the item under `to`, its parent's parent: the
   * top level always, an item only where the viewer sees it, not someone
   * else's they see just the title of.
   */
  canMoveOut: (item: BoardItem, to: string | null) => boolean;
}

/**
 * `replacedBy`: the ref typed, such as "SDT-87". `subItems`: what happens to
 * the open items under it, cancelled with it by default.
 */
export type CancelOpts = { reason?: string | null; replacedBy?: string | null; subItems?: SubItemsChoice };

export type ItemChange =
  | { kind: "complete"; item: BoardItem; done: boolean; at: number; subItems?: SubItemsChoice }
  | { kind: "delete"; item: BoardItem }
  | { kind: "parent"; item: BoardItem; parentId: string | null };

/** Each saves, then hands what it returns to `merge` (useSavedItems). */
const saves = (merge: (saved: unknown) => void) => ({
  complete: (item: BoardItem, done: boolean, subItems: SubItemsChoice = "close") =>
    runAction(
      (done ? completeItemAction(item.id, subItems) : uncompleteItemAction(item.id)).then(merge),
      `${done ? "complete" : "reopen"} “${item.title}”`,
    ),
  cancel: (item: BoardItem, opts: CancelOpts) =>
    runAction(cancelItemAction(item.id, opts).then(merge), `cancel “${item.title}”`),
  addParent: async (item: BoardItem, title: string) => {
    let parent: BoardItem | null = null;
    await runAction(
      addParentItemAction(item.id, title).then((saved) => {
        merge(saved);
        parent = saved.parent;
      }),
      `add a parent for “${item.title}”`,
    );
    return parent;
  },
  delete: (item: BoardItem) => runAction(deleteItemAction(item.id).then(merge), `delete “${item.title}”`),
  parent: (item: BoardItem, parentId: string | null) =>
    runAction(setItemParentAction(item.id, parentId).then(merge), `move “${item.title}”`),
});

/**
 * Outside the board, which holds no items of its own, a change shows once
 * the page next reloads.
 */
const unheld = saves(() => {});
export const ItemChangesContext = createContext<ItemChanges>({
  setCompleted: (item, done) => void unheld.complete(item, done),
  deleteItem: (item) => void unheld.delete(item),
  setParent: (item, parentId) => void unheld.parent(item, parentId),
  cancel: (item, opts) => unheld.cancel(item, opts),
  addParent: (item, title) => unheld.addParent(item, title),
  // Outside the board there are no rows to count: cancelling takes everything under it.
  openUnder: () => 0,
  askSubItems: async () => "close",
  canMoveOut: () => true,
});
export const useItemChanges = () => useContext(ItemChangesContext);

/** What reopening sets, as uncompleteItem does: open, and no longer cancelled. */
const reopened = { completedAt: null, cancelled: false, cancelReason: null, replacedById: null };

/** `list`'s tree around `id`: what's under it, in order, and what's above it, its parent first. */
function treeAround(list: BoardItem[], id: string) {
  const byId = new Map(list.map((i) => [i.id, i]));
  const kids = new Map<string, BoardItem[]>();
  for (const i of list) if (i.parentId) kids.set(i.parentId, [...(kids.get(i.parentId) ?? []), i]);
  const below = (at: string): BoardItem[] => (kids.get(at) ?? []).flatMap((c) => [c, ...below(c.id)]);
  const above: BoardItem[] = [];
  for (let p = byId.get(byId.get(id)?.parentId ?? ""); p; p = p.parentId ? byId.get(p.parentId) : undefined) {
    above.push(p);
  }
  return { below, above };
}

/** The open items under `id` in `list`, at any depth. */
export function openUnder(list: BoardItem[], id: string): BoardItem[] {
  return treeAround(list, id).below(id).filter((i) => i.completedAt === null);
}

/**
 * The same change completeItem / uncompleteItem make on the server
 * (src/core/items.ts): completing an item ticks everything open under it,
 * unless `subItems` says to leave it; an open item above completes once
 * nothing under it is open, each ending its agents' sessions; reopening an item reopens the finished items
 * above it.
 */
function complete(
  list: BoardItem[],
  item: BoardItem,
  done: boolean,
  at: number,
  subItems: SubItemsChoice = "close",
): BoardItem[] {
  const { below, above } = treeAround(list, item.id);
  if (!done) {
    const reopens = new Set([item.id, ...above.filter((a) => a.completedAt !== null).map((a) => a.id)]);
    return list.map((i) => (reopens.has(i.id) ? { ...i, ...reopened } : i));
  }
  const closing = new Set([item.id, ...(subItems === "close" ? openUnder(list, item.id).map((i) => i.id) : [])]);
  for (const a of above) {
    if (a.completedAt !== null) continue;
    if (below(a.id).some((d) => d.completedAt === null && !closing.has(d.id))) break;
    closing.add(a.id);
  }
  // Finished work needs no agent: its open sessions end with it, as on the server.
  return list.map((i) =>
    closing.has(i.id) && (i.id === item.id || i.completedAt === null)
      ? { ...i, completedAt: at, agentSessions: i.agentSessions.map((s) => ({ ...s, finishedAt: s.finishedAt ?? at })) }
      : i,
  );
}

/**
 * The same move setItemParent makes without a position: nesting puts the item
 * last among the parent's sub-items, and moving out puts it straight after its
 * old parent. Nesting an open item reopens the finished items it goes under,
 * except those it was under already.
 * A list is sorted by position across every level, so sub-items and
 * top-level items interleave in it; the board groups them (nestItems), where
 * only each level's own order counts.
 */
function reparent(list: BoardItem[], item: BoardItem, parentId: string | null): BoardItem[] {
  const current = list.find((i) => i.id === item.id);
  if (!current || current.parentId === parentId) return list;
  const reopens = new Set<string>();
  if (parentId !== null && current.completedAt === null) {
    // Not those it was under already: it brings them nothing new.
    const wasUnder = new Set(treeAround(list, current.id).above.map((a) => a.id));
    for (let p = list.find((i) => i.id === parentId); p; p = list.find((i) => i.id === p?.parentId)) {
      if (p.completedAt !== null && !wasUnder.has(p.id)) reopens.add(p.id);
    }
  }
  const rest = list
    .filter((i) => i.id !== item.id)
    .map((i) => (reopens.has(i.id) ? { ...i, ...reopened } : i));
  // Nesting: after the parent's last sub-item (or the parent itself).
  // Moving out: right after the old parent.
  const after = parentId && parentId !== list.find((i) => i.id === current.parentId)?.parentId
    ? rest.findLastIndex((i) => i.id === parentId || i.parentId === parentId)
    : rest.findIndex((i) => i.id === current.parentId);
  const to = after === -1 ? rest.length : after + 1;
  return [...rest.slice(0, to), { ...current, parentId }, ...rest.slice(to)];
}

/** One change applied to a flat list of items (one list's, or any mix). */
export function applyItemChange(list: BoardItem[], change: ItemChange): BoardItem[] {
  return change.kind === "complete"
    ? // The item as it is now in `list`: an earlier change may have moved it.
      complete(list, list.find((i) => i.id === change.item.id) ?? change.item, change.done, change.at, change.subItems)
    : change.kind === "delete"
      ? // Deleting an item deletes everything under it, as on the server.
        (() => {
          const gone = new Set([change.item.id, ...treeAround(list, change.item.id).below(change.item.id).map((i) => i.id)]);
          return list.filter((i) => !gone.has(i.id));
        })()
      : reparent(list, change.item, change.parentId);
}

function applyChange(
  byProject: Record<string, BoardItem[]>,
  change: ItemChange,
): Record<string, BoardItem[]> {
  const { projectId } = change.item;
  const list = byProject[projectId];
  if (!list) return byProject;
  return { ...byProject, [projectId]: applyItemChange(list, change) };
}

/** Rows saves and live updates handed back, by id: null once gone. */
type Rows = Map<string, { row: BoardItem | null; asOf: number }>;

/** Whether an action's result is rows to put in, not a save that refreshed instead. */
export function isSaved(value: unknown): value is BoardSaved {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as BoardSaved).seq === "number" &&
    Array.isArray((value as BoardSaved).items) &&
    Array.isArray((value as BoardSaved).gone)
  );
}

/** `list` with the saved rows in place of its own, and without the gone ones: for a copy of some items, like the Done view's older pages. */
export function applySaved(list: BoardItem[], saved: BoardSaved): BoardItem[] {
  const rows = new Map(saved.items.map((i) => [i.id, i]));
  const gone = new Set(saved.gone);
  // The same list when none of the rows are in it.
  if (!list.some((i) => rows.has(i.id) || gone.has(i.id))) return list;
  return list.flatMap((i) => (gone.has(i.id) ? [] : [rows.get(i.id) ?? i]));
}

/** The server's order, `orderBy(position, id)`: code units, not the locale's. */
function before(a: BoardItem, b: BoardItem) {
  return a.position < b.position || (a.position === b.position && a.id < b.id);
}

/**
 * `byProject` with the rows read after it was rendered (change number
 * `seq`) in place of its own. A row stays where it is unless it moved, or
 * came back from the Done view's older items (which sit after the board's,
 * out of position order); then it, like a new row, goes before the first
 * row it sorts ahead of, which keeps the rest's order. A row not there
 * already joins only as the server would show it: with its checklist, while
 * any of that is open or done since `since` (listItems' completedSince).
 */
function overlay(byProject: Record<string, BoardItem[]>, seq: number, rows: Rows, since: number) {
  const newer = new Map([...rows].filter(([, r]) => r.asOf > seq));
  if (newer.size === 0) return byProject;
  const old = (i: BoardItem) => i.completedAt !== null && i.completedAt < since;
  const out = { ...byProject };
  const placed = new Set<string>();
  for (const [projectId, list] of Object.entries(byProject)) {
    if (!list.some((i) => newer.has(i.id))) continue;
    out[projectId] = list.flatMap((i) => {
      const row = newer.get(i.id)?.row;
      if (row === undefined) return [i];
      if (
        row === null ||
        row.projectId !== projectId ||
        row.position !== i.position ||
        old(row) !== old(i)
      ) {
        return [];
      }
      placed.add(i.id);
      return [row];
    });
  }
  const shown = new Set<string>();
  for (const list of Object.values(out)) for (const i of list) if (!old(i)) shown.add(i.parentId ?? i.id);
  for (const { row } of newer.values()) if (row && !old(row)) shown.add(row.parentId ?? row.id);
  for (const [id, { row }] of newer) {
    if (!row || placed.has(id) || !out[row.projectId] || !shown.has(row.parentId ?? row.id)) continue;
    const list = (out[row.projectId] = [...out[row.projectId]]);
    const at = list.findIndex((i) => before(row, i));
    list.splice(at === -1 ? list.length : at, 0, row);
  }
  return out;
}

/** `next`, with each list that holds the same items as in `prev` kept as `prev`'s array; `prev` when all are. */
function sameLists(prev: Record<string, BoardItem[]>, next: Record<string, BoardItem[]>) {
  let changed = Object.keys(prev).length !== Object.keys(next).length;
  const out: Record<string, BoardItem[]> = {};
  for (const [id, list] of Object.entries(next)) {
    const had = prev[id];
    const same = had !== undefined && had.length === list.length && had.every((i, n) => i === list[n]);
    out[id] = same ? had : list;
    if (!same) changed = true;
  }
  return changed ? out : prev;
}

/**
 * `itemsByProject` with the rows that saves and live updates have handed
 * back since the server rendered it (as of change number `seq`), so a save
 * needn't reload the whole board: an item save returns its rows (`BoardSaved`)
 * and `merge` puts them in. Each row is kept until the server renders one at
 * least as new, and a row only replaces one as old or older, so saves, live
 * updates and refreshes can land in any order. A row brings its own extras
 * (BoardItem), such as whether the viewer now follows it.
 *
 * Call `merge` before the transition that showed the change ahead ends, as
 * the saves here do, so the change is never shown undone in between.
 * Anything that isn't `BoardSaved`, like a save that still refreshes, is ignored.
 *
 * `asOf` and `own` tell LiveUpdates which events the board has shown
 * already: those about rows it holds as new, and those of its own saves.
 */
export function useSavedItems(
  itemsByProject: Record<string, BoardItem[]>,
  seq: number,
  /** The board's done items go back this far (listItems' completedSince). */
  completedSince: number,
) {
  const [rows, setRows] = useState<Rows>(() => new Map());
  const rendered = useRef(seq);
  const held = useRef(rows);
  /** Each save's changes, as (from, to]: those after `from`, up to `to`. */
  const ownSaves = useRef<[number, number][]>([]);
  useEffect(() => {
    rendered.current = seq;
    held.current = rows;
  }, [seq, rows]);
  const merge = useCallback((saved: unknown) => {
    if (!isSaved(saved)) return;
    setRows((had) => {
      // Drop what the server has rendered since.
      const next: Rows = new Map([...had].filter(([, r]) => r.asOf > rendered.current));
      const put = (id: string, row: BoardItem | null) => {
        if ((next.get(id)?.asOf ?? -Infinity) <= saved.seq) next.set(id, { row, asOf: saved.seq });
      };
      for (const row of saved.items) put(row.id, row);
      for (const id of saved.gone) put(id, null);
      return next;
    });
    const { from } = saved;
    if (from !== undefined) {
      ownSaves.current = [...ownSaves.current.filter(([, to]) => to > rendered.current), [from, saved.seq]];
    }
  }, []);
  // Each list keeps its array while it holds the same rows: a list with a
  // row saved earlier would otherwise get a new one on every save anywhere,
  // and re-render (ProjectColumn is memoized on its items).
  const [kept, setKept] = useState(itemsByProject);
  const built = useMemo(
    () => overlay(itemsByProject, seq, rows, completedSince),
    [itemsByProject, seq, rows, completedSince],
  );
  const items = useMemo(() => sameLists(kept, built), [kept, built]);
  if (items !== kept) setKept(items);
  /** The change number the board's copy of `id` is as of: the page's, or a newer row's. */
  const asOf = useCallback(
    (id: string) => Math.max(rendered.current, held.current.get(id)?.asOf ?? -Infinity),
    [],
  );
  /** Whether changes `first` to `last` were all made by this board's own saves. */
  const own = useCallback(
    (first: number, last: number) => ownSaves.current.some(([from, to]) => first > from && last <= to),
    [],
  );
  return { items, merge, asOf, own };
}

/**
 * The board's items with these changes shown ahead of the server: a change
 * shows the moment it's made, everywhere the item appears (its row, a parent's
 * progress, an open dialog), and is held until the saved rows replace it
 * (`merge`, from useSavedItems). If saving fails, the transition ends
 * without them, so the change undoes itself and a toast says so.
 */
export function useOptimisticItems(
  itemsByProject: Record<string, BoardItem[]>,
  merge: (saved: unknown) => void,
) {
  const [optimistic, apply] = useOptimistic(itemsByProject, applyChange);
  // Its own transition, so a change shown ahead doesn't also dim or disable
  // the row the way the row's held saves do.
  const [, start] = useTransition();
  // What a tick reads its open work from: the items as they show now.
  const latest = useRef(optimistic);
  useEffect(() => {
    latest.current = optimistic;
  });
  // A tick waiting on the question of what to do with the open work under it.
  // `then` takes the answer; null when nothing was chosen.
  const [asking, setAsking] = useState<{
    item: BoardItem;
    open: number;
    then: (choice: SubItemsChoice | null) => void;
  } | null>(null);
  const askingRef = useRef(asking);
  const ask = (next: typeof asking) => {
    askingRef.current = next;
    setAsking(next);
  };
  const changes = useMemo<ItemChanges>(() => {
    const save = saves(merge);
    const run = (change: ItemChange, saved: () => Promise<boolean>) =>
      start(async () => {
        apply(change);
        await saved();
      });
    const tick = (item: BoardItem, done: boolean, subItems?: SubItemsChoice) =>
      run({ kind: "complete", item, done, at: Date.now(), subItems }, () => save.complete(item, done, subItems));
    return {
      setCompleted: (item, done) => {
        const open = done ? openUnder(latest.current[item.projectId] ?? [], item.id).length : 0;
        if (open > 0) ask({ item, open, then: (choice) => choice && tick(item, true, choice) });
        else tick(item, done);
      },
      answer: (choice: SubItemsChoice | null) => {
        const was = askingRef.current;
        ask(null);
        was?.then(choice);
      },
      askSubItems: (item) => {
        const open = openUnder(latest.current[item.projectId] ?? [], item.id).length;
        if (open === 0) return Promise.resolve("close");
        return new Promise((resolve) => ask({ item, open, then: resolve }));
      },
      deleteItem: (item) => run({ kind: "delete", item }, () => save.delete(item)),
      setParent: (item, parentId) =>
        run({ kind: "parent", item, parentId }, () => save.parent(item, parentId)),
      cancel: (item, opts) => save.cancel(item, opts),
      addParent: (item, title) => save.addParent(item, title),
      openUnder: (item) => openUnder(latest.current[item.projectId] ?? [], item.id).length,
      canMoveOut: (item, to) => to === null || (latest.current[item.projectId] ?? []).some((i) => i.id === to),
    };
    // `ask` only sets state and a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply, merge]);
  return [optimistic, changes, asking] as const;
}
