"use client";

import { ChevronDown } from "lucide-react";
import {
  type ReactNode,
  useContext,
  useId,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { flushSync } from "react-dom";
import type { Greeting } from "@/core/agendaGreeting";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import { formatItemRef } from "@/lib/itemRef";
import { inheritedParent, nestItems, nestTargetsFor } from "@/lib/itemTree";
import { agendaSection, agendaSections, type AgendaSection, weekday } from "@/lib/time";
import { isYours } from "@/lib/filters";
import { useAgendaSaves } from "./agenda-saves";
import { AgendaGreeting } from "./AgendaGreeting";
import { GetStartedStack } from "./GetStarted";
import { PostStack } from "./PostCard";
import type { GetStarted } from "@/lib/getStarted";
import type { FeedbackAbout } from "./FeedbackDialog";
import { ItemDetailDialog, ItemDetailView } from "./ItemDetailDialog";
import { AllSteps, ChecklistDragContext, type ItemGroup, ItemGroupView, useVirtualRows, VIRTUAL_FROM, withContextParents } from "./ItemList";
import { DayTimeline } from "./DayTimeline";
import type { DayPart } from "@/lib/dayParts";
import { ItemRow, type RowDrag } from "./ItemRow";
import { MoveToTomorrowDialog } from "./MoveToTomorrowDialog";
import type { ProjectView } from "./Kanban";
import { Button } from "./ui/button";
import { Fold } from "./ui/fold";
import { Deferred, DeferringView } from "./Deferred";
import { ProjectIcon } from "./ProjectIcon";
import { runAction } from "./run-action";
import { useToday } from "./use-day-start";
import { useItemDetailDialog } from "./use-item-detail-dialog";
import { LingeringContext, useLingering } from "./use-lingering";
import { SelectedItemContext } from "./useItemShortcuts";
import { SectionLabel } from "@/components/ui/section-label";

/** What the Brief reads of a list. */
type AgendaList = Pick<ProjectView, "id" | "name" | "icon" | "homepageUrl" | "refPrefix">;

const openCount = (rows: BoardItem[]) => rows.filter((i) => i.completedAt === null).length;

/** How many of a list's undated items No date shows until asked for the rest. */
const NO_DATE_SHOWN = 10;
/** About a tall screen's worth of rows: sections below them wait while the Brief comes up. */
const EAGER_ROWS = 20;
const noSubscribe = () => () => {};

/** A top-level row in a Brief section or No date card, and its sub-items' ids. */
type Entry = { id: string; rows: string[]; node: ReactNode };

/**
 * The rows of a section or No date card. A long one renders only those near
 * the Brief's view, as a long list does on the board (useVirtualRows), plus
 * the selected row's, so the up and down keys reach its neighbours; its
 * first and last, which they reach from the sections around it; and the one
 * whose checklist is being dragged, which scrolls the Brief as it goes.
 */
function BriefRows({ entries }: { entries: Entry[] }) {
  const ids = entries.map((e) => e.id);
  const selection = useContext(SelectedItemContext);
  const selected = useSyncExternalStore(
    selection?.subscribe ?? noSubscribe,
    () => {
      const id = selection?.get() ?? null;
      if (id === null || entries.length < VIRTUAL_FROM) return null;
      return entries.find((e) => e.rows.includes(id))?.id ?? null;
    },
    () => null,
  );
  const [dragging, setDragging] = useState<string | null>(null);
  const dragged = dragging && entries.find((e) => e.rows.includes(dragging))?.id;
  const keep = new Set([ids[0], ids.at(-1), dragged].filter((id) => id != null));
  const listEl = useRef<HTMLDivElement>(null);
  const virtual = useVirtualRows(listEl, ids, keep, selected, "[data-brief]");
  return (
    <ChecklistDragContext value={setDragging}>
      {/* flow-root keeps the first row's margin inside, where the rows are
          measured from (as on the board). */}
      <div ref={listEl} data-fold-rows className="flow-root" style={{ paddingBottom: virtual.below }}>
        {virtual.rows.map(({ index, above }) => (
          <div key={ids[index]} ref={virtual.measure} data-index={index} style={{ marginTop: above }}>
            {entries[index].node}
          </div>
        ))}
      </div>
    </ChecklistDragContext>
  );
}

/**
 * What's late, in a faint red card, in the red of an overdue due chip, so it
 * stands apart, that folds away; -mx-2 keeps its rows in line with the
 * others. `id` is its rows', which a heading's button controls.
 */
export function OverdueCard({
  id,
  count,
  collapsed,
  onToggle,
  heading: Heading = "h2",
  children,
}: {
  id: string;
  /** How many of it are still open. */
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  heading?: "h2" | "h3";
  children: ReactNode;
}) {
  return (
    // Its border is opaque, mixed to look as it would at 70% (35% in dark): a
    // see-through one over its see-through background fringes cyan at the
    // rounded corners in Chromium.
    <section className="-mx-2 rounded-2xl border border-[color-mix(in_oklab,var(--color-red-200)_70%,white)] bg-red-50/60 px-2 py-1 dark:border-[color-mix(in_oklab,var(--color-red-900)_35%,var(--color-neutral-950))] dark:bg-red-950/20">
      <Heading className="text-xs font-medium">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-controls={id}
          className="flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left text-red-700 outline-none hover:text-red-800 focus-visible:ring-2 focus-visible:ring-red-300 dark:text-red-400 dark:hover:text-red-300 dark:focus-visible:ring-red-800"
        >
          Overdue
          <span className="tabular-nums text-red-700/60 dark:text-red-400/60">{count}</span>
          <FoldChevron collapsed={collapsed} className="size-3.5" />
        </button>
      </Heading>
      <Fold id={id} open={!collapsed} className="space-y-1.5 pt-0.5">
        {children}
      </Fold>
    </section>
  );
}

function FoldChevron({ collapsed, className }: { collapsed: boolean; className: string }) {
  return (
    <ChevronDown
      aria-hidden="true"
      className={`ml-auto ${className} transition-transform duration-300 ease-out motion-reduce:transition-none ${
        collapsed ? "" : "rotate-180"
      }`}
    />
  );
}

/**
 * One scroll across every active list, from what's late to what has no date:
 * Overdue, Today, Tomorrow, This week (This weekend on a Saturday or
 * Sunday, before Tomorrow), Next week, Later, then No date (see
 * agendaSection, agendaSections). Every open
 * item assigned to the viewer is on it, and on a list nobody else can be
 * assigned on, every unassigned one too (isYours); items finished today
 * stay crossed out in place. Dated sections run by due day, ties keeping
 * board and list order; No date groups its items by list, an undated parent
 * with its undated sub-items under it. Overdue sits in a faint red card the viewer can
 * fold away, which stays folded on every device until they open it again.
 * The header's filters don't apply: it's already only the viewer's, by when
 * it's due, and its greeting reads all of it. A greeting reads the board for the
 * viewer (AgendaGreeting): a sticky column on the left on a wide screen,
 * above the sections on a narrow one.
 */
export function AgendaView({
  projects,
  itemsByProject,
  assigneesByProject,
  viewerId,
  overdueCollapsed: savedCollapsed,
  noDateCollapsed: savedNoDateCollapsed,
  noDateFoldedLists: savedFoldedLists,
  dayPlan = {},
  getStarted,
  greet,
  firstName,
  onFeedback,
  onAddForToday,
  preview,
}: {
  /** Active lists in board order; archived lists stay out. */
  projects: AgendaList[];
  itemsByProject: Record<string, BoardItem[]>;
  assigneesByProject: Record<string, AssigneeView[]>;
  viewerId: string;
  /** Whether the viewer keeps Overdue folded away, as saved on their account. */
  overdueCollapsed: boolean;
  /** Whether the viewer keeps No date folded away, as saved on their account. */
  noDateCollapsed: boolean;
  /** The lists whose cards in No date the viewer keeps folded, as saved on their account. */
  noDateFoldedLists: string[];
  /** Which part of today the viewer put each item in (dayPlans.ts). */
  dayPlan?: Record<string, DayPart>;
  /** Where the viewer is with the Get started steps, shown above the sections. */
  /**
   * The Get started stack above the sections, with the lists the viewer can
   * share; absent in the landing page's preview.
   */
  getStarted?: Omit<React.ComponentProps<typeof GetStartedStack>, "state"> & {
    state: GetStarted;
  };
  /** Whether to greet: not before the viewer's timezone is known. */
  greet: boolean;
  /** The viewer's first name, for the greeting's opening line. */
  firstName: string | null;
  /** Opens the feedback form on the greeting; absent where there's no form. */
  onFeedback?: (about: FeedbackAbout) => void;
  /** The greeting's "+" by the date: New item, due today. */
  onAddForToday?: () => void;
  /**
   * The landing page's preview: this greeting instead of asking for one, and
   * `onOpenItem` instead of an item's dialog, which loads from the server.
   */
  preview?: { greeting: Greeting; onOpenItem: (item: BoardItem) => void };
}) {
  const today = useToday();
  const saves = useAgendaSaves();
  // Folds at once, then saves; a failed save unfolds it again with a toast.
  const [overdueCollapsed, showOverdueCollapsed] = useOptimistic(savedCollapsed);
  const [, start] = useTransition();
  const toggleOverdue = () =>
    start(async () => {
      const next = !overdueCollapsed;
      showOverdueCollapsed(next);
      await runAction(
        saves.setOverdueCollapsed(next),
        next ? "collapse Overdue" : "expand Overdue",
      );
    });
  const overdueId = useId();
  const [noDateCollapsed, showNoDateCollapsed] = useOptimistic(savedNoDateCollapsed);
  const toggleNoDate = () =>
    start(async () => {
      const next = !noDateCollapsed;
      showNoDateCollapsed(next);
      await runAction(
        saves.setNoDateCollapsed(next),
        next ? "collapse No date" : "expand No date",
      );
    });
  const noDateId = useId();
  // The lists whose No date card shows all its items, not only the first
  // NO_DATE_SHOWN: for this visit only.
  const [allShown, setAllShown] = useState<ReadonlySet<string>>(new Set());
  // Each list's card in No date folds on its own, the same way.
  const [foldedLists, showListFolded] = useOptimistic(
    savedFoldedLists,
    (lists: string[], { id, folded }: { id: string; folded: boolean }) =>
      folded ? [...lists.filter((l) => l !== id), id] : lists.filter((l) => l !== id),
  );
  const toggleList = (project: AgendaList) =>
    start(async () => {
      const folded = !foldedLists.includes(project.id);
      showListFolded({ id: project.id, folded });
      await runAction(
        saves.setNoDateListFolded(project.id, folded),
        `${folded ? "collapse" : "expand"} ${project.name}`,
      );
    });
  const fold = (id: string, collapsed: boolean, rows: ReactNode) => (
    <Fold id={id} open={!collapsed} className="space-y-1.5 pt-0.5">
      {rows}
    </Fold>
  );
  const chevron = (collapsed: boolean, size: string) => <FoldChevron collapsed={collapsed} className={size} />;
  // The row of the item a greeting chip is hovered or focused on.
  const [lit, setLit] = useState<string | null>(null);
  const lightable = (item: BoardItem & { children: BoardItem[] }, row: React.ReactNode): Entry => ({
    id: item.id,
    rows: [item.id, ...item.children.map((c) => c.id)],
    node: (
      <div
        data-lit={(lit !== null && [item.id, ...item.children.map((c) => c.id)].includes(lit)) || undefined}
        className="rounded-lg transition-shadow duration-200 data-lit:ring-2 data-lit:ring-neutral-300 dark:data-lit:ring-neutral-600"
      >
        {row}
      </div>
    ),
  });

  const all = projects.flatMap((p) => itemsByProject[p.id] ?? []);
  const byId = new Map(all.map((i) => [i.id, i]));
  // Each item's every step, for its checklist's count: a section shows only
  // the steps due or done in it, as a step ticked today shows under Today
  // while its open siblings stay under Overdue.
  const stepsOf = new Map<string, BoardItem[]>();
  for (const i of all) {
    if (!i.parentId) continue;
    const steps = stepsOf.get(i.parentId);
    if (steps) steps.push(i);
    else stepsOf.set(i.parentId, [i]);
  }
  const projectOf = new Map(projects.map((p) => [p.id, p]));
  // Every item, not just those shown, so an open dialog stays open whatever
  // its item becomes.
  const detail = useItemDetailDialog(all);
  const openDetail = preview ? preview.onOpenItem : detail.openDetail;

  // What a sub-item takes from the items above it, at any depth.
  const above = (i: BoardItem) => inheritedParent(i, byId);
  const sectionOf = new Map<string, AgendaSection>();
  if (today) {
    for (const i of all) {
      const parent = above(i);
      // An undated sub-item of a dated parent is planned with it: it shows
      // under the parent, in the parent's section.
      const s = agendaSection(
        !i.dueDate && parent?.dueDate ? { ...i, dueDate: parent.dueDate, dueFrom: parent.dueFrom } : i,
        parent,
        today,
      );
      if (s) sectionOf.set(i.id, s);
    }
  }
  // By due day, then in the one order shared across lists (core/order.ts),
  // where a sub-item stands for its parent and keeps its checklist's order.
  // No date shows each list's items in that list's order, which it keeps.
  // Only what's the viewer's: theirs, or nobody's on a list nobody else can
  // be assigned on (isYours), as the greeting reads it.
  const alone = (projectId: string) =>
    (assigneesByProject[projectId] ?? []).every((a) => a.userId === viewerId || !a.canEdit);
  // A sub-item sorts by its parent's day when it has none of its own.
  const dueOf = (i: BoardItem) => i.dueDate ?? above(i)?.dueDate ?? "";
  // Within a day, the one order shared across lists (core/order.ts), where
  // a sub-item stands for its parent and keeps its checklist's order.
  const topOf = (i: BoardItem): string => {
    const parent = i.parentId ? byId.get(i.parentId) : undefined;
    return parent ? topOf(parent) : i.position;
  };
  // Each item's place: its due day to sort by, then its section, as one
  // string, so an unchanged place is the same value from render to render.
  const yours = new Map<string, string>();
  for (const i of all) {
    const s = sectionOf.get(i.id);
    if (s && isYours(i, above(i), viewerId, alone)) {
      yours.set(i.id, `${dueOf(i)} ${s}`);
    }
  }
  // An item the viewer just gave away or gave a new date stays where it
  // was, in its old place in its old section, until they move on from it.
  const { displayed, lingering } = useLingering(yours, (id) => byId.get(id)?.parentId);
  const place = (id: string) => {
    const at = displayed.get(id) ?? "";
    const gap = at.indexOf(" ");
    return { due: at.slice(0, gap), section: at.slice(gap + 1) };
  };
  const onAgenda = all
    .filter((i) => displayed.has(i.id))
    .sort((a, b) => {
      const [ta, tb] = [topOf(a), topOf(b)];
      return place(a.id).due.localeCompare(place(b.id).due) || (ta < tb ? -1 : ta > tb ? 1 : 0);
    });
  const sections = agendaSections(today).map(
    (label) => [label, onAgenda.filter((i) => place(i.id).section === label)] as const,
  ).filter(([, rows]) => rows.length > 0);

  // The greeting's lighter-day offer: today's open items, as the greeting reads them.
  const [lightenOpen, setLightenOpen] = useState(false);
  const openToday = onAgenda.filter((i) => i.completedAt === null && sectionOf.get(i.id) === "Today" && yours.has(i.id));

  const detailProject = detail.item ? projectOf.get(detail.item.projectId) : undefined;
  // What the item's details show, wherever they open.
  const detailProps = (item: BoardItem) => ({
    item,
    parent: (item.parentId && byId.get(item.parentId)) || null,
    checklist: all.filter((i) => i.parentId === item.id),
    // The same rule as the board's dialog (ProjectColumn), within the
    // item's own list.
    nestTargets: nestTargetsFor(all, item),
    prefix: projectOf.get(item.projectId)?.refPrefix ?? "",
    assignees: assigneesByProject[item.projectId] ?? [],
    viewerId,
  });

  const rowProps = (project: AgendaList | undefined) => ({
    prefix: project?.refPrefix ?? "",
    assignees: project ? (assigneesByProject[project.id] ?? []) : [],
    viewerId,
    onOpenDetail: openDetail,
  });

  // A row of a dated section: an item, with its checklist when it has one.
  // `drag` is the row's drag wiring; `still` for the lifted copy, whose
  // checklist needn't be sortable.
  const datedRow = (
    item: ItemGroup,
    drag?: RowDrag,
    still = false,
    shown?: ReadonlySet<string>,
  ) => {
    const project = projectOf.get(item.projectId);
    // With a checklist of its own even when none of its steps are in this
    // section, for its count.
    return stepsOf.has(item.id) ? (
      <ItemGroupView
        group={item}
        list={project}
        drag={drag}
        // Sorted by day here: only steps due the same day show in
        // their checklist's order, so only they can be reordered.
        sortable={!still && new Set(item.children.map(dueOf)).size === 1}
        shown={shown}
        {...rowProps(project)}
      />
    ) : (
      <ItemRow
        item={item}
        prefix={project?.refPrefix ?? ""}
        assignees={assigneesByProject[item.projectId] ?? []}
        viewerId={viewerId}
        list={project}
        drag={drag}
        onOpenDetail={() => openDetail(item)}
      />
    );
  };

  const renderRows = (label: AgendaSection, rows: BoardItem[]) =>
    label === "No date"
      ? projects.map((project) => {
          // A sub-item whose parent isn't here shows under it, as its
          // heading (withContextParents).
          const listRows = rows.filter((i) => i.projectId === project.id);
          const groups = nestItems(withContextParents(listRows, byId));
          if (groups.length === 0) return null;
          const row = rowProps(project);
          const folded = foldedLists.includes(project.id);
          const bodyId = `${noDateId}-${project.id}`;
          const shown = allShown.has(project.id) ? groups : groups.slice(0, NO_DATE_SHOWN);
          return (
            // A card per list, so each list's undated items read as one group,
            // and fold away one list at a time.
            <div
              key={project.id}
              className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-1.5 dark:border-neutral-800 dark:bg-neutral-900/40"
            >
              <h3 className="text-xs font-medium">
                <button
                  type="button"
                  onClick={() => toggleList(project)}
                  aria-expanded={!folded}
                  aria-controls={bodyId}
                  className="flex w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-neutral-600 outline-none hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-neutral-300 dark:text-neutral-300 dark:hover:text-neutral-100 dark:focus-visible:ring-neutral-600"
                >
                  <ProjectIcon
                    icon={project.icon}
                    homepageUrl={project.homepageUrl}
                    name={project.name}
                    size={16}
                  />
                  <span className="truncate">{project.name}</span>
                  <span className="tabular-nums text-neutral-400 dark:text-neutral-500">
                    {openCount(listRows)}
                  </span>
                  {chevron(folded, "size-3.5")}
                </button>
              </h3>
              {fold(bodyId, folded, [
                <BriefRows
                  key="rows"
                  entries={shown.map((group) =>
                    lightable(group, <ItemGroupView group={group} sortable {...row} />),
                  )}
                />,
                groups.length > NO_DATE_SHOWN && !allShown.has(project.id) && (
                  <Button
                    key="more"
                    variant="ghost"
                    size="sm"
                    className="w-full text-neutral-500"
                    aria-label={`Show ${groups.length - NO_DATE_SHOWN} more in ${project.name}`}
                    onClick={(e) => {
                      // The button goes as the rest come in: focus moves on to
                      // the first of them, rather than back to the page's top.
                      // It's where the button was, so on screen and rendered
                      // even once the card renders only the rows near the view.
                      const list = e.currentTarget.previousElementSibling;
                      flushSync(() => setAllShown((s) => new Set(s).add(project.id)));
                      list
                        ?.querySelector<HTMLElement>(
                          `[data-index="${NO_DATE_SHOWN}"] button:not([role=checkbox])`,
                        )
                        ?.focus();
                    }}
                  >
                    Show {groups.length - NO_DATE_SHOWN} more
                  </Button>
                ),
              ])}
            </div>
          );
        })
      : label === "Today" && rows.length < VIRTUAL_FROM ? (
          // Today as the viewer's day, in parts (DayTimeline): its rows drag
          // across parts and up and down in the one order. A Today long
          // enough to need rendering only near the view (BriefRows) doesn't.
          // A sub-item whose parent is in another section, or not the
          // viewer's, shows under it, as its heading (withContextParents).
          <DayTimeline
            items={nestItems(withContextParents(rows, byId))}
            plan={dayPlan}
            row={(item, drag, lifted, shown) => lightable(item, datedRow(item, drag, lifted, shown)).node}
          />
        ) : (
          <BriefRows entries={nestItems(withContextParents(rows, byId)).map((item) => lightable(item, datedRow(item)))} />
        );

  return (
    <AllSteps value={(id) => stepsOf.get(id) ?? []}>
    <LingeringContext value={lingering}>
    {/* data-brief: its rows skip rendering off screen (globals.css). */}
    <div data-brief className="flex-1 overflow-y-auto">
      {/* Two columns from 900px when greeting: it sticks on the left. */}
      <div
        className={`mx-auto w-full max-w-xl px-3 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] min-[900px]:pt-12 ${
          greet
            ? "min-[900px]:grid min-[900px]:max-w-[68rem] min-[900px]:grid-cols-[minmax(0,24rem)_minmax(0,36rem)] min-[900px]:justify-center min-[900px]:gap-10 min-[1100px]:gap-16"
            : ""
        }`}
      >
        {greet && (
          <aside className="mb-4 min-[900px]:sticky min-[900px]:top-12 min-[900px]:mb-0 min-[900px]:self-start min-[900px]:pt-4">
          <AgendaGreeting
            firstName={firstName}
            itemsById={byId}
            refOf={(item) => formatItemRef(projectOf.get(item.projectId)?.refPrefix ?? "", item.number)}
            onHoverItem={setLit}
            onFeedback={onFeedback}
            onAddForToday={onAddForToday}
            onOpenItem={openDetail}
            greeting={preview?.greeting}
            renderItem={(item, view) => <ItemDetailView {...detailProps(item)} {...view} />}
            onAction={(action) => {
              if (action === "lighten") {
                setLightenOpen(true);
                return;
              }
              // Until there's a triage of its own: open Overdue and go to it.
              // Opening it brings it into view (Fold); one already open, we go to.
              if (action !== "triage") return;
              if (overdueCollapsed) toggleOverdue();
              else
                document
                  .getElementById(overdueId)
                  ?.closest("section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
          {today && (
            <MoveToTomorrowDialog
              open={lightenOpen}
              onOpenChange={setLightenOpen}
              items={openToday}
              today={today}
              contextOf={(item) => {
                const parent = item.parentId ? byId.get(item.parentId) : undefined;
                return parent?.title ?? projectOf.get(item.projectId)?.name;
              }}
            />
          )}
          <PostStack className="mt-8 hidden min-[900px]:block" />
          </aside>
        )}

        <DeferringView>
        <div className="min-w-0 space-y-4">

        {getStarted && <GetStartedStack {...getStarted} />}

        {today && onAgenda.length === 0 && (
          <p className="py-8 text-center text-sm text-neutral-400">Nothing to do.</p>
        )}

        {sections.map(([label, rows], at) => {
          // A section below about a screen of rows waits (Deferred).
          const eager =
            sections
              .slice(0, at)
              .reduce((n, [l, r]) => n + (l === "Overdue" && overdueCollapsed ? 0 : r.length), 0) <
            EAGER_ROWS;
          const body = <Deferred eager={eager}>{renderRows(label, rows)}</Deferred>;
          return label === "Overdue" ? (
            <OverdueCard
              key={label}
              id={overdueId}
              count={openCount(rows)}
              collapsed={overdueCollapsed}
              onToggle={toggleOverdue}
            >
              {body}
            </OverdueCard>
          ) : label === "No date" ? (
            // Larger than the dated sections' labels, and folds away: undated
            // items are the backlog, not today's work.
            <section key={label} className="pt-2">
              <h2 className="text-sm font-medium">
                <button
                  type="button"
                  onClick={toggleNoDate}
                  aria-expanded={!noDateCollapsed}
                  aria-controls={noDateId}
                  className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-neutral-700 outline-none hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-neutral-300 dark:text-neutral-300 dark:hover:text-neutral-100 dark:focus-visible:ring-neutral-600"
                >
                  {label}
                  <span className="tabular-nums text-neutral-400 dark:text-neutral-500">
                    {openCount(rows)}
                  </span>
                  {chevron(noDateCollapsed, "size-4")}
                </button>
              </h2>
              {fold(noDateId, noDateCollapsed, body)}
            </section>
          ) : (
            <section key={label} className="space-y-1.5">
              {/* Quiet section labels. Counts are what's left. */}
              <SectionLabel as="h2" className="px-1">
                {/* At the weekend, what's left of the week is the weekend. */}
                {label === "This week" && today && weekday(today) % 6 === 0 ? "This weekend" : label}
                <span className="tabular-nums text-neutral-400 dark:text-neutral-500">
                  {openCount(rows)}
                </span>
              </SectionLabel>
              {body}
            </section>
          );
        })}
        </div>
        </DeferringView>
      </div>

      {detail.item && detailProject && (
        <ItemDetailDialog
          {...detailProps(detail.item)}
          onOpenItem={detail.goTo}
          history={detail.history}
          open={detail.open}
          onOpenChange={detail.onOpenChange}
        />
      )}
    </div>
    </LingeringContext>
    </AllSteps>
  );
}
