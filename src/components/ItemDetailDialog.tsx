"use client";

import { Badge } from "@/components/ui/badge";
import {
  Bell,
  BellOff,
  CalendarCheck,
  CalendarDays,
  CalendarX,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleX,
  Copy,
  CornerLeftUp,
  ExternalLink,
  Eye,
  MessageSquare,
  GitBranch,
  IndentDecrease,
  IndentIncrease,
  Link2,
  ListTree,
  Trash2,
  UserRound,
} from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  startTransition,
  useTransition,
} from "react";
import { listAuditAction } from "@/app/actions";
import type { AuditEntryWithActor } from "@/core/audit";
import type { LabelEmoji } from "@/core/labels";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import { toggleAssignee } from "@/lib/assignees";
import { useItemSaves } from "./item-saves";
import { formatItemRef } from "@/lib/itemRef";
import { itemPath } from "@/lib/links";
import { modifierSymbol } from "@/lib/keyboard";
import { repeatOf } from "@/lib/repeat";
import { cn } from "@/lib/utils";
import { type Due, dayLabel, dayOf, formatRelative } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { Checkbox } from "@/components/ui/checkbox";
import { ChecklistLine } from "./ChecklistLine";
import { Fold } from "@/components/ui/fold";
import { Kbd } from "@/components/ui/kbd";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ResponsiveDialog,
  ResponsiveDialogBackButton,
  ResponsiveDialogBody,
  ResponsiveDialogCloseButton,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogViews,
  pinnedHeader,
} from "@/components/ui/responsive-dialog";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  openPickerOnContextMenu,
} from "@/components/ui/context-menu";
import { AssigneeOptions } from "./AssigneeOptions";
import { ARMED_MENU_ITEM, useTapToConfirm } from "./use-tap-to-confirm";
import { AuditEntryRow } from "./AuditDialog";
import { PrLink } from "./PrLink";
import { SourcePhoto } from "./SourcePhoto";
import { DropOverlay, ImageChip, ImageThumbs, imageFiles, imageForm, useImageDrop, useUploading } from "./ItemImages";
import { runAction } from "./run-action";
import { EditableText } from "./EditableText";
import { useDraft } from "./use-draft";
import { ItemComments } from "./ItemComments";
import { LabelBadge, LabelChips, useListLabels } from "./Labels";
import { readLine, TitleField, useLineParts } from "./TitleField";
import { flushSync } from "react-dom";
import { PastedLines, usePasted } from "./PastedLines";
import type { PastedLine } from "@/lib/pasteLines";
import { DueBadge, SomedayBadge, WaitingBadge } from "./DueBadge";
import { RepeatBadge } from "./RepeatBadge";
import { SmartDuePanel } from "./SmartDuePanel";
import { useListAccess } from "./list-access";
import { SortableChecklist } from "./ItemList";
import { DoneOnItems, QuickDueItems, type RowDrag } from "./ItemRow";
import { useToday } from "./use-day-start";
import { useCloseRowMenu } from "./RowMenu";
import { MoveToListPicker, useMoveItem } from "./MoveItem";
import { AssigneeChip, CHIP, DueChip, EMPTY_CHIP, Field, RepeatChip } from "./DialogFields";
import { CloseOnOpenItemRef } from "./item-refs";
import { InlineCode, Markdown } from "./Markdown";
import { rowAfterDelete, SelectedItemContext, useItemShortcuts } from "./useItemShortcuts";
import { useHold } from "./use-lingering";
import { useOptimisticAssignees } from "./use-optimistic-assignees";
import type { ItemHistory } from "./use-item-detail-dialog";
import { useItemChanges } from "./use-optimistic-items";
import { useCopyItemRef } from "./useCopyItemRef";
import { useCopyLink } from "./useCopyLink";
import { useFollowing } from "./follows";
import { Struck } from "./Struck";
import { CancelItemDialog, CancelledChip } from "./CancelItem";
import { NewParentDialog } from "./NewParentDialog";
import { AgentAvatar, AvatarStack, assigneeName, assigneeNames } from "./UserAvatar";
import { useAgentAssignment, useItemAgents } from "./agent-sessions";

/**
 * The agents working on the item, each with its status, latest note, thread
 * and branch, then a line for the agent that finished most recently.
 */
