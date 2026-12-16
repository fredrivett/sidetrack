"use client";

import {
  type Active,
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragMoveEvent,
  DragOverlay,
  type DropAnimation,
  type DroppableContainer,
  defaultDropAnimationSideEffects,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  type Modifier,
  MouseSensor,
  type Over,
  TouchSensor,
  type UniqueIdentifier,
  useDndMonitor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  type SortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS, getEventCoordinates } from "@dnd-kit/utilities";
import { defaultRangeExtractor, type Range, useVirtualizer } from "@tanstack/react-virtual";
import { ListChecks, ListTree, Plus } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import { type DropTarget, MAX_LEVELS, type Nested, nestItems, projectDrop, type TreeRow } from "@/lib/itemTree";
import { columnEl, MOUSE, TOUCH, useBoardDrag } from "./BoardDrag";
import { useItemSaves } from "./item-saves";
import { ItemRow, type RowDrag } from "./ItemRow";
import { useMoveItem } from "./MoveItem";
import { ProjectIcon } from "./ProjectIcon";
import { Button } from "./ui/button";
import { closeRows, holdScroll, openRows } from "./ui/fold";
import { runAction } from "./run-action";
import { useCollapsedItems } from "./use-collapsed-items";
import { SelectedItemContext } from "./useItemShortcuts";
import { EmptyState } from "@/components/ui/empty-state";

/** A list this long renders only the rows near its column's view (useVirtualRows). */
export const VIRTUAL_FROM = 60;
const noSubscribe = () => () => {};

/**
 * The rows of a long list to render: those in or near its column's view,
 * plus any that must stay mounted (`keep`, such as the row being dragged,
 * and the `selected` row with its neighbours),
 * each with the space to leave above it for the rows skipped. The skipped
 * rows count at their measured height, or an estimate until they've shown,
 * so the column scrolls as if they were all there. A list shorter than
 * VIRTUAL_FROM renders every row, in the same elements, so a list that grows
 * or shrinks past it keeps its rows mounted. `scroller` is what scrolls the
 * list: its column's, or the Brief's.
 */
export function useVirtualRows(
  listEl: { readonly current: HTMLElement | null },
  ids: string[],
  keep: ReadonlySet<string>,
  selected: string | null,
  scroller = "[data-column-scroll]",
) {
  const enabled = ids.length >= VIRTUAL_FROM;
  // Where the list starts in its column's scroll, below the list's summary:
  // measured when the column's contents change size or a part of them comes
  // or goes, such as the summary (and when the observer starts, which
  // reports every element at once).
  const [scrollMargin, setScrollMargin] = useState(0);
  // The selected row's neighbours too, which the up and down keys go to
  // (stepItemRow) when it's scrolled out of view.
  const at = selected === null ? -1 : ids.indexOf(selected);
  const kept = [
    ...ids.flatMap((id, i) => (keep.has(id) ? [i] : [])),
    ...(at === -1 ? [] : [at - 1, at, at + 1].filter((i) => i >= 0 && i < ids.length)),
  ];
  // Where the list's scroll is, which the virtualizer otherwise reads only as
  // it scrolls, and scrolls to as it starts: a list that turns this on or
  // mounts scrolled down, such as a Brief card's Show more or unfolding,
  // would jump to the top. Given before the virtualizer starts (its own
  // layout effects come after this one), and from the first render where the
  // list is already in the page.
  const scrollerEl = () => listEl.current?.closest<HTMLElement>(scroller) ?? null;
  const [instance] = useState<{ current?: { scrollOffset: number | null } }>({});
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const top = scrollerEl()?.scrollTop;
    if (!enabled || top === undefined || !instance.current) return;
    if (instance.current.scrollOffset === top) return;
    instance.current.scrollOffset = top;
    rerender();
    // Only as it turns on or mounts; scrolling is the virtualizer's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
  // The app doesn't use the React Compiler, which is what this warns about.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: ids.length,
    enabled,
    getScrollElement: scrollerEl,
    initialOffset: () => scrollerEl()?.scrollTop ?? 0,
    // A column's height until it's measured, so the server's page, and the
    // render that turns this on, have the rows at the top instead of none.
    initialRect: { width: 0, height: 800 },
    // About a row with a chip under its title; rows are measured as they
    // render, so this only shapes the scrollbar until they have.
    estimateSize: () => 52,
    // space-y-1.5, which the rendered rows keep as margins.
    gap: 6,
    // About 1,400px of rows each side of the view, two phone screens, so a
    // fast scroll or fling reaches rows already rendered, not blank space.
    overscan: 25,
    scrollMargin,
    getItemKey: (i) => ids[i],
    rangeExtractor: (range: Range) =>
      [...new Set([...defaultRangeExtractor(range), ...kept])].sort((a, b) => a - b),
  });
  instance.current = virtualizer;
  useLayoutEffect(() => {
    const list = listEl.current;
    const scrollEl = list?.closest<HTMLElement>(scroller);
    if (!enabled || !list || !scrollEl) return;
    const measure = () =>
      setScrollMargin(
        list.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop,
      );
    // At once too, so a list that turns this on scrolled down renders the
    // rows on screen, not its first.
    measure();
    const resized = new ResizeObserver(measure);
    const observeChildren = () => {
      resized.disconnect();
      for (const child of scrollEl.children) resized.observe(child);
    };
    observeChildren();
    const changed = new MutationObserver(observeChildren);
    changed.observe(scrollEl, { childList: true });
    return () => {
      changed.disconnect();
      resized.disconnect();
    };
  }, [enabled, listEl, scroller]);
  if (!enabled) {
    return { rows: ids.map((_, i) => ({ index: i, above: i ? 6 : 0 })), below: 0 };
  }
  const shown = virtualizer.getVirtualItems();
  const last = shown.at(-1);
  return {
    measure: virtualizer.measureElement,
    rows: shown.map((v, i) => ({
      index: v.index,
      // The rows skipped above this one, and the gap before it.
      above: v.start - (i === 0 ? scrollMargin : shown[i - 1].end),
    })),
    // The rows skipped below, keeping the list its full height even with no
    // row in range, so the column never shrinks under its scroll position.
    below: virtualizer.getTotalSize() - (last ? last.end - scrollMargin : 0),
  };
}

/** A top-level item with its sub-items, and theirs, in list order. */
export type ItemGroup = Nested<BoardItem>;

export type RowProps = {
  prefix: string;
  assignees: AssigneeView[];
  viewerId: string;
  onOpenDetail: (item: BoardItem) => void;
};

// How far a sub-item sits in from its parent (ml-4 + pl-5), which is also how
// far sideways a row is dragged to nest or un-nest it.
const INDENT = 36;

/**
 * A row's indent at `depth`: each level in by INDENT, with the last 20px as
 * padding, where its branch bends into it.
 */
const indentStyle = (depth: number) =>
  depth ? { marginLeft: INDENT * depth - 20, paddingLeft: 20 } : undefined;

// A tree line from the parent's checkbox down to each sub-item, bending into
// it at its first line: an elbow from the gap above into the row, plus, for
// every sub-item but the last, the line carrying on down to the next one.
// Row maths: the gap between rows is 6px (space-y-1.5), and a row's first line
// is centred 19px into it (1px border + 8px padding + half a 20px line).
export const BRANCH =
  "relative before:absolute before:-top-1.5 before:-left-5 before:h-[25px] before:w-5 before:rounded-bl-lg before:border-b-2 before:border-l-2 before:border-neutral-200 dark:before:border-neutral-700";
export const TRUNK =
  "after:absolute after:top-0 after:-bottom-1.5 after:-left-5 after:border-l-2 after:border-neutral-200 dark:after:border-neutral-700";

/**
 * A parent read from its sub-items on view: done once they all are, and
 * cancelled only when every one was, not as its first was.
 */
