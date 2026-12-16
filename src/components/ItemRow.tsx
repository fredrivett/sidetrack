"use client";

import type { DraggableAttributes, DraggableSyntheticListeners } from "@dnd-kit/core";
import {
  Armchair,
  Bell,
  BellOff,
  CalendarCheck,
  Calendar1,
  CalendarDays,
  CalendarFold,
  CalendarPlus,
  CalendarRange,
  CalendarX,
  Check,
  ChevronRight,
  CircleX,
  CornerLeftUp,
  Copy,
  Eye,
  Link2,
  History,
  IndentDecrease,
  IndentIncrease,
  ListChecks,
  ListTree,
  type LucideIcon,
  MessageSquare,
  Rainbow,
  Sofa,
  Sparkles,
  TextAlignStart,
  Trash2,
  UserRound,
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useContext,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import { modifierSymbol } from "@/lib/keyboard";
import { addDays, dayOf, type Due, localDate, localDay, type QuickDueLabel, quickDues, sameDue, spanDates } from "@/lib/time";
import { Calendar } from "@/components/ui/calendar";
import {
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {
  createDropdownMenuHandle,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createPopoverHandle, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { CancelItemDialog, CancelledChip } from "./CancelItem";
import { NewParentDialog } from "./NewParentDialog";
import { Kbd } from "@/components/ui/kbd";
import { toggleAssignee } from "@/lib/assignees";
import { formatItemRef } from "@/lib/itemRef";
import { itemPath } from "@/lib/links";
import { sameContent } from "@/lib/same-content";
import { repeatOf } from "@/lib/repeat";
import { AssigneeOptions } from "./AssigneeOptions";
import { LabelBadge, useListLabels } from "./Labels";
import { MoveToListContextMenu, MoveToListItems, useMoveItem } from "./MoveItem";
import { useCloseRowMenu, useRowMenu } from "./RowMenu";
import { DueBadge, SomedayBadge, WaitingBadge } from "./DueBadge";
import { PrLink } from "./PrLink";
import { ProjectIcon } from "./ProjectIcon";
import { RepeatBadge } from "./RepeatBadge";
import { RepeatPicker } from "./RepeatPicker";
import { useToday } from "./use-day-start";
import { LingeringContext, useHold } from "./use-lingering";
import { toast } from "sonner";
import {
  NAV_KEYS,
  rowAfterDelete,
  SelectedItemContext,
  useItemShortcuts,
  useRowSelection,
} from "./useItemShortcuts";
import { useOptimisticAssignees } from "./use-optimistic-assignees";
import { useItemChanges } from "./use-optimistic-items";
import { useCopyItemRef } from "./useCopyItemRef";
import { useCopyLink } from "./useCopyLink";
import { useFollowing } from "./follows";
import { agentLabel, AvatarStack, assigneeNames } from "./UserAvatar";
import { useAgentAssignment, useItemAgents } from "./agent-sessions";
import { useItemSaves } from "./item-saves";
import { useListAccess } from "./list-access";
import { runAction } from "./run-action";

/**
 * A row's tag that opens a quick menu to change it: a shade darker (lighter
 * in dark mode) on hover and while its menu is open, so it reads as
 * something to press. The shade is a layer over the tag, so it shows on
 * every tag's own colour, red and amber dates included. It fades its colour,
 * not its opacity: an opacity fade puts the tag on its own layer while it
 * runs, and on a Mac its text and icon shift a fraction of a pixel, so the
 * tag wobbles.
 */
const TAG =
  "relative inline-flex max-w-full gap-1 rounded outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded after:transition-colors hover:after:bg-black/6 focus-visible:ring-2 focus-visible:ring-neutral-400 aria-disabled:pointer-events-none data-popup-open:after:bg-black/6 dark:hover:after:bg-white/10 dark:data-popup-open:after:bg-white/10";

type TagMenu = "list" | "due" | "repeat" | "labels";

/** Drag wiring from the sortable wrapper that owns this row (see DraggableItemList). */
export type RowDrag = {
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
  /** The row itself, so Space on its checkbox or title doesn't pick it up. */
  setActivatorNodeRef: (el: HTMLElement | null) => void;
  isDragging: boolean;
};

/**
 * A parent's checklist progress, and whether its sub-items are showing.
 * Without `onToggle` none of them are on view to show or hide, as on the
 * Brief when they're all in other sections, so it's just the count.
 */
export type RowChecklist = {
  done: number;
  total: number;
  expanded: boolean;
  onToggle?: () => void;
};

type ItemRowProps = {
  item: BoardItem;
  prefix: string;
  assignees: AssigneeView[];
  viewerId: string;
  /** Present when the row can be dragged. */
  drag?: RowDrag;
  checklist?: RowChecklist;
  /** The task this row can become a sub-item of (the one above it). */
  nestUnder?: { id: string; title: string };
  /** For a sub-item, its parent's title (offers "Move out of …"). */
  parentTitle?: string;
  /** Where "Move out of …" puts it: its parent's parent, or null for the top level. */
  moveOutTo?: string | null;
  /** A sub-item's parent title, shown below its title in views across lists. */
  context?: string;
  /** The item's list, as the first tag, in views that don't group by list. */
  list?: { name: string; icon: string | null; homepageUrl: string | null };
  /** A word on why it shows where it does, such as Rewind's "Added today". */
  reason?: string;
  onOpenDetail: () => void;
  /**
   * Opens another item, such as a parent just added for this one. Where it's
   * given (a list), a top-level task without sub-items offers "New parent…".
   */
  onOpenItem?: (item: BoardItem) => void;
};

/**
 * An item's card. Memoized on what it shows, so a board render that leaves
 * an item as it was, such as a menu opening elsewhere or a refresh that
 * returns the same item, skips its row. Its callbacks always reach the
 * latest handlers its list passed, though the row itself may not re-render.
 */
export function ItemRow(props: ItemRowProps) {
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const [handlers] = useState(() => ({
    onOpenDetail: () => latest.current.onOpenDetail(),
    onOpenItem: (item: BoardItem) => latest.current.onOpenItem?.(item),
    onToggleChecklist: () => latest.current.checklist?.onToggle?.(),
  }));
  const { checklist } = props;
  return (
    <MemoItemRow
      {...props}
      onOpenDetail={handlers.onOpenDetail}
      onOpenItem={props.onOpenItem && handlers.onOpenItem}
      checklist={checklist && { ...checklist, onToggle: checklist.onToggle && handlers.onToggleChecklist }}
    />
  );
}

function ItemRowView({
  item,
  prefix,
  assignees,
  viewerId,
  drag,
  checklist,
  nestUnder,
  parentTitle,
  moveOutTo = null,
  context,
  list,
  reason,
  onOpenDetail,
  onOpenItem,
}: ItemRowProps) {
  const isDragging = drag?.isDragging ?? false;
  const [pending, start] = useTransition();
  const changes = useItemChanges();
  const saves = useItemSaves();
  // A viewer or commenter sees the row, opens it and copies its ref; nothing else.
  const canEdit = useListAccess(item.projectId) === "edit";
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [dueOpen, setDueOpen] = useState(false);
  // A board has hundreds of rows, and a menu costs more to mount than the row
  // around it, so the assignee and D menus wait until they could be used:
  // the pointer reaching the row, or the menu opening. They stay mounted
  // after, so later opens and closes animate as usual.
  const [menusWanted, setMenusWanted] = useState(false);
  const assignMenu = menusWanted || assignOpen;
  const [dueMenu, setDueMenu] = useState(false);
  const dueAnchor = useRef<HTMLDivElement>(null);
  // The D menu opens by the avatar from the shortcut, or under the due tag.
  const [dueVia, setDueVia] = useState<"key" | "tag">("key");
  // Each tag opens a quick menu to change it (the due tag, the D menu):
  // one menu per kind, its triggers the tags, mounted with the row's others.
  const [handles] = useState(() => ({
    list: createDropdownMenuHandle(),
    due: createDropdownMenuHandle(),
    labels: createDropdownMenuHandle(),
    repeat: createPopoverHandle(),
  }));
  const [listOpen, setListOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const move = useMoveItem();
  // Not for an item in an archived list, which isn't a move target.
  const canMove = !!move?.groups.some((g) => g.lists.some((l) => l.id === item.projectId));
  // The item the arrow keys selected owns the shortcuts while there is one;
  // otherwise the hovered item does.
  const selection = useContext(SelectedItemContext);
  const { selected, owns } = useRowSelection(selection, item.id, hovered);
  // ⌫ asks first: the row turns red until a second ⌫ deletes it, or it stops
  // owning the shortcuts.
  const [keyDelete, setKeyDelete] = useState(false);
  if (keyDelete && !owns) setKeyDelete(false);
  const today = useToday();
  // The board's right-click menu, while it's this row's (RowMenus).
  const rowRef = useRef<HTMLDivElement | null>(null);
  const setActivator = drag?.setActivatorNodeRef;
  const setRowRef = useCallback(
    (el: HTMLDivElement | null) => {
      rowRef.current = el;
      setActivator?.(el);
    },
    [setActivator],
  );
  const menu = useRowMenu(rowRef);
  const closeMenu = useCloseRowMenu();
  if (confirmingDelete && !menu?.open) setConfirmingDelete(false);
  // While the viewer is on the row or one of its menus, a change that takes
  // it out of the view leaves it in place until they move on (useLingering).
  const [cancelOpen, setCancelOpen] = useState(false);
  const [newParentOpen, setNewParentOpen] = useState(false);
  useHold(
    [item.id],
    hovered ||
      selected ||
      assignOpen ||
      dueOpen ||
      listOpen ||
      labelsOpen ||
      repeatOpen ||
      !!menu?.open ||
      cancelOpen ||
      newParentOpen,
  );
  const lingering = useContext(LingeringContext).has(item.id);

  // Clicking anywhere on the row opens the detail dialog, but a drag must not.
  // Track whether dnd-kit treated this gesture as a drag (per its sensors'
  // activation constraints) and swallow the click that follows a drop.
  const draggedRef = useRef(false);
  useEffect(() => {
    if (isDragging) draggedRef.current = true;
  }, [isDragging]);
  const completed = item.completedAt !== null;
  // Closed without being done: an ✕, a dashed strike and a Cancelled chip.
  const cancelled = completed && item.cancelled;
  // A right-click on its dot opens the dot's own menu, for someone who can
  // change it; a cancelled item's dot, like a row, has the row's.
  const dotMenu = menu?.part === "check" && canEdit && !cancelled;
  // Where it's offered (onOpenItem), the list has checked there's room for
  // a new level above it.
  const canAddParent = onOpenItem !== undefined;
  const repeat = repeatOf(item);
  const listLabels = useListLabels(item.projectId);
  // Its labels ahead of the server, as the dialog's (rule 3).
  const [labels, showLabels] = useOptimistic(item.labels);
  const [, startLabels] = useTransition();
  // The labels menu offers the list's labels, archived ones only while on it.
  const labelOptions = listLabels.filter((l) => l.archivedAt === null || labels.includes(l.name));
  const { commentCount, prLinks } = item;
  const ref = formatItemRef(prefix, item.number);
  // Shown in the list's member order, so joint items line up across rows.
  const { assigneesById, setAssignees } = useOptimisticAssignees([item]);
  const assigneeIds = assigneesById[item.id];
  const assigned = assignees.filter((a) => assigneeIds.includes(a.userId));
  const canAssignSelf = useMemo(
    () => assignees.some((a) => a.userId === viewerId),
    [assignees, viewerId],
  );
  // Agents working on it lead the stack, ahead of the people assigned.
  const agents = useItemAgents(item);
  const { agentOptions, setAgent } = useAgentAssignment(item, start);
  // The latest progress note of an agent working on it now, so the row shows
  // how it's going. An idle agent's note is old news: it shows in the detail.
  const update = agents
    .filter((a) => a.status === "working" && a.session.note)
    .sort((a, b) => b.session.lastActiveAt - a.session.lastActiveAt)[0];

  // ⌘./Ctrl+. copies the ref while the card is hovered (Linear's shortcut),
  // deferring to an open detail dialog so we don't copy the wrong ref. The
  // card shows no ref to update, so the shortcut confirms with a toast.
  const follows = useFollowing(item);
  const following = follows?.following ?? false;
  const { copied, copy } = useCopyItemRef(ref, {
    active: owns,
    deferToDialog: true,
    toast: true,
  });
  const { copied: linkCopied, copy: copyLink } = useCopyLink(itemPath(item.id));

  function toggle() {
    changes.setCompleted(item, !completed);
  }
  function del() {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    changes.deleteItem(item);
  }
  function setParent(parentId: string | null) {
    changes.setParent(item, parentId);
  }
  const assign = useCallback(
    (ids: string[]) => setAssignees(item.id, ids),
    [setAssignees, item.id],
  );
  // Held: the row dims until the new date lands. Clearing Someday brings it
  // back undated.
  function setDue(due: Due | null) {
    start(async () => {
      await runAction(
        saves.updateItem(item.id, due ?? (item.somedayAt !== null ? { someday: false } : { dueDate: null })),
        `change the due date of “${item.title}”`,
      );
    });
  }
  function setLabels(names: string[]) {
    startLabels(async () => {
      showLabels(names);
      await runAction(saves.updateItem(item.id, { labels: names }), `change the labels of “${item.title}”`);
    });
  }
  // Held, as from the dialog's Repeat chip.
  function setRepeat(next: ReturnType<typeof repeatOf>) {
    start(async () => {
      await runAction(saves.updateItem(item.id, { repeat: next }), `change how “${item.title}” repeats`);
    });
  }
  // Which day it was done (ticking it off first when it's open): held, like
  // a date. Moved off today, it leaves the Brief once it lands.
  // Open, it's ticked off first, which asks about the open work under it as
  // a tick does.
  async function setDoneOn(day: string) {
    closeMenu();
    const subItems = item.completedAt === null ? await changes.askSubItems(item) : "close";
    if (!subItems) return;
    start(async () => {
      await runAction(saves.setCompletedOn(item.id, day, subItems), `change when “${item.title}” was done`);
    });
  }
  // Held like a date, since it is one: an answer to "when".
  function setSomeday() {
    start(async () => {
      await runAction(saves.updateItem(item.id, { someday: true }), `move “${item.title}” to Someday`);
    });
  }
  const openPicker = useCallback(() => setAssignOpen(true), []);
  const openCancel = useCallback(() => setCancelOpen(true), []);
  // I adds you, or takes you off if you're already on it, leaving anyone else.
  const toggleMe = useCallback(() => {
    assign(toggleAssignee(assigneeIds, viewerId));
    setAssignOpen(false);
  }, [assign, assigneeIds, viewerId]);

  const openDue = useCallback(() => {
    setDueVia("key");
    setDueMenu(true);
    setDueOpen(true);
  }, []);
  const toggleDone = useCallback(
    () => changes.setCompleted(item, item.completedAt === null),
    [changes, item],
  );
  const keyDel = useCallback(() => {
    if (keyDelete) {
      toast.dismiss(`delete-${item.id}`);
      // The selection moves on to the next item, as it leaves.
      if (selected) selection?.select(rowAfterDelete(item.id));
      changes.deleteItem(item);
      return;
    }
    setKeyDelete(true);
    toast(`Press ⌫ again to delete “${item.title}”`, { id: `delete-${item.id}` });
  }, [changes, item, keyDelete, selected, selection]);

  // Linear-style shortcuts: A opens the picker, I toggles me, D the due date,
  // X ticks it, ⌫ deletes. Armed while the card is hovered or selected, and
  // kept armed while the picker is open so the I hint on the "me" row works
  // there too — opening the picker drops `hovered` (its modal backdrop
  // swallows the pointer), so we OR in `assignOpen`. Deferred to an open
  // detail dialog so we don't act on the wrong item.
  useItemShortcuts({
    active: owns || assignOpen,
    deferToDialog: true,
    onOpenPicker: canEdit ? openPicker : undefined,
    onAssignToMe: canEdit && canAssignSelf ? toggleMe : undefined,
    onDue: canEdit && today ? openDue : undefined,
    onToggleDone: canEdit ? toggleDone : undefined,
    onCancel: canEdit && !cancelled ? openCancel : undefined,
    onDelete: canEdit ? keyDel : undefined,
    // ↵ only on the selected item, not one the pointer happens to rest on.
    onOpen: selected ? onOpenDetail : undefined,
  });

  function openDetail() {
    // The click that fires after a drop must not open the dialog.
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    onOpenDetail();
  }

  // The assignees' button, the same before its menu mounts as after, when
  // it's the menu's trigger.
  const assigneeButton = {
    "aria-label": [
      agents.length ? `${agents.map(agentLabel).join(", ")} on it` : "",
      assigned.length ? `Assigned to ${assigneeNames(assigned)}` : "",
      assigned.length ? "Change assignees" : "Assign",
    ]
      .filter(Boolean)
      .join(". "),
    disabled: pending,
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onKeyDown: leaveArrowsToBoard,
    className:
      assigned.length || agents.length
        ? "flex rounded-full outline-none transition focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:opacity-50"
        : "rounded p-1 text-neutral-300 opacity-0 transition hover:bg-neutral-100 hover:text-neutral-600 group-hover:opacity-100 data-[popup-open]:opacity-100 disabled:opacity-50 dark:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-300 [@media(hover:none)]:hidden",
  };
  const assigneeFace =
    assigned.length || agents.length ? (
      <AvatarStack users={assigned} agents={agents} size={20} unfurl />
    ) : (
      <UserRound className="size-4" />
    );

  // A tag, pressed to change it in a quick menu once the row's menus can
  // mount; until then, and for someone who can't change it, just the tag.
  const tagMenus = canEdit && menusWanted;
  function tag(menu: TagMenu, title: string, badge: React.ReactNode) {
    if (!tagMenus || (menu === "list" && !canMove) || (menu === "due" && !today)) return badge;
    const props = {
      title,
      className: TAG,
      // Labels save optimistically; the rest hold the row while they save.
      "aria-disabled": (menu !== "labels" && pending) || undefined,
      onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        if (menu === "due") setDueVia("tag");
      },
      onKeyDown: leaveArrowsToBoard,
      children: badge,
    };
    return menu === "repeat" ? (
      <PopoverTrigger handle={handles.repeat} {...props} />
    ) : (
      <DropdownMenuTrigger handle={handles[menu]} {...props} />
    );
  }

  return (
    // Item actions live in a right-click menu rather than a ⋯ button, so the
    // row stays checkbox, title, avatar with nothing reserving space beside
    // them. The board has the one menu (RowMenus); this row fills it in.
    <>
      <div
        style={{ opacity: pending ? 0.7 : 1, WebkitTouchCallout: "none" }}
        {...(drag && canEdit ? drag.attributes : {})}
        {...(drag && canEdit ? drag.listeners : {})}
        ref={setRowRef}
        onPointerDownCapture={() => {
          draggedRef.current = false;
        }}
        data-item-row={item.id}
        data-parent-id={item.parentId ?? undefined}
        data-selected={selected || undefined}
        data-lingering={lingering || undefined}
        onPointerEnter={() => {
          setHovered(true);
          setMenusWanted(true);
        }}
        onPointerLeave={() => setHovered(false)}
        // Tabbing in reaches the tags, which need their menus.
        onFocusCapture={() => setMenusWanted(true)}
        onClick={openDetail}
        // Pointer everywhere, like the title button and controls inside it:
        // a click opens the item, and the lifted card shows grabbing once a
        // drag starts.
        className={`group relative flex cursor-pointer select-none items-start gap-2 rounded-lg border border-neutral-200 bg-white p-2 outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 data-selected:ring-2 data-selected:ring-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 ${
          keyDelete ? "ring-2 ring-destructive! " : ""
        }${
          // Leaving the view once the viewer moves on (useLingering): a
          // dashed outline, as for what isn't settled, its text untouched,
          // since it can still be changed.
          lingering && !isDragging
            ? "border-dashed border-neutral-300! bg-transparent! dark:border-neutral-700! "
            : ""
        }${
          drag ? "touch-manipulation" : ""
        } ${
          // While dragged, the row stays behind as the empty slot it would
          // drop into: same size, its content hidden.
          isDragging
            ? "border-dashed border-neutral-300 bg-neutral-100 *:invisible dark:border-neutral-700 dark:bg-neutral-800/50"
            : ""
        }`}
      >
        {/* The wrapper stops the click, not the Checkbox: Base UI forwards it
            to a hidden sibling <input>, whose click would also bubble to the
            row and open the detail dialog. mt-0.5 centres the 16px circle on
            the title's 20px first line. */}
        <span className="mt-0.5 flex" data-check-menu onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={completed}
            cancelled={cancelled}
            onShiftClick={canEdit && !cancelled ? openCancel : undefined}
            title={canEdit && !cancelled ? `${completed ? "Mark as not done" : "Complete"} (X) · Shift-click to cancel (⇧X)` : undefined}
            onCheckedChange={toggle}
            readOnly={!canEdit}
            aria-label={
              cancelled
                ? canEdit ? "Reopen" : "Cancelled"
                : canEdit ? (completed ? "Uncomplete" : "Complete") : completed ? "Done" : "Not done"
            }
          />
        </span>

        <div className="min-w-0 flex-1 space-y-0.5">
          {/* Keyboard-focusable affordance for opening the detail dialog; the
              click bubbles to the row's onClick so mouse and keyboard share the
              same drag-guarded handler. */}
          <button type="button" className="block w-full space-y-0.5 text-left">
            <span
              className={`block w-full break-words text-sm ${
                completed ? "text-neutral-400" : ""
              }`}
            >
              {/* Struck through on its own, so the line stops at the title. */}
              <span className={completed ? "line-through" : undefined}>
                {item.title}
              </span>
              {/* Inline after the last word, so it marks a description
                  without adding a line to the row. The no-break space keeps it
                  from wrapping onto a line of its own. */}
              {item.description?.trim() && (
                <span className="whitespace-nowrap">
                  {"\u00a0"}
                  <TextAlignStart
                    role="img"
                    aria-label="Has description"
                    className="ml-0.5 inline size-3.5 -translate-y-px text-neutral-400"
                  />
                </span>
              )}
              {commentCount > 0 && (
                <span
                  role="img"
                  aria-label={`${commentCount} comment${commentCount === 1 ? "" : "s"}`}
                  className="whitespace-nowrap text-[11px] tabular-nums text-neutral-400"
                >
                  {"\u00a0"}
                  <MessageSquare className="ml-0.5 mr-0.5 inline size-3.5 -translate-y-px" />
                  {commentCount}
                </span>
              )}
            </span>
            {/* Below the title, so the checkbox stays on the title's line. The
                arrow up marks it as the parent, not a description. */}
            {context && (
              <span className="flex w-full items-center gap-0.5 text-[11px] text-neutral-400">
                <CornerLeftUp role="img" aria-label="Sub-item of" className="size-3 shrink-0" />
                <span className="truncate">{context}</span>
              </span>
            )}
          </button>
          {/* Tags press to change them, so they sit outside the title's
              button; the gaps between them still open the item. */}
          {(cancelled || reason || list || labels.length > 0 || item.dueDate || item.smartRule || item.somedayAt !== null || repeat || prLinks.length > 0) && (
            <div className="flex flex-wrap items-center gap-1">
              {cancelled && <CancelledChip item={item} />}
              {reason && (
                <span className="rounded px-1.5 py-0.5 text-[10px] text-neutral-500 ring-1 ring-neutral-200 ring-inset dark:ring-neutral-700">
                  {reason}
                </span>
              )}
              {list &&
                tag(
                  "list",
                  "Move to another list",
                  <span className="inline-flex max-w-full items-center gap-1 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500 dark:bg-neutral-800">
                    <ProjectIcon
                      icon={list.icon}
                      homepageUrl={list.homepageUrl}
                      name={list.name}
                      size={12}
                    />
                    <span className="truncate">{list.name}</span>
                  </span>,
                )}
              {(item.dueDate || item.smartRule || item.somedayAt !== null) &&
                tag(
                  "due",
                  "Change due date",
                  <>
                    {item.dueDate ? (
                      <DueBadge due={item.dueDate} from={item.dueFrom} done={completed} smart={item.smartRule} />
                    ) : (
                      item.smartRule && <WaitingBadge rule={item.smartRule} />
                    )}
                    {item.somedayAt !== null && <SomedayBadge />}
                  </>,
                )}
              {repeat &&
                tag(
                  "repeat",
                  "Change how it repeats",
                  <RepeatBadge repeat={repeat} completedAt={item.completedAt} />,
                )}
              {labels.map((name) => (
                <Fragment key={name}>
                  {tag(
                    "labels",
                    "Change labels",
                    <LabelBadge
                      name={name}
                      emoji={listLabels.find((l) => l.name === name)?.emoji ?? null}
                    />,
                  )}
                </Fragment>
              ))}
              {prLinks.map((link) => (
                <PrLink key={link.id} url={link.prUrl} state={link.prState} chip />
              ))}
            </div>
          )}
          {update && (
            <p className="flex min-w-0 items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
              <Sparkles aria-hidden className="size-3 shrink-0 text-violet-500 dark:text-violet-400" />
              <span className="truncate">
                <span className="text-violet-600 dark:text-violet-300">{update.name}:</span>{" "}
                {update.session.note}
              </span>
            </p>
          )}
        </div>

        {/* The checklist progress and avatar sit in a box one title-line tall
            so they centre on the first line however many lines the title
            wraps to, and a parent row is no taller than any other. */}
        <div ref={dueAnchor} className="flex h-5 shrink-0 items-center gap-1">
          {checklist && !checklist.onToggle && (
            <span
              aria-label={`Checklist, ${checklist.done} of ${checklist.total} done`}
              className={`inline-flex h-5 items-center gap-1 px-1 text-[11px] font-medium tabular-nums ${
                checklist.done === checklist.total
                  ? "text-green-600 dark:text-green-500"
                  : "text-neutral-500 dark:text-neutral-400"
              }`}
            >
              <ListChecks aria-hidden className="size-3.5" />
              {checklist.done}/{checklist.total}
            </span>
          )}
          {checklist?.onToggle && (
            // Progress doubles as the show/hide toggle for the sub-items.
            <button
              type="button"
              aria-expanded={checklist.expanded}
              aria-label={`${checklist.expanded ? "Hide" : "Show"} checklist, ${checklist.done} of ${checklist.total} done`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                checklist.onToggle?.();
              }}
              className={`inline-flex h-5 items-center gap-1 rounded px-1 text-[11px] font-medium tabular-nums transition hover:bg-neutral-100 dark:hover:bg-neutral-800 ${
                checklist.done === checklist.total
                  ? "text-green-600 dark:text-green-500"
                  : "text-neutral-500 dark:text-neutral-400"
              }`}
            >
              <ListChecks className="size-3.5" />
              {checklist.done}/{checklist.total}
              <ChevronRight
                className={`size-3 transition-transform ${checklist.expanded ? "rotate-90" : ""}`}
              />
            </button>
          )}
          {/* The assignees' avatars, overlapping on a joint item, double as
              the picker trigger (click, or A while hovered). Agents working on
              the item come first; hovering spreads the stack out. Unassigned items
              show a faint add-assignee button on hover; without hover (touch)
              it's hidden rather than left as an invisible tap target taking up
              width. */}
          {!canEdit ? (
            // Who has it, with nothing to change.
            (assigned.length > 0 || agents.length > 0) && (
              <span
                role="img"
                aria-label={[
                  agents.length ? `${agents.map(agentLabel).join(", ")} on it` : "",
                  assigned.length ? `Assigned to ${assigneeNames(assigned)}` : "",
                ]
                  .filter(Boolean)
                  .join(". ")}
                className="flex"
              >
                <AvatarStack users={assigned} agents={agents} size={20} unfurl />
              </span>
            )
          ) : (
          assignMenu ? (
            <DropdownMenu open={assignOpen} onOpenChange={setAssignOpen}>
              <DropdownMenuTrigger
                {...assigneeButton}
                onClick={(e) => e.stopPropagation()}
              >
                {assigneeFace}
              </DropdownMenuTrigger>
              <DropdownMenuContent
                data-assignee-picker
                align="end"
                className="w-52"
                // Portaled out of the row in the DOM, but React events still bubble
                // through the component tree — stop them so picking an assignee doesn't
                // also open the detail dialog via the row's onClick.
                onClick={(e) => e.stopPropagation()}
              >
                <AssigneeOptions
                  selected={assigneeIds}
                  assignees={assignees}
                  viewerId={viewerId}
                  onChange={assign}
                  agents={agentOptions}
                  onAgentChange={setAgent}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            // Touch has no pointer to arrive first: the tap opens it.
            <button
              type="button"
              {...assigneeButton}
              onClick={(e) => {
                e.stopPropagation();
                setAssignOpen(true);
              }}
            >
              {assigneeFace}
            </button>
          )
          )}
          {/* D's quick dates, the same as the right-click menu's Due date;
              any other day from a calendar. It opens from the shortcut, by
              the row's avatar, or from the due tag, under it. */}
          {canEdit && today && (dueMenu || tagMenus) && (
            <DropdownMenu
              handle={handles.due}
              open={dueOpen}
              onOpenChange={(open) => setDueOpen(open && !pending)}
            >
              <DropdownMenuContent
                anchor={dueVia === "key" ? dueAnchor : undefined}
                align={dueVia === "key" ? "end" : "start"}
                className="w-60"
                onClick={(e) => e.stopPropagation()}
              >
                <QuickDueItems
                  menu="dropdown"
                  item={item}
                  today={today}
                  // A day from the calendar isn't a menu item, so it closes the menu here.
                  onPick={(due) => {
                    setDueOpen(false);
                    setDue(due);
                  }}
                  onSomeday={setSomeday}
                />
                {(item.dueDate || item.somedayAt !== null) && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem data-replay-safe onClick={() => setDue(null)}>
                      <CalendarX />
                      Clear due date
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {/* A sibling of the row, not a child, so clicks in the (portaled) menu
          don't bubble through the React tree to the row's open-detail onClick. */}
      {/* Right-clicked on its dot: when it was done, and cancelling it. */}
      {menu && dotMenu && today && (
        <ContextMenuContent className="w-52">
          <ContextMenuGroup>
            <ContextMenuLabel>Done</ContextMenuLabel>
            <DoneOnItems
              menu="context"
              done={item.completedAt !== null ? dayOf(item.completedAt) : null}
              today={today}
              onPick={(day) => (!completed && day === today ? toggleDone() : setDoneOn(day))}
            />
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuItem data-replay-safe onClick={() => setCancelOpen(true)}>
            <CircleX />
            Cancel item…
          </ContextMenuItem>
        </ContextMenuContent>
      )}
      {menu && !dotMenu && (
      <ContextMenuContent className="w-56">
        <ContextMenuItem data-replay-safe onClick={onOpenDetail}>
          <Eye />
          View item
        </ContextMenuItem>
        <ContextMenuSeparator />
        {/* Label + Copy ID share a Group: base-ui's GroupLabel throws if it
            isn't rendered inside a Menu.Group. */}
        <ContextMenuGroup>
          <ContextMenuLabel className="font-mono text-[11px] tracking-wide text-neutral-400">
            {ref}
          </ContextMenuLabel>
          <ContextMenuItem data-replay-safe closeOnClick={false} onClick={() => void copy()}>
            {copied ? (
              <Check />
            ) : (
              <Copy />
            )}
            {copied ? "Copied" : "Copy ID"}
            <ContextMenuShortcut>
              <Kbd>{modifierSymbol()}.</Kbd>
            </ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem data-replay-safe closeOnClick={false} onClick={() => void copyLink()}>
            {linkCopied ? <Check /> : <Link2 />}
            {linkCopied ? "Copied" : "Copy link"}
          </ContextMenuItem>
          {follows && (
            <ContextMenuItem data-replay-safe onClick={() => follows.setFollowing(item, !following)}>
              {following ? <BellOff /> : <Bell />}
              {following ? "Unfollow" : "Follow"}
            </ContextMenuItem>
          )}
        </ContextMenuGroup>
        {canEdit && (
        <>
        <ContextMenuSeparator />
        <ContextMenuSub>
          <ContextMenuSubTrigger data-replay-safe>
            <UserRound />
            {assigned.length ? "Assignees" : "Assign to"}
            <ContextMenuShortcut>
              <Kbd>A</Kbd>
            </ContextMenuShortcut>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent data-assignee-picker className="w-52">
            <AssigneeOptions
              selected={assigneeIds}
              assignees={assignees}
              viewerId={viewerId}
              onChange={assign}
              agents={agentOptions}
              onAgentChange={setAgent}
            />
          </ContextMenuSubContent>
        </ContextMenuSub>
        {/* The dialog's quick dates, for planning from the Agenda
            without opening each item. */}
        {today && (
          <ContextMenuSub>
            <ContextMenuSubTrigger data-replay-safe>
              <CalendarDays />
              Due date
              <ContextMenuShortcut>
                <Kbd>D</Kbd>
              </ContextMenuShortcut>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-60">
              <QuickDueItems
                menu="context"
                item={item}
                today={today}
                onPick={(due) => {
                  closeMenu();
                  setDue(due);
                }}
                onSomeday={setSomeday}
              />
              {(item.dueDate || item.somedayAt !== null) && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem data-replay-safe onClick={() => setDue(null)}>
                    <CalendarX />
                    Clear due date
                  </ContextMenuItem>
                </>
              )}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {/* Done another day: the day it was done, or an earlier one. */}
        {completed && !cancelled && today && item.completedAt !== null && (
          <ContextMenuSub>
            <ContextMenuSubTrigger data-replay-safe>
              <CalendarCheck />
              Completed
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-52">
              <DoneOnItems menu="context" done={dayOf(item.completedAt)} today={today} onPick={setDoneOn} />
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        <MoveToListContextMenu item={item} />
        {!cancelled && (
          <ContextMenuItem data-replay-safe onClick={() => setCancelOpen(true)}>
            <CircleX />
            Cancel item…
          </ContextMenuItem>
        )}
        {(nestUnder || parentTitle || canAddParent) && (
          <>
            <ContextMenuSeparator />
            {canAddParent && (
              <ContextMenuItem data-replay-safe onClick={() => setNewParentOpen(true)}>
                <ListTree />
                New parent…
              </ContextMenuItem>
            )}
            {nestUnder && (
              <ContextMenuItem onClick={() => setParent(nestUnder.id)}>
                <IndentIncrease />
                <span className="truncate">Sub-item of “{nestUnder.title}”</span>
              </ContextMenuItem>
            )}
            {parentTitle && changes.canMoveOut(item, moveOutTo) && (
              <ContextMenuItem onClick={() => setParent(moveOutTo)}>
                <IndentDecrease />
                <span className="truncate">Move out of “{parentTitle}”</span>
              </ContextMenuItem>
            )}
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem data-replay-safe
          variant="destructive"
          // It closes once it deletes, as the row (and its menu) goes.
          closeOnClick={confirmingDelete}
          onClick={del}
          className={
            confirmingDelete
              ? "bg-destructive! text-white! focus:bg-destructive! focus:text-white!"
              : undefined
          }
        >
          <Trash2 className={confirmingDelete ? "text-white!" : undefined} />
          {confirmingDelete ? "Confirm delete?" : "Delete item"}
          {!confirmingDelete && (
            <ContextMenuShortcut>
              <Kbd>⌫</Kbd>
            </ContextMenuShortcut>
          )}
        </ContextMenuItem>
        </>
        )}
      </ContextMenuContent>
      )}
    {/* The tags' quick menus, siblings of the row like its context menu,
        so typing or pressing in them neither drags nor opens the item. */}
    {tagMenus && (
      <>
        {canMove && (
          <DropdownMenu
            handle={handles.list}
            open={listOpen}
            onOpenChange={(open) => setListOpen(open && !pending)}
          >
            <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto">
              <MoveToListItems item={item} onPick={(projectId) => move?.open(item, projectId)} />
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Popover
          handle={handles.repeat}
          open={repeatOpen}
          onOpenChange={(open) => setRepeatOpen(open && !pending)}
        >
          <PopoverContent
            // Repeats to press; Custom's count focuses itself once picked.
            initialFocus={null}
            align="start"
            className="w-80 max-w-[calc(100vw-2rem)] p-2"
          >
            <RepeatPicker
              repeat={repeat}
              completedAt={item.completedAt}
              disabled={pending}
              onChange={setRepeat}
            />
          </PopoverContent>
        </Popover>
        <DropdownMenu handle={handles.labels} open={labelsOpen} onOpenChange={setLabelsOpen}>
          <DropdownMenuContent align="start" className="max-h-80 w-56 overflow-y-auto">
            {labelOptions.map((l) => (
              <DropdownMenuCheckboxItem
                key={l.name}
                checked={labels.includes(l.name)}
                onCheckedChange={(on) =>
                  setLabels(on ? [...labels, l.name] : labels.filter((n) => n !== l.name))
                }
              >
                {l.emoji && <span>{l.emoji}</span>}
                <span className="truncate">{l.name}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )}
    {/* Mounted once asked for: a board has hundreds of rows. */}
    {cancelOpen && <CancelItemDialog item={item} open={cancelOpen} onOpenChange={setCancelOpen} />}
    {newParentOpen && onOpenItem && (
      <NewParentDialog item={item} open={newParentOpen} onOpenChange={setNewParentOpen} onAdded={onOpenItem} />
    )}
    </>
  );
}

/**
 * The board's movement keys move its selection, even from the assignees'
 * button, which keeps focus after its menu closes: Base UI would open the
 * menu again on an arrow, as well as the board moving on. Letting go of
 * focus leaves the next key to the board too. Enter and Space still open it.
 */
function leaveArrowsToBoard(
  e: React.KeyboardEvent<HTMLElement> & { preventBaseUIHandler?: () => void },
) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  if (!NAV_KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]) return;
  e.preventBaseUIHandler?.();
  e.currentTarget.blur();
}

/** Each quick date's icon, by its name in quickDues (every one has one). */
export const QUICK_DUE_ICONS: Record<QuickDueLabel, LucideIcon> = {
  Today: Calendar1,
  Tomorrow: CalendarPlus,
  "This week": CalendarRange,
  "This weekend": Armchair,
  "Next week": CalendarFold,
  "Next weekend": Sofa,
};

/**
 * The due dates in the row's D menu and right-click Due date (and a
 * checklist line's, in the item dialog): the quick dates, with each span's
 * days, Someday, and any other day from a calendar, which starts at today.
 * Spans and smart dates of other kinds are in the item's dialog. Its own
 * component so a row only works them out when one of those menus opens, not
 * on every render of every row.
 */
export function QuickDueItems({
  menu,
  item,
  today,
  onPick,
  onSomeday,
}: {
  menu: "dropdown" | "context";
  item: BoardItem;
  today: string;
  onPick: (due: Due) => void;
  onSomeday: () => void;
}) {
  const M =
    menu === "dropdown"
      ? {
          Item: DropdownMenuItem,
          Sub: DropdownMenuSub,
          SubTrigger: DropdownMenuSubTrigger,
          SubContent: DropdownMenuSubContent,
          Shortcut: DropdownMenuShortcut,
        }
      : {
          Item: ContextMenuItem,
          Sub: ContextMenuSub,
          SubTrigger: ContextMenuSubTrigger,
          SubContent: ContextMenuSubContent,
          Shortcut: ContextMenuShortcut,
        };
  const someday = item.somedayAt !== null;
  const quick = quickDues(today);
  // A single day none of the quick dates is, shown by Pick a date.
  const picked =
    item.dueDate !== null && !item.dueFrom && !quick.some(([, due]) => sameDue(item, due)) ? item.dueDate : null;
  return (
    <>
      {quick.map(([label, due]) => {
        const Icon = QUICK_DUE_ICONS[label];
        return (
          <M.Item data-replay-safe key={label} onClick={() => onPick(due)}>
            <Icon />
            {label}
            {sameDue(item, due) ? (
              <Check className="ml-auto" />
            ) : (
              // A span's dates; Today and Tomorrow say their day already.
              due.dueFrom && <M.Shortcut>{spanDates(due.dueFrom, due.dueDate, today)}</M.Shortcut>
            )}
          </M.Item>
        );
      })}
      {/* A sub-item goes with its parent, so only a top-level item can wait for Someday. */}
      {item.parentId === null && (
        <M.Item data-replay-safe onClick={() => !someday && onSomeday()}>
          <Rainbow />
          Someday
          {someday && <Check className="ml-auto" />}
        </M.Item>
      )}
      <M.Sub>
        <M.SubTrigger data-replay-safe>
          <CalendarDays />
          Pick a date
          {picked && (
            <M.Shortcut>
              {localDate(picked).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
            </M.Shortcut>
          )}
        </M.SubTrigger>
        <M.SubContent className="w-auto p-0">
          <Calendar
            mode="single"
            required
            selected={picked ? localDate(picked) : undefined}
            defaultMonth={localDate(picked && picked > today ? picked : today)}
            today={localDate(today)}
            weekStartsOn={1}
            disabled={{ before: localDate(today) }}
            onSelect={(date) => onPick({ dueFrom: null, dueDate: localDay(date) })}
          />
        </M.SubContent>
      </M.Sub>
    </>
  );
}

const MemoItemRow = memo(ItemRowView, (prev, next) =>
  (Object.keys({ ...prev, ...next }) as (keyof ItemRowProps)[]).every((k) =>
    sameContent(prev[k], next[k], 3),
  ),
);

/**
 * Which day an item was done, in a menu: today, yesterday, or a date picked
 * from a calendar, which can't go past today. `done` is the day it was done,
 * ticked; null while it's open. A right-click menu (`context`) or, on the item
 * dialog, which phones open, a dropdown.
 */
export function DoneOnItems({
  menu,
  done,
  today,
  onPick,
}: {
  menu: "dropdown" | "context";
  done: string | null;
  today: string;
  onPick: (day: string) => void;
}) {
  const M =
    menu === "dropdown"
      ? {
          RadioGroup: DropdownMenuRadioGroup,
          RadioItem: DropdownMenuRadioItem,
          Sub: DropdownMenuSub,
          SubTrigger: DropdownMenuSubTrigger,
          SubContent: DropdownMenuSubContent,
          Shortcut: DropdownMenuShortcut,
        }
      : {
          RadioGroup: ContextMenuRadioGroup,
          RadioItem: ContextMenuRadioItem,
          Sub: ContextMenuSub,
          SubTrigger: ContextMenuSubTrigger,
          SubContent: ContextMenuSubContent,
          Shortcut: ContextMenuShortcut,
        };
  const yesterday = addDays(today, -1);
  const earlier = done !== null && done < yesterday ? done : null;
  return (
    <>
      <M.RadioGroup value={done ?? ""} onValueChange={(day: string) => onPick(day)}>
        <M.RadioItem data-replay-safe closeOnClick value={today}>
          <CalendarCheck />
          Today
        </M.RadioItem>
        <M.RadioItem data-replay-safe closeOnClick value={yesterday}>
          <History />
          Yesterday
        </M.RadioItem>
      </M.RadioGroup>
      <M.Sub>
        <M.SubTrigger data-replay-safe>
          <CalendarDays />
          Pick a date
          {earlier && (
            <M.Shortcut>
              {localDate(earlier).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
            </M.Shortcut>
          )}
        </M.SubTrigger>
        <M.SubContent className="w-auto p-0">
          <Calendar
            mode="single"
            required
            selected={done ? localDate(done) : undefined}
            defaultMonth={localDate(done ?? today)}
            today={localDate(today)}
            weekStartsOn={1}
            disabled={{ after: localDate(today) }}
            onSelect={(date) => onPick(localDay(date))}
          />
        </M.SubContent>
      </M.Sub>
    </>
  );
}
