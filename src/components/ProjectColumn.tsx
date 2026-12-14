"use client";

import { nestTargetsFor } from "@/lib/itemTree";
import { Check, ChevronRight, ChevronsDownUp, ChevronsUpDown, Eye, MessageSquare, Plus } from "lucide-react";
import { memo, type ReactNode, useState } from "react";
import { updateProjectAction } from "@/app/actions";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import { whoseWords } from "@/lib/roles";
import { sameContent } from "@/lib/same-content";
import type { SpaceView } from "@/core/spaces";
import { filtersByDue, type ItemFilters, matchesFilters, shownInGroups } from "@/lib/filters";
import { nestItems } from "@/lib/itemTree";
import { isLaterGroup } from "@/lib/time";
import type { ProjectView } from "./Kanban";
import { EditableText } from "./EditableText";
import { ItemDetailDialog } from "./ItemDetailDialog";
import { Deferred } from "./Deferred";
import { DraggableColumnCard } from "./ListDrag";
import { DraggableItemList, isHiddenParent, type ItemGroup, ItemGroupView, withHiddenParents } from "./ItemList";
import { Fold } from "./ui/fold";
import { ProjectDetailDialog } from "./ProjectDetailDialog";
import { ProjectIconPicker, useListIcon } from "./ProjectIconPicker";
import { listMenuKey, ProjectContextMenu, ProjectMenu } from "./ProjectMenu";
import { StatusBadge } from "./StatusBadge";
import { SummaryBlock } from "./SummaryBlock";
import { useCollapsedItems } from "./use-collapsed-items";
import { useLabelDay, useListBounds, useToday } from "./use-day-start";
import { readStored, useStoredState } from "./use-stored-state";
import { useItemDetailDialog } from "./use-item-detail-dialog";
import { LingeringContext, useLingering } from "./use-lingering";
import { runAction } from "./run-action";
import { ListSaveContext, useNewListSave } from "./use-list-saves";

/**
 * One list's column. Memoized on what it shows, so a change to one list (a
 * tick, a saved row, an item added) re-renders that column alone, not every
 * list on the board, though each refresh sends the board's data again as new
 * objects.
 */