const rolledUp = (subs: BoardItem[]) => ({
  completedAt: subs.every((i) => i.completedAt !== null) ? Math.max(...subs.map((i) => i.completedAt ?? 0)) : null,
  cancelled: subs.every((i) => i.cancelled),
});

/** A stand-in for someone else's item the viewer sees only the title of (withHiddenParents). */
type HiddenParent = BoardItem & { hiddenParent: true };
export const isHiddenParent = (item: BoardItem): item is HiddenParent => "hiddenParent" in item;

/**
 * `items` with a stand-in for each item, not the viewer's to see, that holds
 * sub-items they do see (`titles`, from hiddenParentTitles): its title, and
 * nothing else, so its sub-items sit under it on the tree line as usual. It
 * reads as done once every sub-item on view is, as a parent does. For
 * showing only: it goes where the rows are grouped, never into what the
 * board saves, selects or opens.
 */
export function withHiddenParents(items: BoardItem[], titles: Record<string, string>): BoardItem[] {
  const ids = new Set(items.map((i) => i.id));
  const added = new Set<string>();
  return items.flatMap((item) => {
    const id = item.parentId;
    if (!id || ids.has(id) || !(id in titles) || added.has(id)) return [item];
    added.add(id);
    const subs = items.filter((i) => i.parentId === id);
    // Nothing of a sub-item's but its list and place: the filters read a
    // parent's labels and dates, and these aren't the hidden item's.
    const stub: HiddenParent = {
      ...item,
      id,
      parentId: null,
      title: titles[id],
      description: null,
      labels: [],
      assigneeIds: [],
      dueDate: null,
      dueFrom: null,
      repeatEvery: null,
      repeatUnit: null,
      repeatOn: null,
      ...rolledUp(subs),
      cancelReason: null,
      replacedById: null,
      collapsed: false,
      prLinks: [],
      commentCount: 0,
      agentSessions: [],
      followed: false,
      source: null,
      attachments: [],
      hiddenParent: true,
    };
    return [stub, item];
  });
}

/** A stand-in's row: the title, muted, with nothing to open or tick. */
function HiddenParentRow({ title }: { title: string }) {
  return (
    <div
      title="Someone else’s item: only its title is shared"
      className="flex items-start gap-2 rounded-lg border border-dashed border-neutral-200 p-2 text-sm text-neutral-500 dark:border-neutral-800"
    >
      <span className="min-w-0 flex-1 truncate leading-5">{title}</span>
    </div>
  );
}

/**
 * A parent shown only to hold sub-items that are in view when it isn't, such
 * as steps due this weekend of a trip due later: its title, as a heading
 * over them, not a thing to tick here (ContextParentRow).
 */
type ContextParent = BoardItem & { contextParent: true };
export const isContextParent = (item: BoardItem): item is ContextParent => "contextParent" in item;

/**
 * `parent` as the heading over `subs`, its sub-items in view: always open,
 * and done, for where the group goes, once they all are, as a stand-in is
 * (withHiddenParents), whatever the parent itself is.
 */
export function asContextParent(parent: BoardItem, subs: BoardItem[]): ContextParent {
  return { ...parent, collapsed: false, ...rolledUp(subs), contextParent: true };
}

/**
 * `items` with the parent of each sub-item whose parent isn't among them,
 * from `all`, as its heading (asContextParent), just before its first
 * sub-item, so they nest under it.
 */
export function withContextParents(items: BoardItem[], all: ReadonlyMap<string, BoardItem>): BoardItem[] {
  const ids = new Set(items.map((i) => i.id));
  const added = new Set<string>();
  return items.flatMap((item) => {
    const parent = item.parentId ? all.get(item.parentId) : undefined;
    if (!parent || ids.has(parent.id) || added.has(parent.id)) return [item];
    added.add(parent.id);
    return [asContextParent(parent, items.filter((i) => i.parentId === parent.id)), item];
  });
}

/** A context parent's row: its title, muted, to open but not tick. */
function ContextParentRow({
  item,
  list,
  checklist,
  onOpen,
}: {
  item: BoardItem;
  list?: Parameters<typeof ItemRow>[0]["list"];
  /** Its progress, as its row would show it, with nothing to fold. */
  checklist?: { done: number; total: number };
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`Its steps here are part of “${item.title}”`}
      className="flex w-full items-center gap-2 rounded-lg border border-dashed border-neutral-200 p-2 text-left text-sm text-neutral-500 outline-none hover:text-neutral-800 focus-visible:ring-2 focus-visible:ring-neutral-300 dark:border-neutral-800 dark:hover:text-neutral-200 dark:focus-visible:ring-neutral-600"
    >
      <ListTree aria-hidden className="size-4 shrink-0 text-neutral-400" />
      <span className="min-w-0 flex-1 truncate leading-5">{item.title}</span>
      {list && (
        <span className="inline-flex max-w-[40%] shrink-0 items-center gap-1 text-[10px]">
          <ProjectIcon icon={list.icon} homepageUrl={list.homepageUrl} name={list.name} size={12} />
          <span className="truncate">{list.name}</span>
        </span>
      )}
      {checklist && (
        <span
          aria-label={`Its checklist, ${checklist.done} of ${checklist.total} done`}
          className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular-nums"
        >
          <ListChecks aria-hidden className="size-3.5" />
          {checklist.done}/{checklist.total}
        </span>
      )}
    </button>
  );
}

function rowFor(
  row: RowProps,
  item: BoardItem,
  extra: Partial<Parameters<typeof ItemRow>[0]> = {},
) {
  if (isHiddenParent(item)) return <HiddenParentRow title={item.title} />;
  if (isContextParent(item)) return (
    <ContextParentRow item={item} list={extra.list} checklist={extra.checklist} onOpen={() => row.onOpenDetail(item)} />
  );
  return (
    <ItemRow
      item={item}
      prefix={row.prefix}
      assignees={row.assignees}
      viewerId={row.viewerId}
      onOpenDetail={() => row.onOpenDetail(item)}
      {...extra}
    />
  );
}

// The margin puts the tree line under the parent's checkbox; pl-5 leaves room
// for each branch to bend into its row. (DraggableItemList draws the same, inline.)
function SubItem({ last, children }: { last: boolean; children: ReactNode }) {
  return (
    <div className="ml-4 pl-5">
      <div className={last ? BRANCH : `${BRANCH} ${TRUNK}`}>{children}</div>
    </div>
  );
}

// On drop the card glides into its slot and settles back down (the
// `dnd-dropping` class undoes its lift), while the slot's real row stays hidden
// under it until it lands (`dnd-landing`). Only the row's card hides, so its
// tree line stays put, and by visibility, not dnd-kit's default opacity, which
// the rows' fade would turn into a blink.
export const dropAnimation: DropAnimation = {
  duration: 200,
  easing: "cubic-bezier(0.25, 1, 0.5, 1)",
  sideEffects: defaultDropAnimationSideEffects({
    className: { active: "dnd-landing", dragOverlay: "dnd-dropping" },
  }),
};

const progress = (children: BoardItem[]) => ({
  done: children.filter((c) => c.completedAt !== null).length,
  total: children.length,
});

/**
 * Stops the click a mouse drop makes, at the window, before anything else
 * sees it. dnd-kit stops it at the document instead, by which time the item
 * dialog's outside-press check has seen it and waits for it to reach the
 * body (where it lands, the dragged copy being there). It never does, so the
 * next click anywhere set that check off and closed the dialog. Gone after
 * the 50ms dnd-kit gives the same click.
 */
function swallowDropClick() {
  const stop = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 50);
}

export const KEYBOARD = { coordinateGetter: sortableKeyboardCoordinates };
export const lockToColumn: Modifier = ({ transform }) => ({ ...transform, x: 0 });