function AgentWork({
  item,
  assignees,
}: {
  item: BoardItem;
  assignees: AssigneeView[];
}) {
  const agents = useItemAgents(item);
  let last: (BoardItem["agentSessions"][number] & { finishedAt: number }) | null = null;
  for (const s of item.agentSessions) {
    if (s.finishedAt !== null && (!last || s.finishedAt > last.finishedAt)) {
      last = { ...s, finishedAt: s.finishedAt };
    }
  }
  if (agents.length === 0 && !last) return null;
  return (
    <Field label={agents.length > 1 ? "Agents" : "Agent"}>
      <div className="space-y-2">
        {agents.map(({ session: s, ...agent }) => {
          const owner = assignees.find((a) => a.userId === s.userId);
          return (
            <div
              key={s.id}
              className="space-y-1.5 rounded-lg border border-neutral-200 p-2.5 text-sm dark:border-neutral-800"
            >
              <div className="flex flex-wrap items-center gap-2">
                <AgentAvatar agent={agent} size={22} ringClassName="ring-popover" />
                <span className="font-medium">{s.agentName}</span>
                <Badge tone="violet">Agent</Badge>
                <span className="ml-auto flex items-center gap-1.5 text-xs text-neutral-500">
                  <span
                    className={`size-1.5 rounded-full ${agent.status === "working" ? "bg-green-500" : "bg-neutral-400"}`}
                  />
                  <span className="text-neutral-700 dark:text-neutral-200">
                    {agent.status === "working" ? "Working" : "Idle"}
                  </span>
                  · {formatRelative(s.lastActiveAt)}
                </span>
              </div>
              {s.note && (
                <p className="break-words text-neutral-700 dark:text-neutral-200">{s.note}</p>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {s.threadUrl && <ThreadLink url={s.threadUrl}>Open thread</ThreadLink>}
                {s.branch && (
                  <span className="inline-flex min-w-0 items-center gap-1 text-neutral-500">
                    <GitBranch className="size-3 shrink-0" />
                    <span className="truncate font-mono">{s.branch}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-400">
                Started {formatRelative(s.startedAt)}
                {owner ? `, for ${assigneeName(owner)}` : ""}
              </p>
            </div>
          );
        })}
        {last && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-500">
            <AgentAvatar agent={{ id: last.id, name: last.agentName, app: last.agentApp }} size={18} />
            <span className="min-w-0 break-words">
              {last.agentName} finished {formatRelative(last.finishedAt)}
              {last.note ? `: ${last.note}` : ""}
            </span>
            {last.threadUrl && <ThreadLink url={last.threadUrl}>Thread</ThreadLink>}
          </div>
        )}
      </div>
    </Field>
  );
}

const ACTIVITY_PAGE = 50;

/**
 * The item's and its sub-items' history, newest first, collapsed until
 * opened so the dialog doesn't read the log for every item it shows. While
 * open it reloads whenever the item does, so a change made here shows up
 * straight away.
 */
function ItemActivity({ item, viewerId, focus }: { item: BoardItem; viewerId: string; focus: string | null }) {
  const canReact = useListAccess(item.projectId) !== "view";
  // Opened from a push about one of its rows: open, at that row.
  const [expanded, setExpanded] = useState(focus !== null);
  const [limit, setLimit] = useState(ACTIVITY_PAGE);
  const [entries, setEntries] = useState<AuditEntryWithActor[] | null>(null);
  const [pending, start] = useTransition();

  // Switching to another item (a sub-item or the parent) drops the last
  // one's history rather than showing it until the new one loads.
  const [prevId, setPrevId] = useState(item.id);
  if (prevId !== item.id) {
    setPrevId(item.id);
    setEntries(null);
    setLimit(ACTIVITY_PAGE);
  }

  useEffect(() => {
    if (!expanded) return;
    let stale = false;
    start(async () => {
      await runAction(
        listAuditAction({ itemId: item.id, limit }).then(
          (rows) => {
            if (!stale) setEntries(rows);
          },
          // Once the dialog has moved on, a failed load is moot, but a
          // signed-out session's redirect to /login still goes through.
          (error) => {
            unstable_rethrow(error);
            if (!stale) throw error;
          },
        ),
        "load the item's activity",
      );
    });
    return () => {
      stale = true;
    };
  }, [expanded, item, limit]);

  // Once it's loaded, bring that row into view, once.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!focus || !entries || scrolled.current) return;
    scrolled.current = true;
    document.getElementById(`activity-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, entries]);

  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        aria-expanded={expanded}
        data-replay-safe
        className="flex items-center gap-1 text-xs font-medium text-neutral-500 transition touch:-my-2 touch:py-2 touch:pr-4 hover:text-neutral-700 dark:hover:text-neutral-300"
      >
        <ChevronRight
          className={`size-3.5 transition-transform ${expanded ? "rotate-90" : ""}`}
        />
        Activity
      </button>
      <Fold open={expanded} loading={entries === null} className="space-y-1 pt-1">
        {entries === null ? (
          <p className="text-sm text-neutral-400">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-neutral-400">No activity yet.</p>
        ) : (
          <>
            <ul className="space-y-2.5">
              {entries.map((e) => (
                <AuditEntryRow
                  key={e.id}
                  entry={e}
                  react={{ viewerId, canReact, focused: e.id === focus }}
                />
              ))}
            </ul>
            {entries.length === limit && limit < 500 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={pending}
                onClick={() => setLimit((l) => Math.min(l + ACTIVITY_PAGE, 500))}
              >
                <PendingLabel pending={pending} pendingLabel="Loading">
                  Show more
                </PendingLabel>
              </Button>
            )}
          </>
        )}
      </Fold>
    </div>
  );
}

function ThreadLink({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-300"
    >
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

/**
 * A sub-item's right-click menu, the way its card's is on the board (it has
 * no ⋯): open it, copy its ID or link, follow it, and for those who can
 * change the list, assign it, date it, cancel it, take it out of its parent,
 * or delete it, asking first. Mounted only while open, so a Delete armed
 * last time starts unarmed; what outlives it (the date's save, the cancel
 * dialog) is the checklist's.
 */
function StepMenu({
  child,
  itemRef,
  parentTitle,
  moveOutTo,
  assignees,
  assigneeIds,
  viewerId,
  readOnly,
  onOpen,
  onAssign,
  onDue,
  onDoneOn,
  onCancel,
}: {
  child: BoardItem;
  itemRef: string;
  parentTitle: string;
  /** Where "Move out of …" puts it: its parent's parent, or null for the top level. */
  moveOutTo: string | null;
  assignees: AssigneeView[];
  assigneeIds: string[];
  viewerId: string;
  readOnly: boolean;
  onOpen: () => void;
  onAssign: (assigneeIds: string[]) => void;
  onDue: (due: Due | null) => void;
  onDoneOn: (day: string) => void;
  onCancel: () => void;
}) {
  const changes = useItemChanges();
  const follows = useFollowing(child);
  const following = follows?.following ?? false;
  const today = useToday();
  const closeMenu = useCloseRowMenu();
  const { copied, copy } = useCopyItemRef(itemRef, { active: false });
  const { copied: linkCopied, copy: copyLink } = useCopyLink(itemPath(child.id));
  const tap = useTapToConfirm();
  return (
    <>
      <ContextMenuItem onClick={onOpen}>
        <Eye />
        View item
      </ContextMenuItem>
      <ContextMenuSeparator />
      {/* The copies stay open, so they can say Copied. */}
      <ContextMenuItem closeOnClick={false} onClick={() => void copy()}>
        {copied ? <Check /> : <Copy />}
        {copied ? "Copied" : "Copy ID"}
      </ContextMenuItem>
      <ContextMenuItem closeOnClick={false} onClick={() => void copyLink()}>
        {linkCopied ? <Check /> : <Link2 />}
        {linkCopied ? "Copied" : "Copy link"}
      </ContextMenuItem>
      {follows && (
        <ContextMenuItem onClick={() => follows.setFollowing(child, !following)}>
          {following ? <BellOff /> : <Bell />}
          {following ? "Unfollow" : "Follow"}
        </ContextMenuItem>
      )}
      {!readOnly && (
        <>
          <ContextMenuSeparator />
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <UserRound />
              {assigneeIds.length ? "Assignees" : "Assign to"}
            </ContextMenuSubTrigger>
            {/* Not data-assignee-picker: that hands the keys to the dialog's
                item, the parent. I (the hint on your row) is this one's here. */}
            <ContextMenuSubContent
              className="w-52"
              onKeyDown={(e) => {
                if (e.key.toLowerCase() !== "i" || e.metaKey || e.ctrlKey || e.altKey) return;
                e.preventDefault();
                onAssign(toggleAssignee(assigneeIds, viewerId));
              }}
            >
              <AssigneeOptions
                selected={assigneeIds}
                assignees={assignees}
                viewerId={viewerId}
                onChange={onAssign}
              />
            </ContextMenuSubContent>
          </ContextMenuSub>
          {/* Its card's due dates. */}
          {today && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <CalendarDays />
                Due date
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-60">
                {/* No Someday: a sub-item goes with its parent. */}
                <QuickDueItems
                  menu="context"
                  item={child}
                  today={today}
                  onPick={(due) => {
                    closeMenu();
                    onDue(due);
                  }}
                  onSomeday={() => {}}
                />
                {child.dueDate && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem onClick={() => onDue(null)}>
                      <CalendarX />
                      Clear due date
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {/* Done another day, as on its card. */}
          {today && child.completedAt !== null && !child.cancelled && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <CalendarCheck />
                Completed
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-52">
                <DoneOnItems
                  menu="context"
                  done={dayOf(child.completedAt)}
                  today={today}
                  onPick={(day) => {
                    closeMenu();
                    onDoneOn(day);
                  }}
                />
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {!(child.completedAt !== null && child.cancelled) && (
            <ContextMenuItem onClick={onCancel}>
              <CircleX />
              Cancel item…
            </ContextMenuItem>
          )}
          {changes.canMoveOut(child, moveOutTo) && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onClick={() => changes.setParent(child, moveOutTo)}>
                <IndentDecrease />
                <span className="truncate">Move out of “{parentTitle}”</span>
              </ContextMenuItem>
            </>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem
            variant="destructive"
            closeOnClick={tap.isArmed()}
            onClick={() => tap.confirm(() => changes.deleteItem(child))}
            className={tap.isArmed() ? ARMED_MENU_ITEM : undefined}
          >
            <Trash2 />
            {tap.isArmed() ? "Confirm delete?" : "Delete item"}
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

/**
 * A task's sub-items, each ticked off in place, with an input that stays
 * focused after Enter so a whole checklist goes in one line after another.
 */
function Checklist({
  parent,
  prefix,
  items,
  assignees,
  viewerId,
  onOpenItem,
  assigneesById,
  onAssign,
  pickerFor,
  onPickerFor,
  focusId,
  readOnly = false,
}: {
  parent: BoardItem;
  /** The list's ref prefix, for ⌘. on a hovered sub-item. */
  prefix: string;
  items: BoardItem[];
  assignees: AssigneeView[];
  viewerId: string;
  onOpenItem: (item: BoardItem) => void;
  /** Each sub-item's assignees as last set here (see useOptimisticAssignees). */
  assigneesById: Record<string, string[]>;
  onAssign: (id: string, assigneeIds: string[]) => void;
  /** The sub-item whose assignee picker is open, if any (owned by the dialog,
   * which hands its A/I shortcuts over while one is open). */
  pickerFor: string | null;
  onPickerFor: (id: string | null) => void;
  /** The sub-item just gone back from, focused as the checklist shows. */
  focusId: string | null;
  /** For those who can't change the list: ticks and assignees shown, not changed, and no new steps. */
  readOnly?: boolean;
}) {
  const { value: draft, set: setDraft } = useDraft(`item:${parent.id}:step`);
  const { setCompleted, askSubItems } = useItemChanges();
  // Adds run one after another, so lines typed quickly land in typed order.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // Lines still saving: each shows at once, faded, until the refreshed
  // checklist has it (it has no ref or controls until then). One from a
  // pasted list (`pasted`, as pasted) stays in that list's box meanwhile.
  type Adding = { key: number; title: string; done: boolean; known: string[]; pasted?: string };
  const [addingAll, showAdding] = useOptimistic<Adding[], Adding>([], (cur, line) => [
    ...cur,
    line,
  ]);
  // A line stops showing as saving once a sub-item with its title appears that
  // wasn't there when it was typed, so it never shows twice. Each new sub-item
  // stands for one line, so two lines with the same title wait for two.
  const claimed = new Set<string>();
  const adding = addingAll.filter((a) => {
    const saved = items.find(
      (i) => !claimed.has(i.id) && i.title === a.title && !a.known.includes(i.id),
    );
    if (saved) claimed.add(saved.id);
    return !saved;
  });
  const nextKey = useRef(0);
  const rows = items.length + adding.length;
  // Each new row lands above the input and pushes it down, out of view once
  // the dialog hits its max height. Nothing else scrolls it back (the
  // drawer's keyboard provider only aligns on focus), so do it while typing.
  const input = useRef<HTMLInputElement>(null);
  const count = useRef(rows);
  useLayoutEffect(() => {
    const grew = rows > count.current;
    count.current = rows;
    if (grew && input.current === document.activeElement) {
      input.current?.scrollIntoView({ block: "nearest" });
    }
  }, [rows]);

  // "@amy" in a line assigns her, "#errands" labels it, as in New item.
  const listLabels = useListLabels(parent.projectId);
  const line = useLineParts(
    draft,
    assignees.filter((a) => a.canEdit),
    listLabels.map((l) => l.name),
  );
  const saves = useItemSaves();
  // Held: a line dims while its new date saves, as its card's row does.
  const [dating, markDating] = useOptimistic<string[], string>([], (cur, id) => [...cur, id]);
  function setDue(child: BoardItem, due: Due | null) {
    startTransition(async () => {
      markDating(child.id);
      await runAction(
        saves.updateItem(child.id, due ?? { dueDate: null }),
        `change the due date of “${child.title}”`,
      );
    });
  }
  // Open, it's ticked off first, which asks about the open work under it.
  async function setDoneOn(child: BoardItem, day: string) {
    const subItems = child.completedAt === null ? await askSubItems(child) : "close";
    if (!subItems) return;
    startTransition(async () => {
      markDating(child.id);
      await runAction(saves.setCompletedOn(child.id, day, subItems), `change when “${child.title}” was done`);
    });
  }
  const [cancelling, setCancelling] = useState<BoardItem | null>(null);
  function add() {
    const typed = draft.trim();
    if (!typed) return;
    setDraft("");
    line.reset();
    save(typed, line);
  }
  // A pasted list waits, as a draft, for Add (or Cancel): then each line
  // adds as if typed and entered in turn.
  const pasted = usePasted(`draft:item:${parent.id}:pasted`);
  const editors = assignees.filter((a) => a.canEdit);
  const labelNames = listLabels.map((l) => l.name);
  function paste(lines: PastedLine[]) {
    setDraft("");
    line.reset();
    pasted.add(lines);
  }
  // The input comes back once the paste is added or dropped, focused for
  // the next line: at once, before the dialog takes back the focus its
  // Add button had.
  function closePasted() {
    flushSync(() => pasted.clear());
    input.current?.focus();
  }
  // Added, a paste's lines stay in its box, faded, as it reads "Adding...",
  // each leaving it as it lands in the checklist, where it already sits.
  function addPasted() {
    // A line that fails goes back in the box, however many do.
    for (const { text, done = false } of pasted.lines) {
      save(text, readLine(text, editors, labelNames), () => pasted.add([{ text, done }]), done, true);
    }
    pasted.clear();
  }
  const landing = adding.flatMap((a) =>
    a.pasted === undefined ? [] : [{ id: `adding-${a.key}`, text: a.pasted, done: a.done }],
  );
  const boxLines = landing.length ? landing : pasted.lines;
  // Once they've all landed, the input's back, focused for the next line,
  // if the box had the focus: before the dialog takes it back.
  const boxed = boxLines.length > 0;
  const wasBoxed = useRef(boxed);
  useLayoutEffect(() => {
    if (wasBoxed.current && !boxed && document.activeElement === document.body) input.current?.focus();
    wasBoxed.current = boxed;
  }, [boxed]);
  function save(
    typed: string,
    read: { saved: string; assigneeIds: string[]; labels: string[] },
    // Put a failed line back, unless another is already being typed.
    putBack = () => setDraft((cur) => cur || typed),
    // Ticked off in a pasted list's box: added done.
    done = false,
    // From a pasted list: it waits in the box, not under the list.
    fromPaste = false,
  ) {
    const { saved: title, assigneeIds, labels } = read;
    const saving = queue.current.then(async () => {
      const added = await runAction(
        saves.addSubItem(parent.id, { title, assigneeIds, labels, ...(done && { completed: true }) }),
        `add “${title}”`,
      );
      if (!added) putBack();
    });
    queue.current = saving;
    startTransition(async () => {
      showAdding({
        key: nextKey.current++,
        title,
        done,
        known: items.map((i) => i.id),
        ...(fromPaste && { pasted: typed }),
      });
      await saving;
    });
  }

  // A sub-item's line: the row that drags to reorder it, or (`lifted`) the
  // copy that follows the pointer.
  function step(child: BoardItem, drag: RowDrag | undefined, lifted = false) {
    const done = child.completedAt !== null;
    const childAssigneeIds = assigneesById[child.id] ?? child.assigneeIds;
    const assigned = assignees.filter((a) => childAssigneeIds.includes(a.userId));
    const childRepeat = repeatOf(child);
    return (
      <ChecklistLine
        drag={drag}
        lifted={lifted}
        busy={dating.includes(child.id)}
        itemRef={lifted ? undefined : formatItemRef(prefix, child.number)}
        title={child.title}
        done={done}
        autoFocus={!lifted && child.id === focusId}
        onOpen={() => onOpenItem(child)}
        menu={
          !lifted && (
            <StepMenu
              child={child}
              itemRef={formatItemRef(prefix, child.number)}
              parentTitle={parent.title}
              moveOutTo={parent.parentId}
              assignees={assignees}
              assigneeIds={childAssigneeIds}
              viewerId={viewerId}
              readOnly={readOnly}
              onOpen={() => onOpenItem(child)}
              onAssign={(ids) => onAssign(child.id, ids)}
              onDue={(due) => setDue(child, due)}
              onDoneOn={(day) => setDoneOn(child, day)}
              onCancel={() => setCancelling(child)}
            />
          )
        }
        checkbox={
          <Checkbox
            checked={done}
            cancelled={done && child.cancelled}
            onCheckedChange={() => setCompleted(child, !done)}
            readOnly={readOnly}
            aria-label={`${readOnly ? (done ? "Done:" : "Not done:") : done ? "Uncomplete" : "Complete"} ${child.title}`}
          />
        }
        badges={
          <>
            {/* When it's due and how it repeats, as on its card. A smart rule
                still waiting can be long, so it shares the room with the title,
                each cut short; the other badges stay whole. */}
            {!child.dueDate && child.smartRule && (
              <span className="flex min-w-0">
                <WaitingBadge rule={child.smartRule} />
              </span>
            )}
            <span className="flex shrink-0 items-center gap-1.5 empty:hidden">
              {child.dueDate && (
                <DueBadge due={child.dueDate} from={child.dueFrom} done={done} smart={child.smartRule} />
              )}
              {child.somedayAt !== null && <SomedayBadge />}
              {childRepeat && <RepeatBadge repeat={childRepeat} completedAt={child.completedAt} />}
            </span>
          </>
        }
        end={readOnly ? (
          assigned.length > 0 && <AvatarStack users={assigned} size={18} />
        ) : (
          <DropdownMenu
            open={pickerFor === child.id}
            onOpenChange={(o) => onPickerFor(o ? child.id : null)}
          >
            <DropdownMenuTrigger
              aria-label={
                assigned.length
                  ? `${child.title}: assigned to ${assigneeNames(assigned)}. Change assignees`
                  : `Assign ${child.title}`
              }
              className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full touch:h-8 touch:min-w-8 text-neutral-300 transition hover:bg-neutral-100 hover:text-neutral-600 dark:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
            >
              {assigned.length ? (
                <AvatarStack users={assigned} size={18} ringClassName="ring-popover" />
              ) : (
                <UserRound className="size-4" />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent data-assignee-picker align="end" className="w-52">
              <AssigneeOptions
                selected={childAssigneeIds}
                assignees={assignees}
                viewerId={viewerId}
                onChange={(assigneeIds) => onAssign(child.id, assigneeIds)}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      />
    );
  }

  return (
    <div className="space-y-1">
      <SortableChecklist
        items={items}
        disabled={readOnly}
        lifted={(child) => step(child, undefined, true)}
      >
        {(child, drag) => step(child, drag)}
      </SortableChecklist>
      {adding.filter((a) => a.pasted === undefined).map(({ key, title, done }) => (
        <div
          key={`adding-${key}`}
          aria-busy
          className="flex items-center gap-2 px-1 py-0.5 text-sm text-neutral-400"
        >
          <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-dashed border-current" />
          <span className={cn("min-w-0 flex-1 truncate", done && "line-through")}>{title}</span>
        </div>
      ))}
      {readOnly ? (
        items.length === 0 && <p className="px-1 text-sm text-neutral-400">No steps.</p>
      ) : boxLines.length ? (
        <PastedLines
          lines={boxLines}
          people={editors}
          labels={labelNames}
          onAdd={addPasted}
          onRemove={(id) => (pasted.lines.length === 1 ? closePasted() : pasted.remove(id))}
          onTick={pasted.tick}
          onCancel={closePasted}
          disabled={false}
          adding={landing.length > 0}
        />
      ) : (
      <TitleField
        variant="line"
        inputRef={input}
        title={draft}
        onTitle={setDraft}
        parts={line.parts}
        saved={line.saved}
        struck={line.struck}
        onKeep={line.onKeep}
        onDrop={line.onDrop}
        disabled={false}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            add();
          }
        }}
        onAdd={add}
        onPasteLines={paste}
        placeholder={rows ? "Add another…" : "Add a step…"}
        // Not the task's title (see TitleField's label).
        label="Add a sub-item"
      />
      )}
      {cancelling && (
        <CancelItemDialog item={cancelling} open onOpenChange={(o) => !o && setCancelling(null)} />
      )}
    </div>
  );
}
/**
 * The item's fields for someone who can view or comment on its list but not
 * change it: what the editable chips show, as plain text.
 */
function ReadOnlyFields({
  item,
  parent,
  assigned,
  labelEmoji,
  onOpenItem,
}: {
  item: BoardItem;
  parent: BoardItem | null;
  assigned: AssigneeView[];
  labelEmoji: (name: string) => string | null;
  onOpenItem: (item: BoardItem) => void;
}) {
  const repeat = repeatOf(item);
  const done = item.completedAt !== null;
  const any =
    item.dueDate || item.somedayAt !== null || repeat || assigned.length > 0 || item.labels.length > 0 || parent;
  return (
    <div className="space-y-3 pl-8">
      {item.description?.trim() && (
        <div className="break-words text-sm text-neutral-600 dark:text-neutral-300">
          <Markdown>{item.description}</Markdown>
        </div>
      )}
      {any && (
        <div className="flex flex-wrap items-center gap-1.5">
          {item.dueDate ? (
            <DueBadge due={item.dueDate} from={item.dueFrom} done={done} smart={item.smartRule} />
          ) : (
            item.smartRule && <WaitingBadge rule={item.smartRule} />
          )}
          {item.somedayAt !== null && <SomedayBadge />}
          {repeat && <RepeatBadge repeat={repeat} completedAt={item.completedAt} />}
          {assigned.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs text-neutral-500">
              <AvatarStack users={assigned} size={18} />
              {assigneeNames(assigned)}
            </span>
          )}
          {item.labels.map((name) => (
            <LabelBadge key={name} name={name} emoji={labelEmoji(name)} />
          ))}
          {parent && (
            <button type="button" onClick={() => onOpenItem(parent)} className={CHIP}>
              <CornerLeftUp />
              <span className="max-w-48 truncate">{parent.title}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type ItemDetailProps = {
  item: BoardItem;
  /** For a sub-item, the task it belongs to. */
  parent: BoardItem | null;
  /** For a sub-item whose task the viewer can't see (hiddenParentTitles): just its title. */
  parentTitle?: string;
  /** This item's sub-items, in order. */
  checklist: BoardItem[];
  /** Items this item can become a sub-item of: the list's other open
   * items with room for it under them (nestTargetsFor), in order. */
  nestTargets: BoardItem[];
  /** Switch to another item (a sub-item or the parent). */
  onOpenItem: (item: BoardItem) => void;
  prefix: string;
  assignees: AssigneeView[];
  viewerId: string;
  open: boolean;
  /** The sub-item just gone back from, to focus its checklist line. */
  cameFrom?: string | null;
  /** An Activity row to open at, ready to react to: a push about it was tapped. */
  focusActivity?: string | null;
};

/**
 * An item's details in a dialog of their own. Going to a sub-item or the
 * parent slides the new one in, with a way back to the one before
 * (useItemDetailDialog's history).
 */
export function ItemDetailDialog({
  onOpenChange,
  history,
  ...props
}: ItemDetailProps & {
  onOpenChange: (open: boolean) => void;
  /** Where it's been, to go back; absent, there's no way back. */
  history?: ItemHistory;
}) {
  return (
    <CloseOnOpenItemRef close={() => onOpenChange(false)}>
    <ResponsiveDialog open={props.open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        // Opened to read as much as to edit, and its single-key shortcuts
        // would type into a focused field: the comment box waits to be picked.
        initialFocus={null}
      >
        <ResponsiveDialogViews view={props.item.id} direction={history?.direction ?? "forward"}>
          <ItemDetailView
            {...props}
            cameFrom={history?.direction === "back" ? history.left : null}
            onClose={() => onOpenChange(false)}
            back={
              history?.previous && (
                <ResponsiveDialogBackButton label={history.previous.title} onClick={history.onBack} />
              )
            }
          />
        </ResponsiveDialogViews>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
    </CloseOnOpenItemRef>
  );
}

/**
 * An item's details: a header, a scrolling body and a footer, for a dialog
 * of its own (ItemDetailDialog) or as one view of another dialog
 * (ResponsiveDialogViews), with `back` at the start of its header.
 */
export function ItemDetailView({
  item,
  parent,
  parentTitle,
  checklist,
  nestTargets,
  onOpenItem,
  prefix,
  assignees,
  viewerId,
  open,
  cameFrom = null,
  focusActivity = null,
  onClose,
  back,
}: ItemDetailProps & {
  /** Leave the item, as deleting or moving it does. */
  onClose: () => void;
  /** A way back to the view it was opened from. */
  back?: React.ReactNode;
}) {
  // Its item, and the checklist it shows, stay where they are in the view
  // behind while it's open, whatever changes here (useLingering), from
  // whichever dialog shows it.
  useHold([item.id, ...checklist.map((c) => c.id)], open);
  const [pending, start] = useTransition();
  const { agentOptions, setAgent } = useAgentAssignment(item, start);
  // A viewer or commenter reads it all, changing nothing (commenters comment).
  const access = useListAccess(item.projectId);
  const canEdit = access === "edit";
  const listLabels = useListLabels(item.projectId);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const saves = useItemSaves();
  const [assignOpen, setAssignOpen] = useState(false);
  // A sub-item's assignee picker in the checklist, when one is open.
  const [childPickerFor, setChildPickerFor] = useState<string | null>(null);
  const completed = item.completedAt !== null;
  // Closed without being done: an ✕ and a dashed strike, never the green tick.
  const cancelled = completed && item.cancelled;
  const [cancelOpen, setCancelOpen] = useState(false);
  const today = useToday();
  // Which day it was done: held, like a date. Picked from the calendar too,
  // which isn't a menu item, so the menu is closed here.
  const [doneOnOpen, setDoneOnOpen] = useState(false);
  // Open, it's ticked off first, which asks about the open work under it.
  async function setDoneOn(day: string) {
    setDoneOnOpen(false);
    const subItems = item.completedAt === null ? await changes.askSubItems(item) : "close";
    if (!subItems) return;
    start(async () => {
      await runAction(saves.setCompletedOn(item.id, day, subItems), `change when “${item.title}” was done`);
    });
  }
  const [newParentOpen, setNewParentOpen] = useState(false);
  // The item's fields, when they aren't pinned, are scrolled under the top
  // row. The row then gets a line, like the footer's.
  const [underTopRow, setUnderTopRow] = useState(false);
  const bodyRef = useCallback((body: HTMLDivElement | null) => {
    const unpin = pinnedHeader(body);
    const fields = body?.firstElementChild;
    if (!body || !fields) return unpin;
    // A pinned header stays at the top, so only an unpinned one moves up.
    // Measured on resize too: the fields can pin or unpin without a scroll.
    const measure = () =>
      setUnderTopRow(fields.getBoundingClientRect().top < body.getBoundingClientRect().top);
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    observer.observe(fields);
    body.addEventListener("scroll", measure, { passive: true });
    return () => {
      unpin?.();
      observer.disconnect();
      body.removeEventListener("scroll", measure);
    };
  }, []);
  // Done and cancelled titles share the strike; the ✕ and chip tell them apart.
  const strike = "text-neutral-400 line-through";
  const ref = formatItemRef(prefix, item.number);
  const { assigneesById, setAssignees } = useOptimisticAssignees([item, ...checklist]);
  const assigneeIds = assigneesById[item.id];
  const assigned = assignees.filter((a) => assigneeIds.includes(a.userId));
  // The item's labels ahead of the server (rule 3), with the emoji shown for
  // new ones until the list has them.
  const [labels, showLabels] = useOptimistic(item.labels);
  const [newLabelEmoji, setNewLabelEmoji] = useState<Record<string, LabelEmoji>>({});
  // Switching to another item (a sub-item or the parent) drops the last one's.
  const [labelsFor, setLabelsFor] = useState(item.id);
  if (labelsFor !== item.id) {
    setLabelsFor(item.id);
    setNewLabelEmoji({});
  }
  const [, startLabels] = useTransition();
  // Images on their way up show at once, dimmed, until saved (provisional);
  // one removed goes at once, back if the save fails (optimistic).
  const { uploading, begin, done } = useUploading();
  const uploadingHere = uploading.filter((u) => u.for === item.id);
  const [removedImages, setRemovedImages] = useState<string[]>([]);
  const shownImages = item.attachments.filter((a) => !removedImages.includes(a.id));
  function attachImages(files: File[]) {
    for (const file of files) {
      const image = begin(file, item.id);
      void runAction(
        imageForm(file).then((form) => saves.addAttachment(item.id, form)),
        `attach the image to “${item.title}”`,
      ).finally(() => done(image));
    }
  }
  function removeImage(id: string) {
    setRemovedImages((cur) => [...cur, id]);
    void runAction(saves.removeAttachment(item.id, id), `remove the image from “${item.title}”`).finally(() =>
      setRemovedImages((cur) => cur.filter((r) => r !== id)),
    );
  }
  const { dragging, dropProps } = useImageDrop(canEdit ? attachImages : null);
  function setLabels(names: string[], added?: { name: string; emoji?: LabelEmoji }) {
    const emoji = added?.emoji;
    if (added && emoji) setNewLabelEmoji((cur) => ({ ...cur, [added.name]: emoji }));
    startLabels(async () => {
      showLabels(names);
      await runAction(
        saves.updateItem(item.id, {
          labels: names,
          labelEmoji: added && emoji ? { [added.name]: emoji } : undefined,
        }),
        `change the labels of “${item.title}”`,
      );
    });
  }
  const canAssignSelf = useMemo(
    () => assignees.some((a) => a.userId === viewerId),
    [assignees, viewerId],
  );

  const assign = useCallback(
    (ids: string[]) => setAssignees(item.id, ids),
    [setAssignees, item.id],
  );
  const openPicker = useCallback(() => setAssignOpen(true), []);
  // I adds you, or takes you off if you're already on it, leaving anyone else.
  const toggleMe = useCallback(() => {
    assign(toggleAssignee(assigneeIds, viewerId));
    setAssignOpen(false);
  }, [assign, assigneeIds, viewerId]);

  // While the dialog is open, ⌘./Ctrl+. copies the ref (Linear's shortcut).
  const { copied, copy } = useCopyItemRef(ref, { active: open });
  const { copied: linkCopied, copy: copyLink } = useCopyLink(itemPath(item.id));
  const follows = useFollowing(item);
  const following = follows?.following ?? false;

  // Linear's assignment shortcuts while the dialog owns the screen: A opens the
  // picker, I adds or removes me. Stays armed while the picker is open so the I
  // hint shown on the "me" row works there (useItemShortcuts listens ahead of
  // the menu's typeahead). No deferToDialog: this is the dialog
  // the shortcuts defer to, so it should respond.
  // While a sub-item's picker is open, I toggles me on that sub-item (as its
  // menu's hint says) and A does nothing, rather than both acting on this item.
  const toggleMeOnChild = useCallback(() => {
    if (!childPickerFor) return;
    setAssignees(
      childPickerFor,
      toggleAssignee(assigneesById[childPickerFor] ?? [], viewerId),
    );
    setChildPickerFor(null);
  }, [assigneesById, setAssignees, childPickerFor, viewerId]);
  const noop = useCallback(() => {}, []);
  // D opens the due date, X ticks the item, ⌫ deletes it (asking first).
  const [dueOpen, setDueOpen] = useState(false);
  useItemShortcuts({
    active: open && childPickerFor === null && !dueOpen && canEdit,
    onOpenPicker: openPicker,
    onAssignToMe: canAssignSelf ? toggleMe : undefined,
    onDue: () => !pending && setDueOpen(true),
    onToggleDone: () => toggle(),
    onCancel: cancelled ? undefined : () => !pending && setCancelOpen(true),
    onDelete: () => del(),
  });
  useItemShortcuts({
    active: open && childPickerFor !== null,
    onOpenPicker: noop,
    onAssignToMe: canAssignSelf ? toggleMeOnChild : undefined,
  });

  // On closing, however it closes: reset the picker so a closed dialog never
  // reopens with it already open (which would also disarm the A/I shortcuts).
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setConfirmingDelete(false);
      setAssignOpen(false);
      setDueOpen(false);
      setChildPickerFor(null);
    }
  }

  const changes = useItemChanges();
  const move = useMoveItem();
  const selection = useContext(SelectedItemContext);
  function toggle() {
    changes.setCompleted(item, !completed);
  }

  function del() {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    // Deleting the item the board's keys selected moves the selection on.
    if (selection?.get() === item.id) selection.select(rowAfterDelete(item.id));
    changes.deleteItem(item);
    onClose();
  }

  return (
    <>
    {/* The ref, follow and close row stays above the scrolling body, so
        however long the item, closing it is never a scroll away. */}
      <div className={`flex min-w-0 shrink-0 items-center gap-1 border-b px-4 pt-3 pb-2 ${underTopRow ? "border-neutral-200 dark:border-neutral-800" : "border-transparent"}`}>
        {back}
        <button
          type="button"
          onClick={() => void copy()}
          title={`Copy ID (${modifierSymbol()}.)`}
          className={`${back ? "" : "-ml-1.5 "}inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] tracking-wide touch:py-1.5 touch:text-xs text-neutral-500 transition hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800`}
        >
          {copied ? (
            <Check className="size-3 opacity-70" />
          ) : (
            <Copy className="size-3 opacity-70" />
          )}
          {copied ? "Copied" : ref}
        </button>
        <button
          type="button"
          onClick={() => void copyLink()}
          title="Copy link"
          aria-label="Copy link"
          className="inline-flex shrink-0 items-center rounded p-1 text-neutral-500 transition hover:bg-neutral-100 touch:p-1.5 dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          {linkCopied ? <Check className="size-3 opacity-70" /> : <Link2 className="size-3 opacity-70" />}
        </button>
        {follows && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-pressed={following}
            aria-label={following ? "Unfollow" : "Follow"}
            title={following ? "Unfollow" : "Follow: get notified of changes"}
            onClick={() => follows.setFollowing(item, !following)}
            className="ml-auto text-neutral-500"
          >
            {/* Filled while you follow it, like a pressed toggle. */}
            <Bell className={following ? "fill-current text-foreground" : ""} />
          </Button>
        )}
        <ResponsiveDialogCloseButton className={follows ? "" : "ml-auto"} />
      </div>
    {/* One scrolling body, the item's fields included, so on a phone the
        drawer's keyboard handling can bring any field above the keyboard:
        fixed fields would take most of what's left of the drawer once the
        keyboard's up, hiding the checklist input. On desktop the fields stay
        put over the rest, as in New item. */}
    {/* Images dropped or pasted anywhere in it attach to the item. */}
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      {...dropProps}
      onPaste={(e) => {
        const files = canEdit ? imageFiles(e.clipboardData.files) : [];
        if (!files.length) return;
        e.preventDefault();
        attachImages(files);
      }}
    >
    {dragging && <DropOverlay label="Drop to attach" />}
    <ResponsiveDialogBody inset="none" ref={bodyRef}>
    <ResponsiveDialogHeader stack className="pt-0 bg-popover pb-4 md:sticky md:top-0 md:z-10 data-tall:static">
      <div className="flex items-start gap-2">
        {!canEdit ? (
          <span
            role="img"
            aria-label={cancelled ? "Cancelled" : completed ? "Done" : "Not done"}
            className={`mt-px shrink-0 ${cancelled ? "text-neutral-400" : completed ? "text-green-600 dark:text-green-500" : "text-neutral-300 dark:text-neutral-600"}`}
          >
            {cancelled ? <CircleX className="size-6" /> : completed ? <CheckCircle2 className="size-6" /> : <Circle className="size-6" />}
          </span>
        ) : (
        <button
          type="button"
          // Shift-click cancels instead, as on the board's circle.
          onClick={(e) => (e.shiftKey && !cancelled ? setCancelOpen(true) : toggle())}
          disabled={pending}
          aria-pressed={completed}
          aria-label={cancelled ? "Cancelled" : completed ? "Completed" : "Complete"}
          title={cancelled ? "Reopen (X)" : `${completed ? "Mark as not done" : "Complete"} (X) · Shift-click to cancel (⇧X)`}
          className={`mt-px shrink-0 rounded-full transition disabled:opacity-50 ${
            cancelled
              ? "text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
              : completed
              ? "text-green-600 hover:text-green-700 dark:text-green-500"
              : "text-neutral-400 hover:text-green-600 dark:text-neutral-500 dark:hover:text-green-500"
          }`}
        >
          {cancelled ? <CircleX className="size-6" /> : completed ? <CheckCircle2 className="size-6" /> : <Circle className="size-6" />}
        </button>
        )}
        <ResponsiveDialogTitle className="min-w-0 flex-1">
          {!canEdit ? (
            <span
              className={`block w-full break-words text-base leading-6 font-medium ${
                completed ? strike : ""
              }`}
            >
              <InlineCode>{item.title}</InlineCode>
            </span>
          ) : (
          <EditableText
            value={item.title}
            draftKey={`item:${item.id}:title`}
            onSave={(next) =>
              runAction(saves.updateItem(item.id, { title: next }), `rename “${item.title}”`)
            }
            required
            className={`block w-full break-words text-base leading-6 font-medium ${
              completed ? strike : ""
            }`}
            inputClassName="w-full text-base"
            renderValue={(title) => <InlineCode>{title}</InlineCode>}
          />
          )}
        </ResponsiveDialogTitle>
      </div>
      <ResponsiveDialogDescription className="sr-only">
        Item details for {item.title}
      </ResponsiveDialogDescription>
      {!canEdit ? (
        <ReadOnlyFields
          item={item}
          parent={parent}
          assigned={assigned}
          labelEmoji={(name) => listLabels.find((l) => l.name === name)?.emoji ?? null}
          onOpenItem={onOpenItem}
        />
      ) : (
      <div className="space-y-3 pl-8">
        <EditableText
          value={item.description ?? ""}
          draftKey={`item:${item.id}:description`}
          onSave={(next) =>
            runAction(
              saves.updateItem(item.id, { description: next || null }),
              `save the description of “${item.title}”`,
            )
          }
          multiline
          placeholder="Add description…"
          className="block w-full break-words text-sm text-neutral-600 dark:text-neutral-300"
          inputClassName="w-full text-sm"
          renderValue={(description) => <Markdown>{description}</Markdown>}
        />
        {/* Right-clicking a chip opens its picker, as clicking it does. */}
        <div className="flex flex-wrap items-center gap-1.5" onContextMenu={openPickerOnContextMenu}>
          <DueChip
            key={`due:${item.id}`}
            open={dueOpen}
            setOpen={setDueOpen}
            due={item.dueDate ? { dueDate: item.dueDate, dueFrom: item.dueFrom } : null}
            done={completed}
            disabled={pending}
            onChange={(due) =>
              start(async () => {
                await runAction(
                  // Clear on Someday brings it back undated.
                  saves.updateItem(item.id, due ?? (item.somedayAt !== null ? { someday: false } : { dueDate: null })),
                  `change the due date of “${item.title}”`,
                );
              })
            }
            someday={item.somedayAt !== null}
            onSomeday={
              item.parentId === null
                ? () =>
                    start(async () => {
                      await runAction(
                        saves.updateItem(item.id, { someday: true }),
                        `move “${item.title}” to Someday`,
                      );
                    })
                : undefined
            }
            smart={
              repeatOf(item)
                ? undefined
                : {
                    rule: item.smartRule,
                    panel: (onPlain) => <SmartDuePanel item={item} disabled={pending} onPlain={onPlain} />,
                  }
            }
          />
          <RepeatChip
            key={`repeat:${item.id}`}
            repeat={repeatOf(item)}
            completedAt={item.completedAt}
            // A smart due date can't repeat yet (core/smartDue.ts).
            disabled={pending || item.smartRule !== null}
            onChange={(repeat) =>
              start(async () => {
                await runAction(
                  saves.updateItem(item.id, { repeat }),
                  `change how “${item.title}” repeats`,
                );
              })
            }
          />
          <AssigneeChip
            assigned={assigned}
            disabled={pending}
            open={assignOpen}
            setOpen={setAssignOpen}
          >
            <AssigneeOptions
              selected={assigneeIds}
              assignees={assignees}
              viewerId={viewerId}
              onChange={assign}
              agents={agentOptions}
              onAgentChange={setAgent}
            />
          </AssigneeChip>
          {/* Not for an item in an archived list, which isn't a move target. */}
          {move?.groups.some((g) => g.lists.some((l) => l.id === item.projectId)) && (
            <MoveToListPicker
              item={item}
              disabled={pending}
              className={CHIP}
              onPick={(projectId) => {
                // The item leaves this list, so the sheet takes over.
                onClose();
                move?.open(item, projectId);
              }}
            />
          )}
          <LabelChips
            key={item.id}
            projectId={item.projectId}
            value={labels}
            onChange={setLabels}
            draftEmoji={newLabelEmoji}
            chipClassName={labels.length ? `${EMPTY_CHIP} px-2` : EMPTY_CHIP}
          />
          <ImageChip disabled={pending} onFiles={attachImages} />
          {parent ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-disabled={pending || undefined}
                title="Sub-item of"
                data-item-ref={formatItemRef(prefix, parent.number)}
                className={CHIP}
              >
                <IndentIncrease />
                <span className="max-w-48 truncate">
                  {parent.completedAt !== null ? (
                    <Struck className="[--strike-gap:var(--color-popover)]">{parent.title}</Struck>
                  ) : (
                    parent.title
                  )}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuItem onClick={() => onOpenItem(parent)}>
                  <CornerLeftUp />
                  Open parent
                </DropdownMenuItem>
                {changes.canMoveOut(item, parent.parentId) && (
                  <DropdownMenuItem onClick={() => changes.setParent(item, parent.parentId)}>
                    <IndentDecrease />
                    Move out
                  </DropdownMenuItem>
                )}
                {/* The touch way to move it under another item, where there's room. */}
                {nestTargets.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Sub-item of…</DropdownMenuLabel>
                  </>
                )}
                {nestTargets.map((t) => (
                  <DropdownMenuItem
                    key={t.id}
                    data-item-ref={formatItemRef(prefix, t.number)}
                    onClick={() => changes.setParent(item, t.id)}
                  >
                    <span className="truncate">{t.title}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : parentTitle ? (
            <span title="Sub-item of" className={CHIP}>
              <IndentIncrease />
              <span className="max-w-48 truncate">{parentTitle}</span>
            </span>
          ) : (
            // The touch way to nest an existing task, where there's no
            // row menu, or to give it a new one (refused where it'd go
            // past three levels). A sub-item whose parent they can't see
            // lands here too: it can't get one.
            item.parentId === null && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-disabled={pending || undefined}
                  aria-label="Make it a sub-item of…"
                  className={EMPTY_CHIP}
                >
                  <IndentIncrease />
                  <span data-replay-safe>Parent</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuItem onClick={() => setNewParentOpen(true)}>
                    <ListTree />
                    New parent…
                  </DropdownMenuItem>
                  {nestTargets.length > 0 && <DropdownMenuSeparator />}
                  {nestTargets.map((t) => (
                    <DropdownMenuItem
                      key={t.id}
                      data-item-ref={formatItemRef(prefix, t.number)}
                      onClick={() => changes.setParent(item, t.id)}
                    >
                      <span className="truncate">{t.title}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )
          )}
        </div>
      </div>
      )}
    </ResponsiveDialogHeader>

    <div className="space-y-5 px-4 py-4">
      <AgentWork item={item} assignees={assignees} />

      {/* Checklists go three levels deep: an item or a sub-item can have one. */}
      {(!item.parentId || parent?.parentId === null) && (
        <Field
          label={
            checklist.length
              ? `Checklist · ${checklist.filter((c) => c.completedAt !== null).length}/${checklist.length}`
              : "Checklist"
          }
        >
          <Checklist
            parent={item}
            prefix={prefix}
            items={checklist}
            assignees={assignees}
            viewerId={viewerId}
            onOpenItem={(child) => {
              setChildPickerFor(null);
              onOpenItem(child);
            }}
            assigneesById={assigneesById}
            onAssign={setAssignees}
            pickerFor={childPickerFor}
            onPickerFor={setChildPickerFor}
            focusId={cameFrom}
            readOnly={!canEdit}
          />
        </Field>
      )}

      {(shownImages.length > 0 || uploadingHere.length > 0) && (
        <Field label="Images">
          <ImageThumbs
            images={shownImages}
            uploading={uploadingHere}
            onRemove={canEdit ? removeImage : undefined}
          />
        </Field>
      )}

      {item.prLinks.length > 0 && (
        <Field label="Pull requests">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {item.prLinks.map((link) => (
              <PrLink key={link.id} url={link.prUrl} state={link.prState} className="text-sm" />
            ))}
          </div>
        </Field>
      )}

      <ItemSource source={item.source} />

      <Field label="Comments">
        <ItemComments key={item.id} item={item} viewerId={viewerId} people={assignees} />
      </Field>

      <ItemActivity item={item} viewerId={viewerId} focus={focusActivity} />
    </div>
    </ResponsiveDialogBody>
    </div>

    <ResponsiveDialogFooter className="justify-between py-2.5">
      <span data-replay-safe className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-neutral-400">
        {cancelled && item.completedAt ? (
          <>
            <span>
              Cancelled {dayLabel(item.completedAt)}
              {item.cancelReason && `: ${item.cancelReason}`}
            </span>
            <CancelledChip item={item} />
          </>
        ) : completed && item.completedAt && canEdit && today ? (
          // Phones have no right-click, so the day it was done changes here.
          <DropdownMenu open={doneOnOpen} onOpenChange={(next) => setDoneOnOpen(next && !pending)}>
            <DropdownMenuTrigger
              aria-disabled={pending || undefined}
              title="Change when it was done"
              className="-mx-1.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 transition hover:bg-neutral-100 hover:text-neutral-600 aria-disabled:opacity-50 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
            >
              Completed {dayLabel(item.completedAt)}
              <ChevronDown className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Done</DropdownMenuLabel>
                <DoneOnItems menu="dropdown" done={dayOf(item.completedAt)} today={today} onPick={setDoneOn} />
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : completed && item.completedAt ? (
          `Completed ${dayLabel(item.completedAt)}`
        ) : (
          `Created ${dayLabel(item.createdAt)}`
        )}
      </span>
      {canEdit ? (
        <span className="flex shrink-0 items-center gap-1">
        {!cancelled && (
          <Button
            variant="ghost"
            size="sm"
            data-replay-safe
            onClick={() => setCancelOpen(true)}
            disabled={pending}
            className="text-neutral-500"
          >
            <CircleX />
            Cancel…
          </Button>
        )}
        <Button
          variant={confirmingDelete ? "destructive" : "ghost"}
          size="sm"
          data-replay-safe
          onClick={del}
          disabled={pending}
          className={confirmingDelete ? "" : "text-neutral-500 hover:text-destructive"}
        >
          <Trash2 />
          {confirmingDelete ? "Confirm delete?" : "Delete"}
          {!confirmingDelete && <Kbd className="ml-0.5">⌫</Kbd>}
        </Button>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-xs text-neutral-400">
          {access === "comment" ? <MessageSquare className="size-3.5" /> : <Eye className="size-3.5" />}
          {access === "comment" ? "Can comment" : "View only"}
        </span>
      )}
    </ResponsiveDialogFooter>
    {cancelOpen && <CancelItemDialog item={item} open={cancelOpen} onOpenChange={setCancelOpen} />}
    {newParentOpen && (
      // Opens the new parent once it's added, to add the other steps to its checklist.
      <NewParentDialog item={item} open={newParentOpen} onOpenChange={setNewParentOpen} onAdded={onOpenItem} />
    )}
    </>
  );
}

/**
 * The photo of a page an item was added from, whole, with its line
 * highlighted, or the screenshot it was added with. Nothing for an item that
 * wasn't added from one.
 */
function ItemSource({ source }: { source: BoardItem["source"] }) {
  if (!source) return null;
  return (
    <Field label={`${source.kind === "screenshot" ? "Screenshot" : "From a photo"} · ${dayLabel(source.createdAt)}`}>
      <a href={`/api/sources/${source.sourceId}/photo`} target="_blank" rel="noreferrer" className="block">
        <SourcePhoto
          sourceId={source.sourceId}
          highlight={source.region}
          width={source.width}
          height={source.height}
          alt={source.kind === "screenshot" ? "The screenshot it was added with" : undefined}
        />
      </a>
    </Field>
  );
}