export const ProjectColumn = memo(function ProjectColumn({
  project,
  viewerId,
  items,
  parentTitles,
  assignees,
  prevId,
  nextId,
  firstId,
  lastId,
  onShowActivity,
  onAddItem,
  onShare,
  spaces,
  filters,
  aiEnabled,
  draggable,
  held,
  eager,
}: {
  project: ProjectView;
  viewerId: string;
  items: BoardItem[];
  /** Titles of items, not the viewer's to see, holding sub-items they do (hiddenParentTitles). */
  parentTitles: Record<string, string>;
  assignees: AssigneeView[];
  prevId: string | null;
  nextId: string | null;
  firstId: string;
  lastId: string;
  onShowActivity: (projectId: string) => void;
  onAddItem: (projectId: string) => void;
  onShare: (projectId: string, projectName: string) => void;
  spaces: SpaceView[];
  filters: ItemFilters;
  aiEnabled: boolean;
  /** Dragged by its header to move it on the board (ListDragging). */
  draggable: boolean;
  /** Dragged somewhere, until its move is confirmed and saved. */
  held: boolean;
  /** Among the board's first lists, so its items render as the board comes up (Deferred). */
  eager: boolean;
}) {
  // Items arrive in list order, flat. Group sub-items under their parent; the
  // split below is by the top-level item, and its checklist goes with it.
  // Open items and items finished today share the list (today's crossed out,
  // in place); anything finished earlier this week goes to Done, newest
  // first, and older ones leave the board. Before the browser knows its day,
  // the split uses the server's guess at it (useListBounds). The viewer's
  // filters can send today's to Done straight away, and leave Done out.
  const { dayStart, weekStart } = useListBounds();
  // A list in one of the viewer's Spaces sits on that Space's tray, which
  // already says who shares it, so it drops the "Shared" badge.
  const inSpace = spaces.some((s) => s.id === project.spaceId);
  const today = useToday();
  // "Tidy done items" in the list's menu moves today's early too.
  const doneBefore = Math.max(dayStart, project.doneClearedAt ?? -Infinity);
  // Someone else's item holding sub-items the viewer sees shows by its title alone.
  const groups = nestItems(withHiddenParents(items, parentTitles));
  // Open work anywhere under a finished item keeps it in the list, as when
  // "Just this item" finished it on an earlier day: it stays until that's done.
  const openWithin = (g: (typeof groups)[number]): boolean => g.completedAt === null || g.children.some(openWithin);
  const inList = groups.filter(
    (i) =>
      openWithin(i) || (filters.doneToday && i.completedAt !== null && i.completedAt >= doneBefore),
  );
  // What's not for now folds away under Later at the foot of the list:
  // Someday, and anything due to start after next week (isLaterGroup), the
  // soonest first, then Someday in list order. It rises back into the list
  // by itself as its day comes near. Before the browser knows its day, the
  // split uses the server's guess (useLabelDay), so rows don't jump on load.
  const { today: splitDay } = useLabelDay();
  const laterKey = (g: (typeof groups)[number]) =>
    g.completedAt === null && (splitDay ? isLaterGroup(g, splitDay) : g.somedayAt !== null)
      ? `later ${g.dueFrom ?? g.dueDate ?? "\uffff"}`
      : "list";
  // The rows the filters leave, kept as ids so the list still knows every
  // item's real place and checklist: a drag lands among the rows on view, and
  // an item with hidden sub-items still can't become one.
  const matching = shownInGroups(
    inList,
    (i, parent) =>
      (filters.doneToday || i.completedAt === null) &&
      !isHiddenParent(i) && matchesFilters(i, parent, filters, today),
  );
  // Where each shown row goes: in the list, or where in Later. An item the
  // viewer's change moves there, or takes out of the filters, stays where
  // it was until they move on from it.
  // A sub-item goes where its group does, so changing it holds the group.
  const groupOf = new Map(inList.flatMap((g) => [g, ...g.children].map((i) => [i.id, g])));
  const { displayed, lingering } = useLingering(
    new Map(
      [...matching].map((id) => {
        const g = groupOf.get(id);
        return [id, g ? laterKey(g) : "list"];
      }),
    ),
    (id) => items.find((i) => i.id === id)?.parentId,
  );
  const shownInList = new Set(displayed.keys());
  const placeOf = (g: (typeof groups)[number]) => displayed.get(g.id) ?? laterKey(g);
  const later = inList
    .filter((g) => placeOf(g) !== "list")
    .sort((a, b) => placeOf(a).localeCompare(placeOf(b)));
  const listed = later.length ? inList.filter((g) => !later.includes(g)) : inList;
  const [laterOpen, setLaterOpen] = useStoredState(`later-open:${project.id}`, false);
  const done = filters.doneThisWeek
    ? groups
        .filter(
          (i) =>
            i.completedAt !== null && !inList.includes(i) && i.completedAt >= weekStart,
        )
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
    : [];
  // Done this week's rows linger the same way.
  const doneLingering = useLingering(
    new Map(
      [...shownInGroups(done, (i, parent) => !isHiddenParent(i) && matchesFilters(i, parent, filters, today))].map(
        (id) => [id, true],
      ),
    ),
    (id) => items.find((i) => i.id === id)?.parentId,
  );
  const shownDone = new Set(doneLingering.displayed.keys());
  const doneShown = done.filter((g) => shownDone.has(g.id));
  // The header's badge swaps the list for these, and shows only for more than
  // one. Derived, so the list comes back by itself when they drop to one.
  const [showDoneChoice, setShowDone] = useState(false);
  // Cancelled items are listed behind the badge, to find and reopen, but
  // aren't counted as done.
  const doneCount = doneShown.filter((g) => !g.cancelled).length;
  const cancelledCount = doneShown.length - doneCount;
  const hasDoneBadge = doneShown.length > 1;
  const showDone = showDoneChoice && hasDoneBadge;
  // Set by the first click, so the swap animates but the board's first
  // render doesn't.
  const [swapped, setSwapped] = useState(false);
  // Due filters wait for the browser's day (see matchesFilters), so the list
  // doesn't say nothing matches before it knows.
  const waiting = today === null && filtersByDue(filters);

  // Lives above the list/done split so it survives an item moving between
  // the list and Done this week when it's reopened or the day turns
  // over — see the hook for the live-lookup / closing-snapshot details.
  const detail = useItemDetailDialog(items);
  // The column re-renders with fresh server props on every edit. It unmounts
  // when the list is deleted, left, archived, restored or moved to another
  // Space's tray, which closes it; plain open-state is enough — no
  // live-lookup/closing-snapshot dance like the item dialog needs.
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Parents in the list whose sub-items are hidden. Kept here, not in
  // DraggableItemList, so the header's button can collapse or expand them all
  // at once; it shows only while the list has a parent with sub-items on view.
  const { collapsed: collapsedItems, setCollapsed } = useCollapsedItems(items);
  // Not a stand-in for someone else's item: its folding isn't the viewer's.
  const parents = (laterOpen ? inList : listed)
    .filter((g) => g.children.length > 0 && shownInList.has(g.id) && !isHiddenParent(g))
    .map((g) => g.id);
  const allCollapsed = parents.every((id) => collapsedItems.has(id));
  // The list's held saves (status, order, prefix, icon…) dim the whole column
  // until they land, whichever control started them.
  const listSave = useNewListSave();
  const listIcon = useListIcon(project);

  // The list's menu, from its ⋯ and from right-click on the card.
  const menu = {
    canEdit: project.access === "edit",
    projectId: project.id,
    prevId,
    nextId,
    firstId,
    lastId,
    name: project.name,
    prefix: project.prefix,
    status: project.status,
    isOwner: project.isOwner,
    spaceId: project.spaceId,
    spaces,
    // Tidied away, only what has no open work left in it goes.
    doneInList: inList.filter((g) => !openWithin(g)).length,
    onShowActivity,
    onShowDetails: () => setDetailsOpen(true),
    onAddItem,
    onShare,
    aiEnabled,
  };

  return (
    <LingeringContext value={showDone ? doneLingering.lingering : lingering}>
    <ListSaveContext value={listSave}>
    <DraggableColumnCard
      projectId={project.id}
      // Not while it holds a save, which it's dimmed for.
      draggable={draggable && !held && !listSave.saving}
      data-project-id={project.id}
      aria-busy={listSave.saving || held || undefined}
      style={{ opacity: listSave.saving || held ? 0.7 : 1 }}
      data-menu={listMenuKey(project.id)}
      header={
        <>
          {/* Icon, title row and ⋯ menu are all 32px tall so they line up. */}
          <ProjectIconPicker project={project} listIcon={listIcon} size={24} />
          <div className="min-w-0 flex-1 space-y-1">
            {/* -ml-[7px] cancels the title's border + padding so its text sits
                where it would without the hover box, close to the icon. */}
            <div className="-ml-[7px] flex items-center gap-1">
              {/* The button and the input share height, padding and border, and
                  the input sizes to its text, so editing doesn't shift layout. */}
              <EditableText
                value={project.name}
                onSave={(next) =>
                  runAction(
                    updateProjectAction(project.id, listIcon.rename(next)),
                    `rename “${project.name}”`,
                  )
                }
                onDraftChange={listIcon.onDraftChange}
                required
                readOnly={project.access !== "edit"}
                className="h-8 min-w-0 cursor-text truncate rounded-md border border-transparent px-1.5 text-base font-semibold transition-colors hover:bg-muted"
                inputClassName="field-sizing-content h-8 min-w-0 px-1.5 py-0 text-base font-semibold"
              />
            </div>
            {(project.status !== "active" ||
              (!project.isOwner && !inSpace) ||
              project.access !== "edit") && (
              <div className="flex flex-wrap items-center gap-1.5">
                {project.status !== "active" && (
                  <StatusBadge status={project.status} />
                )}
                {project.access !== "edit" && (
                  <span className="inline-flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap uppercase tracking-wide text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                    {project.access === "comment" ? <MessageSquare className="size-3" /> : <Eye className="size-3" />}
                    {project.access === "comment" ? "Can comment" : "View only"}
                    {/* Whose items, by first name: it's a badge, not a sentence. */}
                    {project.onlyItemsOf &&
                      `, ${whoseWords(`${project.onlyItemsOf.name.split(" ")[0]}’s`, project.onlyItemsOf.within)}`}
                  </span>
                )}
                {!project.isOwner && !inSpace && (
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-sky-700 dark:bg-sky-950 dark:text-sky-400">
                    Shared
                  </span>
                )}
              </div>
            )}
          </div>
          <HeaderSlot show={hasDoneBadge}>
            <button
              type="button"
              aria-pressed={showDone}
              aria-label={`${doneCount} done this week${cancelledCount ? `, ${cancelledCount} cancelled` : ""}`}
              title={showDone ? "Back to the list" : "Done this week"}
              onClick={() => {
                setShowDone(!showDone);
                setSwapped(true);
              }}
              className={`mt-1 flex h-6 shrink-0 items-center gap-0.5 rounded-full px-2 text-xs font-medium tabular-nums transition-colors ${
                showDone
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700"
              }`}
            >
              <Check className="size-3.5" />
              {doneCount}
            </button>
          </HeaderSlot>
          <HeaderSlot show={parents.length > 0 && !showDone}>
            <button
              type="button"
              aria-label={allCollapsed ? "Expand all sub-items" : "Collapse all sub-items"}
              title={allCollapsed ? "Expand all" : "Collapse all"}
              onClick={() =>
                // Only the parents on view, so one in Done keeps its state if
                // it comes back to the list.
                setCollapsed(parents, !allCollapsed)
              }
              className="flex h-8 items-center rounded px-1 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              {allCollapsed ? (
                <ChevronsUpDown className="size-4" />
              ) : (
                <ChevronsDownUp className="size-4" />
              )}
            </button>
          </HeaderSlot>
          {/* 32px between its centre and the ⋯'s, as between the Space
              tray's + and ⋯, so in a tray's last list they line up. */}
          {project.access === "edit" && (
          <button
            type="button"
            aria-label={`Add item to ${project.name}`}
            title="Add item"
            onClick={() => onAddItem(project.id)}
            className="flex h-8 items-center rounded px-1 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <Plus className="size-4" />
          </button>
          )}
          <ProjectMenu {...menu} />
        </>
      }
    >
      {/* Only shown once written; an empty summary is added from the
          details dialog, so it doesn't take up room on every card. */}
      {project.summary.trim() && (
        <SummaryBlock
          projectId={project.id}
          summary={project.summary}
          summaryUpdatedAt={project.summaryUpdatedAt}
        />
      )}

      <Deferred eager={eager} now={() => nearListInView(project.id)}>
      {/* Keyed by what it shows, so each swap mounts it afresh and slides in:
          Done this week from the badge's side, the list back from the other. */}
      <div
        key={showDone ? "done" : "list"}
        className={`space-y-3 pt-1.5 ${
          swapped
            ? `motion-safe:animate-[slide-in_250ms_cubic-bezier(0.2,0.8,0.2,1)] ${
                showDone ? "[--slide-from:16px_0]" : "[--slide-from:-16px_0]"
              }`
            : ""
        }`}
      >
        {showDone ? (
          <section className="space-y-1.5">
            <h3 className="text-xs font-medium text-neutral-500">Done this week</h3>
            {doneShown.map((g) => (
              <ItemGroupView
                key={g.id}
                group={g}
                shown={shownDone}
                prefix={project.refPrefix}
                assignees={assignees}
                viewerId={viewerId}
                onOpenDetail={detail.openDetail}
              />
            ))}
          </section>
        ) : (
          !waiting && <DraggableItemList
            projectId={project.id}
            groups={listed}
            shown={shownInList}
            collapsed={collapsedItems}
            onToggleCollapsed={(id) =>
              setCollapsed([id], !collapsedItems.has(id))
            }
            prefix={project.refPrefix}
            assignees={assignees}
            viewerId={viewerId}
            onOpenDetail={detail.openDetail}
            onAddItem={project.access === "edit" ? () => onAddItem(project.id) : undefined}
          />
        )}
        {!showDone && !waiting && (
          <LaterFold
            projectId={project.id}
            groups={later.filter((g) => shownInList.has(g.id))}
            shown={shownInList}
            open={laterOpen}
            onToggle={() => setLaterOpen(!laterOpen)}
            prefix={project.refPrefix}
            assignees={assignees}
            viewerId={viewerId}
            onOpenDetail={detail.openDetail}
          />
        )}
      </div>
      </Deferred>
      {detail.item && (
        <ItemDetailDialog
          item={detail.item}
          parent={items.find((i) => i.id === detail.item?.parentId) ?? null}
          checklist={items.filter((i) => i.parentId === detail.item?.id)}
          nestTargets={nestTargetsFor(items, detail.item)}
          onOpenItem={detail.goTo}
          history={detail.history}
          prefix={project.refPrefix}
          assignees={assignees}
          viewerId={viewerId}
          open={detail.open}
          onOpenChange={detail.onOpenChange}
        />
      )}

      <ProjectDetailDialog
        project={project}
        isAdmin={
          project.isOwner ||
          spaces.some((s) => s.id === project.spaceId && s.role === "admin")
        }
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
      />
    </DraggableColumnCard>
    {/* Beside the card, not in it, so clicks in the menu don't reach it. */}
    <ProjectContextMenu {...menu} />
    </ListSaveContext>
    </LingeringContext>
  );
}, (prev, next) =>
  (Object.keys({ ...prev, ...next }) as (keyof typeof prev)[]).every((k) =>
    sameContent(prev[k], next[k], 4),
  ),
);