export function SortableStep({
  id,
  disabled,
  justDraggedRef,
  children,
}: {
  id: string;
  disabled: boolean;
  justDraggedRef: { current: boolean };
  children: (drag: RowDrag | undefined) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });
  const clear = () => {
    justDraggedRef.current = false;
  };
  return (
    <div
      ref={setNodeRef}
      // A drag in a phone's drawer moves the row, not the drawer.
      data-base-ui-swipe-ignore={disabled ? undefined : ""}
      // The row stays hidden under the card as it lands (see dropAnimation);
      // only the row, so a Brief sub-item's tree line stays put. Transparent,
      // not invisible, so dnd-kit can still hand focus back to it after a
      // keyboard drop; important, over ItemRow's own opacity.
      className="[&.dnd-landing_[aria-roledescription=sortable]]:opacity-0!"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onPointerDownCapture={clear}
      onKeyDownCapture={clear}
      // The click that follows a drop (the mouse's, or Space's on keyup)
      // mustn't open or tick what's under it.
      onClickCapture={(e) => {
        if (!justDraggedRef.current) return;
        justDraggedRef.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children(
        disabled ? undefined : { attributes, listeners, setActivatorNodeRef, isDragging },
      )}
    </div>
  );
}

/** Told which step a checklist is dragging, and null once it's dropped: the
 * Brief keeps that checklist's row mounted meanwhile (BriefRows). */
export const ChecklistDragContext = createContext<((id: string | null) => void) | null>(null);

/**
 * Inside the Brief's day timeline (DayTimeline), a checklist's steps drag in
 * its drag, not one of their own, so each can go to another part of the day.
 * Its value is the timeline's guard against the click that follows a drop.
 */
export const TimelineSteps = createContext<{ current: boolean } | null>(null);

/**
 * An item's every sub-item, where a checklist shows only some of them, such
 * as the Brief, whose sections each show the steps due or done in them: its
 * count covers them all, as the item's dialog does.
 */
export const AllSteps = createContext<((id: string) => BoardItem[]) | null>(null);

/**
 * One checklist's sub-items, dragged up and down to reorder them: the Brief's
 * checklists and the item's dialog, which show a checklist on its own rather
 * than the board's whole list. Only within the checklist; nesting and moving
 * out are the board's drags and the menus'. Optimistic, like the board's: the
 * new order shows at once and goes back, with a toast, if the save fails.
 * From the keyboard: Space picks up a focused row, the arrows move it, Space
 * drops it.
 *
 * With some sub-items hidden (`items` is those shown), a drop lands just
 * after the one on view above it, or just before the one below when it's
 * first, as the board's filtered drops do.
 */
export function SortableChecklist<T extends BoardItem>({
  items,
  disabled = false,
  canDrag,
  noun = "step",
  children,
  lifted,
  indent = "",
}: {
  /** What a row is called to screen readers: a checklist's "step", Today's "item". */
  noun?: string;
  items: T[];
  /** Which rows pick up; every row is still a place to drop. Default all. */
  canDrag?: (item: T) => boolean;
  /** How far in the rows sit within their wrapper, so the lifted copy keeps its place. */
  indent?: string;
  /** For those who can't change the list. */
  disabled?: boolean;
  /** A sub-item's row, given the drag wiring for it (none when disabled). */
  children: (item: T, drag: RowDrag | undefined, index: number) => ReactNode;
  /** The copy of the row that follows the pointer. */
  lifted: (item: T) => ReactNode;
}) {
  const saves = useItemSaves();
  // The move, applied over the latest `items`: a tick, rename or new step
  // that lands while it saves still shows.
  const [order, showMove] = useOptimistic(items, (cur, move: { id: string; position: string }) => {
    const moved = cur.find((i) => i.id === move.id);
    const rest = cur.filter((i) => i.id !== move.id);
    const [side, anchor] = move.position.split(":");
    const at = rest.findIndex((i) => i.id === anchor);
    if (!moved || at === -1) return cur;
    const to = side === "after" ? at + 1 : at;
    return [...rest.slice(0, to), moved, ...rest.slice(to)];
  });
  const [, start] = useTransition();
  const [activeId, setActiveId] = useState<string | null>(null);
  const onDragging = useContext(ChecklistDragContext);
  // Until it's dropped, or the checklist goes mid-drag.
  useEffect(() => {
    if (!activeId) return;
    onDragging?.(activeId);
    return () => onDragging?.(null);
  }, [activeId, onDragging]);
  // The overlay goes into the body, out of any dialog's transform, once
  // there's something to drag (there's no body to portal into on the server).
  const [portal, setPortal] = useState(false);
  const justDraggedRef = useRef(false);
  const dndId = useId();
  const sensors = useSensors(
    useSensor(MouseSensor, MOUSE),
    useSensor(TouchSensor, TOUCH),
    useSensor(KeyboardSensor, KEYBOARD),
  );

  const title = (id: UniqueIdentifier) => order.find((i) => i.id === id)?.title ?? "item";
  const place = (over: Over | null) => {
    const at = over ? order.findIndex((i) => i.id === over.id) : -1;
    return at === -1 ? "can't go here" : `is ${noun} ${at + 1} of ${order.length}`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up “${title(active.id)}”.`,
    onDragOver: ({ active, over }) => `“${title(active.id)}” ${place(over)}.`,
    onDragEnd: ({ active, over }) => `Dropped. “${title(active.id)}” ${place(over)}.`,
    onDragCancel: ({ active }) => `Put “${title(active.id)}” back.`,
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    justDraggedRef.current = true;
    swallowDropClick();
    const from = order.findIndex((i) => i.id === active.id);
    const to = over ? order.findIndex((i) => i.id === over.id) : -1;
    if (from === -1 || to === -1 || from === to) return;
    const next = arrayMove(order, from, to);
    const moved = next[to];
    const position = to > 0 ? `after:${next[to - 1].id}` : `before:${next[1].id}`;
    navigator.vibrate?.(15);
    start(async () => {
      showMove({ id: moved.id, position });
      await runAction(saves.reorderItem(moved.id, position), `move “${moved.title}”`);
    });
  }

  const active = activeId ? order.find((i) => i.id === activeId) : undefined;
  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[lockToColumn]}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            `To move a ${noun}, press Space. Use the up and down arrows to move it, then press Space to drop it, or Escape to cancel.`,
        },
      }}
      onDragStart={({ active, activatorEvent }) => {
        setPortal(true);
        setActiveId(String(active.id));
        if (!(activatorEvent instanceof KeyboardEvent)) navigator.vibrate?.(10);
      }}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        justDraggedRef.current = true;
      }}
    >
      <SortableContext
        items={order.map((i) => i.id)}
        strategy={verticalListSortingStrategy}
        disabled={disabled}
      >
        {order.map((item, i) => (
          <SortableStep
            key={item.id}
            id={item.id}
            disabled={disabled || canDrag?.(item) === false}
            justDraggedRef={justDraggedRef}
          >
            {(drag) => children(item, drag, i)}
          </SortableStep>
        ))}
      </SortableContext>
      {portal &&
        createPortal(
          <DragOverlay dropAnimation={dropAnimation}>
            {active && (
              <div className={indent}>
                {/* Lifted off the list, as the board's dragged rows are. */}
                <div className="cursor-grabbing rounded-lg **:cursor-grabbing! bg-white shadow-xl transition-[scale,box-shadow] duration-200 ease-out in-[.dnd-dropping]:scale-100! in-[.dnd-dropping]:shadow-none motion-safe:scale-[1.03] motion-safe:animate-[lift_150ms_ease-out] dark:bg-neutral-900">
                  {lifted(active)}
                </div>
              </div>
            )}
          </DragOverlay>,
          document.body,
        )}
    </DndContext>
  );
}

/**
 * A top-level row followed by its sub-items, indented: Done, the Brief, and
 * the copy of a dragged parent that follows the pointer. The sub-items fold
 * away as stored on the item, the same as on the board, and where `sortable`
 * (the Brief) drag up and down to reorder (SortableChecklist).
 */
export function ItemGroupView({
  group,
  collapsed: given,
  shown,
  list,
  sortable = false,
  reason,
  drag,
  parentTitle,
  moveOutTo = null,
  ...row
}: RowProps & {
  /** Its sub-items drag to reorder. */
  sortable?: boolean;
  /** For a sub-item with sub-items of its own, shown as a group under its parent: the parent's title. */
  parentTitle?: string;
  /** Where its own row's "Move out of …" puts it: its parent's parent, or null for the top level. */
  moveOutTo?: string | null;
  /** Its own row's drag wiring, where the rows it's among reorder (the Brief's Today). */
  drag?: RowDrag;
  group: ItemGroup;
  /** Why each row is here, on its row (ItemRow's `reason`), as Rewind says when it was added or done. */
  reason?: (item: BoardItem) => string | undefined;
  /** The list the item is on, shown on its row where lists mix (the Brief's dated sections). */
  list?: Parameters<typeof ItemRow>[0]["list"];
  /** Shown as given rather than as stored, as the drag overlay copies its list. */
  collapsed?: boolean;
  /**
   * The sub-items to show, when the viewer's filters hide some; the
   * checklist's count still covers them all.
   */
  shown?: ReadonlySet<string>;
}) {
  const { collapsed, setCollapsed } = useCollapsedItems([group]);
  const timeline = useContext(TimelineSteps);
  const allSteps = useContext(AllSteps);
  const expanded = !(given ?? collapsed.has(group.id));
  const all = group.children;
  const counted = allSteps?.(group.id) ?? all;
  const children = shown ? all.filter((c) => shown.has(c.id)) : all;
  // Shown by hand, its sub-items, the rows after its own, open into view,
  // and hidden by hand, they fold shut before they go; shown or hidden any
  // other way (Expand all, another device), they're just there or gone.
  const groupEl = useRef<HTMLDivElement>(null);
  const [byHand, setByHand] = useState(false);
  const [closing, setClosing] = useState(false);
  const [wasExpanded, setWasExpanded] = useState(expanded);
  if (wasExpanded !== expanded) {
    setWasExpanded(expanded);
    if (!expanded) setByHand(false);
    else setClosing(false);
  }
  // The rows after its own: not the drag's hidden instructions and
  // announcements beside them.
  const subRows = (el: HTMLElement) =>
    [...el.children].slice(1).filter((c): c is HTMLElement =>
      c instanceof HTMLElement && c.querySelector("[data-item-row]") !== null,
    );
  useLayoutEffect(() => {
    const el = groupEl.current;
    if (!expanded || !byHand || !el?.firstElementChild) return;
    return openRows(el.firstElementChild as HTMLElement, subRows(el));
    // Only as it expands: byHand is set first, on the click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);
  useLayoutEffect(() => {
    const el = groupEl.current;
    if (expanded || !closing || !el?.firstElementChild) return;
    // Reopened before they've gone, they're put back as they were.
    return closeRows(el.firstElementChild as HTMLElement, subRows(el), () => setClosing(false));
  }, [expanded, closing]);
  const toggle = () => {
    if (!expanded) holdScroll(document.querySelector(`[data-item-row="${group.id}"]`));
    setByHand(!expanded);
    setClosing(expanded);
    setCollapsed([group.id], expanded);
  };
  // A sub-item with sub-items of its own shows as a group of its own, under
  // the same tree line.
  const sub = (child: ItemGroup, childDrag?: RowDrag) =>
    child.children.length > 0 ? (
      <ItemGroupView
        {...row}
        group={child}
        shown={shown}
        sortable={sortable}
        reason={reason}
        drag={childDrag}
        parentTitle={group.title}
        moveOutTo={group.parentId}
      />
    ) : (
      rowFor(row, child, { parentTitle: group.title, moveOutTo: group.parentId, reason: reason?.(child), drag: childDrag })
    );
  return (
    <div ref={groupEl} className="space-y-1.5">
      {rowFor(row, group, {
        list,
        reason: reason?.(group),
        drag,
        parentTitle,
        moveOutTo,
        checklist:
          counted.length > 0
            ? {
                ...progress(counted),
                expanded,
                // Nothing to show or hide when none of its steps are on view.
                ...(children.length > 0 && { onToggle: toggle }),
              }
            : undefined,
      })}
      {(expanded || closing) &&
        // A checklist to reorder only once there's one: a drag context
        // each costs more to mount than the rows, and the Brief has hundreds.
        (sortable && children.length > 0 && timeline ? (
          <SortableContext items={children.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            {children.map((child, i) => (
              <SortableStep key={child.id} id={child.id} disabled={false} justDraggedRef={timeline}>
                {(drag) => <SubItem last={i === children.length - 1}>{sub(child, drag)}</SubItem>}
              </SortableStep>
            ))}
          </SortableContext>
        ) : sortable && children.length > 0 ? (
          <SortableChecklist
            items={children}
            indent="ml-4 pl-5"
            lifted={(child) => sub(child)}
          >
            {(child, drag, i) => <SubItem last={i === children.length - 1}>{sub(child, drag)}</SubItem>}
          </SortableChecklist>
        ) : (
          children.map((child, i) => (
            <SubItem key={child.id} last={i === children.length - 1}>
              {sub(child)}
            </SubItem>
          ))
        ))}
    </div>
  );
}

/** A row of the list in the order shown, with the parent it shows under. */
type Flat = { item: BoardItem; parentId: string | null };

const flatten = (groups: ItemGroup[], parentId: string | null = null): Flat[] =>
  groups.flatMap(({ children, ...item }) => [{ item, parentId }, ...flatten(children, item.id)]);

/** The ids of `id` and everything under it, of rows in the order shown (each after its parent). */
function branchOf(rows: Flat[], id: string): Set<string> {
  const ids = new Set([id]);
  for (const f of rows) if (f.parentId && ids.has(f.parentId)) ids.add(f.item.id);
  return ids;
}

/** The order after a drop: the item (and everything under it) at `target`. */
function applyDrop(
  full: Flat[],
  id: string,
  target: Pick<DropTarget, "parentId" | "position">,
): Flat[] {
  const branch = branchOf(full, id);
  const block = full
    .filter((f) => branch.has(f.item.id))
    .map((f) => (f.item.id === id ? { ...f, parentId: target.parentId } : f));
  const rest = full.filter((f) => !branch.has(f.item.id));
  let at = 0;
  if (target.position === "top") {
    if (target.parentId) {
      at = rest.findIndex((f) => f.item.id === target.parentId) + 1;
    }
  } else if (target.position.startsWith("before:")) {
    const anchor = target.position.slice("before:".length);
    at = rest.findIndex((f) => f.item.id === anchor);
  } else {
    // After the anchor and its checklist, if it has one ("end" anchors on the
    // parent, landing after its last sub-item).
    const anchor =
      target.position === "end"
        ? target.parentId
        : target.position.slice("after:".length);
    at = rest.findIndex((f) => f.item.id === anchor) + 1;
    const under = anchor ? branchOf(rest, anchor) : new Set<string>();
    while (at < rest.length && under.has(rest[at].item.id)) at++;
  }
  return [...rest.slice(0, at), ...block, ...rest.slice(at)];
}

/**
 * A drop applied to a flat, position-ordered list of items, as the server
 * applies it (reorderItem, setItemParent): for the landing page's preview
 * board, which keeps its items locally. Nesting an open item reopens the
 * finished items it goes under.
 */
export function moveItem(
  list: BoardItem[],
  id: string,
  target: Pick<DropTarget, "parentId" | "position">,
): BoardItem[] {
  const moved = list.find((i) => i.id === id);
  const reopens = new Set<string>();
  if (moved?.parentId !== target.parentId && moved?.completedAt === null) {
    for (let p = target.parentId; p; p = list.find((i) => i.id === p)?.parentId ?? null) reopens.add(p);
  }
  return applyDrop(flatten(nestItems(list)), id, target).map((f) => ({
    ...f.item,
    parentId: f.parentId,
    ...(reopens.has(f.item.id) && { completedAt: null }),
  }));
}

function Sortable({
  id,
  data,
  dim,
  pending,
  at,
  of,
  children,
}: {
  id: string;
  /**
   * Its place among the list's rows, counting from 1, and how many there
   * are: a long list renders only some of them (useVirtualRows), so a
   * screen reader can't count them itself.
   */
  at: number;
  of: number;
  /** Where it's shown and whose it is (see BoardDrag). */
  data: { projectId: string; home: string; row: true; parentId: string | null; root: string };
  /** Another row of its list is being dragged. */
  dim: boolean;
  /** Dropped here from another list, waiting for its move. */
  pending: boolean;
  children: (drag: RowDrag) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, data, disabled: pending });
  return (
    <div
      ref={setNodeRef}
      role="listitem"
      aria-posinset={at}
      aria-setsize={of}
      data-row-id={id}
      // Waiting, it's aria-disabled on the row itself, through dnd-kit's
      // attributes (useSortable's `disabled`).
      className={pending ? "pointer-events-none" : undefined}
      style={{
        // Translate, not Transform: rows differ in height, and a scale would
        // stretch one into its neighbour's size.
        transform: CSS.Translate.toString(transform),
        // The other rows fade back while one is dragged, so the card in hand
        // and the slot it would drop into stand out. A row waiting for its
        // move stays faded until it lands, then fades in.
        transition: [transition, "opacity 200ms ease"].filter(Boolean).join(", "),
        opacity: pending || (dim && !isDragging) ? 0.5 : 1,
      }}
    >
      {children({ attributes, listeners, setActivatorNodeRef, isDragging })}
    </div>
  );
}

// A row from another list is placed where it's dragged (Incoming.position),
// so the list mustn't shift its rows again to sort it.
const placed: SortingStrategy = () => null;

/**
 * The open list as one sortable tree: top-level items with their sub-items
 * under them. Dragging a row up or down moves it; dragging it sideways by an
 * indent nests it in the checklist it's dropped in or moves it out to the top
 * level (see `projectDrop` for what each spot allows). A parent drags with its
 * checklist. From the keyboard: Space picks up a focused row, the arrows move
 * and indent it, and Space drops it.
 *
 * Dragged out of its column and into another list, a row leaves this one
 * and that list makes room for it among its top-level items. Dropped there,
 * it waits, faded, while the move is confirmed (BoardDrag); it stays put
 * until then. Mouse and touch only: from the keyboard, it's the row menu's
 * Move to list.
 *
 * With the viewer's filters on, only the `shown` rows are in the list. A drop
 * lands among those: just after the row on view above it (ahead of any hidden
 * ones that follow), or just before the one below it, so hidden items keep
 * their places around it. The tree stays the real one, so a sub-item
 * always drags in its own checklist, and a row with hidden sub-items still
 * counts them, and still can't become a sub-item itself.
 */
export function DraggableItemList({
  projectId,
  groups,
  shown,
  collapsed,
  onToggleCollapsed,
  onAddItem,
  ...row
}: RowProps & {
  projectId: string;
  groups: ItemGroup[];
  /** The rows the viewer's filters leave; all when omitted. */
  shown?: ReadonlySet<string>;
  /** Parents whose sub-items are hidden. */
  collapsed: ReadonlySet<string>;
  onToggleCollapsed: (id: string) => void;
  /** Opens New item for this list, from the empty state; absent where the viewer can't add. */
  onAddItem?: () => void;
}) {
  // The order just dropped, shown until the saved rows land: held for
  // the whole transition, so the list can't flash back to the old order
  // between the action returning and the new order rendering.
  const [full, setFull] = useOptimistic(flatten(groups));
  const [, start] = useTransition();
  const saves = useItemSaves();
  const board = useBoardDrag();
  const move = useMoveItem();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [offsetX, setOffsetX] = useState(0);
  // Its row is over another list, or between lists.
  const [away, setAway] = useState(false);

  // A row from another list on its way in, and one of this list's on its
  // way out, which is gone from here meanwhile.
  const { incoming } = board;
  const entering =
    incoming?.to === projectId && incoming.from !== projectId ? incoming : null;
  const leaving =
    incoming?.from === projectId && incoming.to !== projectId ? incoming.item.id : null;
  const enteringIds = new Set(
    entering ? [entering.item.id, ...entering.children.map((c) => c.id)] : [],
  );
  const own = new Map(full.map((f) => [f.item.id, f]));
  // Everything under an item of this list, in order.
  const ownBranch = (id: string) => {
    const branch = branchOf(full, id);
    return full.filter((f) => f.item.id !== id && branch.has(f.item.id)).map((f) => f.item);
  };
  const leavingIds = leaving ? branchOf(full, leaving) : null;
  const rows: Flat[] = entering
    ? applyDrop(
        [
          ...full.filter((f) => !enteringIds.has(f.item.id)),
          { item: entering.item, parentId: null },
          ...entering.children.map((c) => ({ item: c, parentId: c.parentId })),
        ],
        entering.item.id,
        { parentId: null, position: entering.position },
      )
    : leavingIds
      ? full.filter((f) => !leavingIds.has(f.item.id))
      : full;

  // Indexed once per render: a drag re-renders on every pointer move.
  const kids = new Map<string, BoardItem[]>();
  for (const f of rows) {
    if (!f.parentId) continue;
    const siblings = kids.get(f.parentId);
    if (siblings) siblings.push(f.item);
    else kids.set(f.parentId, [f.item]);
  }
  const childrenOf = (id: string) => kids.get(id) ?? [];
  const byId = new Map([...own, ...rows.map((f) => [f.item.id, f] as const)]);
  // Each row's depth, and how many levels it and everything under it take.
  const depths = new Map<string, number>();
  for (const f of rows) depths.set(f.item.id, f.parentId ? (depths.get(f.parentId) ?? 0) + 1 : 0);
  const depthOf = (id: string) => depths.get(id) ?? 0;
  const levelsMemo = new Map<string, number>();
  const levelsOf = (id: string): number => {
    let n = levelsMemo.get(id);
    if (n === undefined) {
      n = 1 + Math.max(0, ...childrenOf(id).map((c) => levelsOf(c.id)));
      levelsMemo.set(id, n);
    }
    return n;
  };

  // Rows as shown. A dragged parent's sub-items travel with it, so they leave
  // the list while it's dragged, here or into another list.
  const carried = activeId ?? (entering && !entering.dropped ? entering.item.id : null);
  const folded = (id: string) =>
    enteringIds.has(id) ? entering?.collapsed : collapsed.has(id);
  // A task whose sub-items the viewer just hid, by hand: they stay, folding
  // shut, until they've gone (closeRows).
  const [closing, setClosing] = useState<string | null>(null);
  // Shown again some other way meanwhile (Expand all, another device), they
  // stay, as they were.
  if (closing !== null && !folded(closing)) setClosing(null);
  // Under a folded parent (unless it's folding shut), or one being dragged,
  // at any depth: hidden, and everything under it too.
  const tucked = new Set<string>();
  const visible = rows.filter((f) => {
    const p = f.parentId;
    if (p !== null && (tucked.has(p) || p === carried || (folded(p) && p !== closing))) {
      tucked.add(f.item.id);
      return false;
    }
    return enteringIds.has(f.item.id) || !shown || shown.has(f.item.id);
  });
  // The rows on view under an item, at any depth, in order.
  const visibleUnder = (id: string) => {
    const branch = branchOf(visible, id);
    return visible.filter((f) => f.item.id !== id && branch.has(f.item.id));
  };
  // Rows that stay rendered in a long list wherever it's scrolled: the one
  // being dragged, which dnd-kit needs, those on their way in, and the
  // selected one, which the movement keys start from.
  // Only a long list holding the selection follows it, so moving the
  // selection still re-renders just the rows it leaves and reaches.
  const visibleIds = visible.map((f) => f.item.id);
  const selection = useContext(SelectedItemContext);
  const selected = useSyncExternalStore(
    selection?.subscribe ?? noSubscribe,
    () => {
      const id = selection?.get() ?? null;
      return id !== null && visibleIds.length >= VIRTUAL_FROM && visibleIds.includes(id)
        ? id
        : null;
    },
    () => null,
  );
  const listEl = useRef<HTMLDivElement | null>(null);
  const virtual = useVirtualRows(
    listEl,
    visibleIds,
    new Set([...enteringIds, ...(activeId ? [activeId] : [])]),
    selected,
  );
  const treeRows: TreeRow[] = visible.map((f) => ({
    id: f.item.id,
    depth: depthOf(f.item.id),
    parentId: f.parentId,
    levels: levelsOf(f.item.id),
    collapsed: collapsed.has(f.item.id),
  }));
  const project = (active: string, over: string, dx: number) =>
    projectDrop(treeRows, active, over, Math.round(dx / INDENT));
  const projection =
    activeId && overId && !away ? project(activeId, overId, offsetX) : null;

  // The keyboard sensor and the screen-reader announcements read the drag as
  // it is now: dnd-kit announces a move in the same tick as onDragMove, before
  // this re-renders with the new offset.
  const live = useRef({
    offsetX: 0,
    away: false,
    projection,
    activeDepth: 0,
    project,
    spot: null as string | null,
    // The pointer's y during a drag, from its own listener: dnd-kit's rects
    // for the dragged row are off once it's shown in another list.
    pointerY: null as number | null,
    // A row of this list is being dragged: from its start until it's
    // dropped or cancelled.
    dragging: false,
  });
  useLayoutEffect(() => {
    live.current.projection = projection;
    live.current.project = project;
  });

  const coordinateGetter: KeyboardCoordinateGetter = (event, args) => {
    const { currentCoordinates: at } = args;
    if (event.code === "ArrowRight" || event.code === "ArrowLeft") {
      event.preventDefault();
      const p = live.current.projection;
      const depth = (p?.depth ?? 0) + (event.code === "ArrowRight" ? 1 : -1);
      if (!p || depth < p.minDepth || depth > p.maxDepth) return undefined;
      // Set the sideways offset to exactly that depth.
      return {
        x: at.x - live.current.offsetX + (depth - live.current.activeDepth) * INDENT,
        y: at.y,
      };
    }
    // Up and down move between rows of this list (the board's other lists
    // aren't reachable from the keyboard); keep the sideways offset as it
    // was, so the depth picked carries over to the new spot.
    const all = args.context.droppableContainers;
    const Rows = all.constructor as new (
      entries: Iterable<[UniqueIdentifier, DroppableContainer]>,
    ) => typeof all;
    const next = sortableKeyboardCoordinates(event, {
      ...args,
      context: {
        ...args.context,
        droppableContainers: new Rows(
          [...all].filter(
            ([, c]) => c.data.current?.projectId === projectId && c.data.current?.row,
          ),
        ),
      },
    });
    return next && { x: at.x, y: next.y };
  };

  const title = (id: UniqueIdentifier) => byId.get(String(id))?.item.title ?? "item";
  const listName = (id: string) =>
    move?.groups.flatMap((g) => g.lists).find((l) => l.id === id)?.name ?? "another list";
  function describe(active: UniqueIdentifier, over: Over | null) {
    const to = over?.data.current?.projectId as string | undefined;
    if (to && to !== projectId) return `“${title(active)}” would move to ${listName(to)}.`;
    const p = over
      ? live.current.project(String(active), String(over.id), live.current.offsetX)
      : null;
    if (!p) return `“${title(active)}” can't go here.`;
    if (!p.parentId) return `“${title(active)}” is at the top level.`;
    return `“${title(active)}” is in “${title(p.parentId)}”’s checklist.`;
  }
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up “${title(active.id)}”.`,
    onDragMove: ({ active, over }) => describe(active.id, over),
    onDragOver: ({ active, over }) => describe(active.id, over),
    onDragEnd: ({ active, over }) => `Dropped. ${describe(active.id, over)}`,
    onDragCancel: ({ active }) => `Put “${title(active.id)}” back.`,
  };
  useLayoutEffect(() => board.register(projectId, { coordinateGetter, announcements }));

  // A light tick each time the drag moves the drop spot to somewhere new (a
  // slot up or down, or nesting and un-nesting), like a native list reorder.
  // Spots it can't land on stay silent. Android only: iOS plays web haptics
  // only for a tap on a switch, never during a drag, and has no vibrate.
  function tickOnNewSpot(active: UniqueIdentifier, over: UniqueIdentifier | undefined, dx: number) {
    const p = over ? project(String(active), String(over), dx) : null;
    if (!p) return;
    const spot = `${p.parentId}|${p.position}`;
    if (spot === live.current.spot) return;
    live.current.spot = spot;
    navigator.vibrate?.(8);
  }

  // Where among another list's top-level items the row would land: before
  // or after the row it's over, by which half it's in. Over a sub-item,
  // after its checklist; over an empty list, in it. Over its own slot there,
  // where it already is.
  function spotIn(active: Active, over: Over): string | null {
    if (over.id === active.id) return board.getIncoming()?.position ?? null;
    const d = over.data.current;
    if (!d?.row) return "end";
    if (d.parentId) return `after:${d.root}`;
    const y = live.current.pointerY ?? 0;
    return y > over.rect.top + over.rect.height / 2
      ? `after:${over.id}`
      : `before:${over.id}`;
  }

  // Follows its row as it's dragged: over its own list, or away, maybe
  // into another one, which then makes room for it.
  function follow(active: Active, over: Over | null, dx: number) {
    const to = over?.data.current?.projectId as string | undefined;
    const isAway = to !== projectId;
    live.current.offsetX = dx;
    setOffsetX(dx);
    if (isAway !== live.current.away) {
      live.current.away = isAway;
      setAway(isAway);
    }
    const id = String(active.id);
    const position = to && isAway && over ? spotIn(active, over) : null;
    const now = board.getIncoming();
    if (!to || !position) {
      if (now && !now.dropped) board.setIncoming(null);
    } else if (now?.to !== to || now.position !== position) {
      const f = own.get(id);
      if (!f) return;
      board.setIncoming({
        item: f.item,
        children: ownBranch(id),
        from: projectId,
        to,
        position,
        dropped: false,
        collapsed: collapsed.has(id),
        row,
      });
      navigator.vibrate?.(8);
    }
    if (!isAway) tickOnNewSpot(active.id, over?.id, live.current.offsetX);
  }

  function reset() {
    setActiveId(null);
    setOverId(null);
    setOffsetX(0);
    setAway(false);
    live.current.away = false;
    live.current.dragging = false;
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const id = String(active.id);
    if (live.current.away) {
      reset();
      const now = board.getIncoming();
      if (now && !now.dropped && now.from === projectId && move) {
        // It waits there, faded, for the move's confirmation (BoardDrag).
        board.setIncoming({ ...now, dropped: true });
        navigator.vibrate?.(15);
        move.open(now.item, now.to, now.position);
      } else {
        board.setIncoming(null);
      }
      return;
    }
    let target = over ? project(id, String(over.id), live.current.offsetX) : null;
    reset();
    // First among the rows on view isn't first in the list when the filters
    // hide some above it: land just before the sibling on view below instead.
    if (shown && target?.position === "top") {
      const branch = branchOf(visible, id);
      const below = visible.find((f) => !branch.has(f.item.id) && f.parentId === target?.parentId);
      if (below) target = { ...target, position: `before:${below.item.id}` };
    }
    const from = own.get(id);
    if (!over || !target || !from) return;
    const sameParent = target.parentId === from.parentId;
    // Dropped where it started.
    if (sameParent && over.id === active.id) return;

    // A firmer tap as it lands somewhere new.
    navigator.vibrate?.(15);
    start(async () => {
      setFull(applyDrop(full, id, target));
      await runAction(
        sameParent
          ? saves.reorderItem(id, target.position)
          : saves.setItemParent(id, target.parentId, target.position),
        `move “${from.item.title}”`,
      );
    });
  }

  // Only drags of this list's own rows, wherever they're shown.
  const mine = (active: Active) => active.data.current?.home === projectId;
  // dnd-kit can report one last move after the drop, as on iOS when the
  // board scrolls under the finger: following it would take the row away
  // again and leave the board unsnapped.
  const following = (active: Active) => mine(active) && live.current.dragging;
  useDndMonitor({
    onDragStart({ active, activatorEvent }) {
      if (!mine(active)) return;
      live.current.dragging = true;
      live.current.pointerY = getEventCoordinates(activatorEvent)?.y ?? null;
      const id = String(active.id);
      setActiveId(id);
      setOverId(id);
      live.current.offsetX = 0;
      live.current.activeDepth = depthOf(id);
      // Where it sits now, among the rows as the drag shows them: without
      // what's under it, which leaves the list on this re-render.
      const branch = branchOf(visible, id);
      const home = projectDrop(
        treeRows.filter((r) => r.id === id || !branch.has(r.id)),
        id,
        id,
        0,
      );
      live.current.spot = home && `${home.parentId}|${home.position}`;
      // A tick under the finger when a long-press picks the row up
      // (where the browser supports it; Safari doesn't).
      if (!(activatorEvent instanceof KeyboardEvent)) navigator.vibrate?.(10);
    },
    onDragMove({ active, over, delta }: DragMoveEvent) {
      if (following(active)) follow(active, over, delta.x);
    },
    onDragOver({ active, over, delta }) {
      if (!following(active)) return;
      setOverId(over ? String(over.id) : null);
      follow(active, over, delta.x);
    },
    onDragEnd(event) {
      if (mine(event.active)) onDragEnd(event);
    },
    onDragCancel({ active }) {
      if (!mine(active)) return;
      reset();
      board.setIncoming(null);
    },
  });

  // Follow the pointer while a row of this list is dragged, ahead of
  // dnd-kit's own listeners (capture), so its events read where it is now.
  const dragging = activeId !== null && move !== null;
  useEffect(() => {
    if (!dragging) return;
    const follow = (e: PointerEvent | TouchEvent) => {
      live.current.pointerY = getEventCoordinates(e)?.y ?? live.current.pointerY;
    };
    window.addEventListener("pointermove", follow, true);
    window.addEventListener("touchmove", follow, true);
    return () => {
      window.removeEventListener("pointermove", follow, true);
      window.removeEventListener("touchmove", follow, true);
    };
  }, [dragging]);

  // Away from its column, the board stops snapping to columns, so it can
  // scroll smoothly under the card.
  useEffect(() => {
    if (!away) return;
    const rail = columnEl(projectId)?.closest<HTMLElement>(".kanban-rail");
    if (!rail) return;
    rail.style.scrollSnapType = "none";
    return () => {
      rail.style.scrollSnapType = "";
    };
  }, [away, projectId]);
  // Moved: once the refresh has taken it out of this list, the list it went
  // to has the real row, which takes the waiting one's place and fades in.
  const gone = leaving !== null && incoming?.dropped === true && !own.has(leaving);
  useEffect(() => {
    if (gone) board.setIncoming(null);
  }, [gone, board]);
  // A row from another list over this one lights it up.
  const lit = entering !== null && !entering.dropped;
  useEffect(() => {
    const el = lit ? columnEl(projectId) : undefined;
    if (!el) return;
    el.dataset.dropTarget = "";
    return () => {
      delete el.dataset.dropTarget;
    };
  }, [lit, projectId]);

  // The list itself takes a row from another list when it has none.
  const { setNodeRef: setListRef } = useDroppable({
    id: `list:${projectId}`,
    data: { projectId },
  });
  // Stable, so dnd-kit keeps observing the list for the length of a drag.
  const setListEl = useCallback(
    (el: HTMLDivElement | null) => {
      setListRef(el);
      listEl.current = el;
    },
    [setListRef],
  );

  // A task whose sub-items the viewer just showed, by hand: once they're on
  // the page, they open into view under it, the way a Fold opens.
  const opening = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = opening.current;
    if (id === null || folded(id)) return;
    opening.current = null;
    // Each row's place in the list, which carries the gap above it.
    const rowEl = (rowId: string) =>
      listEl.current
        ?.querySelector(`[data-row-id="${rowId}"]`)
        ?.closest<HTMLElement>("[data-list-index]") ?? null;
    const parent = rowEl(id);
    if (!parent) return;
    // Not cancelled by the next render, which the save brings mid-scroll: it
    // ends by itself.
    openRows(
      parent,
      visibleUnder(id).flatMap((c) => rowEl(c.item.id) ?? []),
    );
  });

  useLayoutEffect(() => {
    if (closing === null) return;
    const rowEl = (rowId: string) =>
      listEl.current
        ?.querySelector(`[data-row-id="${rowId}"]`)
        ?.closest<HTMLElement>("[data-list-index]") ?? null;
    const parent = rowEl(closing);
    const subs = parent ? visibleUnder(closing).flatMap((c) => rowEl(c.item.id) ?? []) : [];
    // Reopened before they've gone, they're put back as they were.
    return closeRows(parent ?? document.body, subs, () => setClosing(null));
    // Only as it starts closing: its rows are the ones on the page then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  const active = activeId ? own.get(activeId) : undefined;
  // How far in the dragged card sits: the depth it would land at, or its own
  // where it can't land; flush away from its list.
  const shift = away ? 0 : (projection?.depth ?? (activeId ? depthOf(activeId) : 0)) * INDENT;
  // The card moves only up and down in its list; sideways it snaps to the
  // depth it would land at, rather than sliding freely. Away from its list it
  // follows the pointer.
  const lockX: Modifier = ({ transform }) => (away ? transform : { ...transform, x: 0 });
  // What follows the pointer: the row, with a parent's checklist, lifted off
  // the list (scaled up with a deep shadow) until it's dropped. Drawn by the
  // list it's from, wherever it goes, even once that list is empty without it.
  // Into the body: a column's content-visibility (globals.css) contains
  // everything in it, even on screen, so a fixed element in there would be
  // placed from the column instead of the viewport, and clipped to it.
  const overlay =
    board.source === projectId &&
    createPortal(
      <DragOverlay modifiers={[lockX]} dropAnimation={dropAnimation}>
        {active && (
          // Full width, like the row's sortable node, with the card indented
          // inside: the drop glides this box onto that node, so an indented
          // card lands indented instead of sliding out to the left.
          <div
            className="transition-[padding] duration-200 ease-out"
            style={{ paddingLeft: shift }}
          >
            <div
              // The column's own background, so rows under a parent's checklist
              // don't show through the gaps between its rows.
              // Grabbing over everything in it, overriding the row's pointer.
              className="cursor-grabbing rounded-lg **:cursor-grabbing! bg-white shadow-xl transition-[scale,box-shadow] duration-200 ease-out in-[.dnd-dropping]:scale-100! in-[.dnd-dropping]:shadow-none motion-safe:scale-[1.03] motion-safe:animate-[lift_150ms_ease-out] dark:bg-neutral-900"
            >
              {ownBranch(active.item.id).length === 0 ? (
                rowFor(row, active.item)
              ) : (
                <ItemGroupView
                  {...row}
                  group={nestItems([active.item, ...ownBranch(active.item.id)])[0]}
                  collapsed={collapsed.has(active.item.id)}
                  shown={shown}
                />
              )}
            </div>
          </div>
        )}
      </DragOverlay>,
      document.body,
    );

  if (rows.length === 0 && !onAddItem) {
    return (
      <>
        <EmptyState ref={setListRef} variant="column">
          Nothing here yet.
        </EmptyState>
        {overlay}
      </>
    );
  }
  if (rows.length === 0) {
    return (
      <>
        {/* The whole card is a pointer target, like the board's Add list column;
            the button inside is the keyboard one, and its click bubbles up here. */}
        <EmptyState
          ref={setListRef}
          variant="column"
          onClick={onAddItem}
          className="group/add-item flex cursor-pointer flex-col items-center gap-2 transition-colors hover:border-neutral-300 dark:hover:border-neutral-700"
        >
          <p>Nothing to do yet.</p>
          <Button
            variant="outline"
            size="xs"
            // Dark like an item row, so it sits below the card, not on it, and in
            // its hover state while the card is hovered.
            className="dark:bg-neutral-900 group-hover/add-item:bg-muted group-hover/add-item:text-foreground dark:group-hover/add-item:bg-neutral-800"
          >
            <Plus />
            Add item
          </Button>
        </EmptyState>
        {overlay}
      </>
    );
  }
  if (visible.length === 0 && !activeId) {
    return (
      <>
        <EmptyState ref={setListRef} variant="column" className="py-4">
          Nothing here for your filters.
        </EmptyState>
        {overlay}
      </>
    );
  }

  // The sibling above each row, for the row menu's "Sub-item of", where it
  // and everything under it fit one level down.
  const above = new Map<string, BoardItem>();
  const lastAt: BoardItem[] = [];
  for (const f of visible) {
    const d = depthOf(f.item.id);
    const prev = lastAt[d];
    if (prev && depthOf(f.item.id) + 1 + levelsOf(f.item.id) <= MAX_LEVELS) above.set(f.item.id, prev);
    lastAt[d] = f.item;
    lastAt.length = d + 1;
  }

  // Each row's tree lines, from the rows in the order they're shown:
  // mid-drag, the dragged row's slot sits where it would land, under the
  // parent it would land in, and the rows around it shift to make room. So
  // the lines run through the slot, and are already right when it lands.
  const activeAt = activeId && !away ? visible.findIndex((f) => f.item.id === activeId) : -1;
  const overAt = overId ? visible.findIndex((f) => f.item.id === overId) : -1;
  const shownRows = (
    activeAt !== -1 && overAt !== -1 ? arrayMove(visible, activeAt, overAt) : visible
  ).map((f) => ({
    id: f.item.id,
    depth: f.item.id === activeId && projection ? projection.depth : depthOf(f.item.id),
  }));
  // Whether a sibling follows each row, before anything shallower: its
  // line carries on down past it, and past everything under it.
  const carriesOn = new Array<boolean>(shownRows.length);
  const seen: boolean[] = [];
  for (let i = shownRows.length - 1; i >= 0; i--) {
    const d = shownRows[i].depth;
    carriesOn[i] = seen[d] ?? false;
    seen[d] = true;
    seen.length = d + 1;
  }
  const treeLines = new Map<string, { own?: string; through: number[] }>();
  const lastRowAt: number[] = [];
  shownRows.forEach((r, i) => {
    lastRowAt[r.depth] = i;
    lastRowAt.length = r.depth + 1;
    treeLines.set(r.id, {
      own: r.depth === 0 ? undefined : carriesOn[i] ? `${BRANCH} ${TRUNK}` : BRANCH,
      // The lines of the items above it that carry on past it: one level each.
      through: lastRowAt.slice(1, r.depth).flatMap((at, k) => (carriesOn[at] ? [k + 1] : [])),
    });
  });

  // A row, as dnd-kit's sortable item.
  const rowView = (f: Flat, index: number) => {
    const { item } = f;
    const isActive = item.id === activeId;
    const isEntering = enteringIds.has(item.id);
    // A row from another list shows its own ref and people.
    const rp = isEntering && entering ? entering.row : row;
    const children = childrenOf(item.id);
    const parent = f.parentId ? byId.get(f.parentId) : undefined;
    const prev = above.get(item.id);
    // Room for a new item above it and everything under it.
    const canAddParent = !isEntering && depthOf(item.id) + 1 + levelsOf(item.id) <= MAX_LEVELS;
    let root = item.id;
    for (let p = f.parentId; p; p = byId.get(p)?.parentId ?? null) root = p;
    const node = (drag: RowDrag) =>
      rowFor(rp, item, {
        drag,
        parentTitle: parent?.item.title,
        // Out one level: to its parent's parent, or the top level.
        moveOutTo: parent?.parentId ?? null,
        nestUnder: prev && !isEntering ? { id: prev.id, title: prev.title } : undefined,
        onOpenItem: canAddParent ? rp.onOpenDetail : undefined,
        checklist:
          children.length > 0
            ? {
                ...progress(children),
                expanded: !folded(item.id),
                onToggle: () => {
                  if (folded(item.id)) {
                    opening.current = item.id;
                    holdScroll(listEl.current);
                  }
                  // Another checklist's close carries on.
                  setClosing((c) => (folded(item.id) ? (c === item.id ? null : c) : item.id));
                  onToggleCollapsed(item.id);
                },
              }
            : undefined,
      });
    const lines = treeLines.get(item.id);
    return (
      <Sortable
        key={item.id}
        id={item.id}
        data={{
          projectId,
          home: isEntering && entering ? entering.from : projectId,
          row: true,
          parentId: f.parentId,
          root,
        }}
        dim={activeId !== null && !away}
        pending={isEntering && entering?.dropped === true}
        at={index + 1}
        of={visible.length}
      >
        {(drag) => {
          // The dragged row stays in the list as the drop placeholder,
          // indented to the depth it would land at.
          const depth = isActive ? (projection?.depth ?? depthOf(item.id)) : depthOf(item.id);
          // The same elements at every depth, so a row that's nested or
          // moved out keeps its DOM node, and keyboard focus with it.
          return (
            <div className="relative" style={indentStyle(depth)}>
              {lines?.through.map((level) => (
                <span
                  key={level}
                  aria-hidden
                  // Under the checkbox of the item `level` levels in, down
                  // through this row and the gap below it.
                  className="absolute top-0 -bottom-1.5 border-l-2 border-neutral-200 dark:border-neutral-700"
                  style={{ left: INDENT * (level - depth) }}
                />
              ))}
              <div className={`in-[.dnd-landing]:*:invisible ${lines?.own ?? ""}`}>{node(drag)}</div>
            </div>
          );
        }}
      </Sortable>
    );
  };

  // The overlay sits in the same place in every branch, so it stays mounted
  // (and keeps its drop animation) when the list empties mid-drag.
  return (
    <>
      <div ref={setListEl}>
        <SortableContext
          items={visible.map((f) => f.item.id)}
          strategy={entering ? placed : verticalListSortingStrategy}
        >
          {/* flow-root: the first row's margin, the space of the rows above
              it, stays inside; collapsing through, it would move the list's
              own top, which is where the rows are measured from. */}
          <div role="list" className="flow-root" style={{ paddingBottom: virtual.below }}>
            {virtual.rows.map(({ index, above }) => (
              <div
                key={visible[index].item.id}
                ref={virtual.measure}
                data-index={index}
                data-list-index={index}
                style={{ marginTop: above }}
              >
                {rowView(visible[index], index)}
              </div>
            ))}
          </div>
        </SortableContext>
      </div>
      {overlay}
    </>
  );
}