/**
 * The list most in view on the board, kept for this tab so a reload comes
 * back to it. Not in the URL: Next's router isn't told of a replaceState,
 * so after one that changes the search, its next refresh misses, and two in
 * a row reload the whole page (vercel/next.js#98323). Written, not watched,
 * so scrolling re-renders nothing.
 */
export const LIST_IN_VIEW = "list-in-view";

/** How many lists' items render as the board comes up, about a wide screen's worth; the rest come in once it's up (Deferred). */
export const EAGER_LISTS = 4;

/**
 * Whether a list is the one in view or beside it, where the board scrolls
 * back to: it renders as the board comes up too. Read from the board as it
 * mounts, as the server can't, left to right past folded trays (inert).
 */
function nearListInView(id: string) {
  const onScreen = [...document.querySelectorAll<HTMLElement>("[data-project-id]")]
    .filter((el) => !el.closest("[inert]"))
    .map((el) => el.dataset.projectId);
  const at = onScreen.indexOf(listInView() ?? undefined);
  const i = onScreen.indexOf(id);
  return at >= 0 && i >= 0 && Math.abs(i - at) <= EAGER_LISTS / 2;
}
export function listInView(): string | null {
  try {
    const id: unknown = JSON.parse(readStored("session", LIST_IN_VIEW) ?? "null");
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/**
 * The list's Later section: what isn't for now (see isLaterGroup), folded
 * away under a quiet header with its count, and shown only when there's
 * some. Not a drop zone: an item's date decides whether it's here. At the
 * foot of the list, it scrolls into view as it opens (Fold).
 */
function LaterFold({
  projectId,
  groups,
  open,
  onToggle,
  ...row
}: {
  projectId: string;
  groups: ItemGroup[];
  open: boolean;
  onToggle: () => void;
} & Omit<React.ComponentProps<typeof ItemGroupView>, "group">) {
  if (groups.length === 0) return null;
  const bodyId = `later-${projectId}`;
  return (
    <section className="border-t border-neutral-100 pt-2 dark:border-neutral-800">
      <h3 className="text-xs font-medium">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-neutral-500 outline-none hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-neutral-300 dark:text-neutral-400 dark:hover:text-neutral-100 dark:focus-visible:ring-neutral-600"
        >
          <ChevronRight
            className={`size-3.5 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
          Later
          <span className="tabular-nums text-neutral-400 dark:text-neutral-500">{groups.length}</span>
        </button>
      </h3>
      <Fold id={bodyId} open={open} className="space-y-1.5 pt-1.5">
        {groups.map((g) => (
          <ItemGroupView key={g.id} group={g} {...row} />
        ))}
      </Fold>
    </section>
  );
}

/**
 * A header button that folds away rather than popping out: its width eases
 * to nothing, taking the header's gap with it, and it fades. It stays
 * mounted, inert while folded, so the change can animate both ways.
 */
function HeaderSlot({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!show || undefined}
      inert={!show}
      className={`grid shrink-0 transition-[grid-template-columns,margin,opacity] duration-200 ease-out motion-reduce:transition-none ${
        show ? "grid-cols-[1fr] opacity-100" : "-ml-2 grid-cols-[0fr] opacity-0"
      }`}
    >
      <div className="min-w-0 overflow-hidden">{children}</div>
    </div>
  );
}
