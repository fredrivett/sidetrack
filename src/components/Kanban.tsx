"use client";

import { toast } from "sonner";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  startTransition,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ComponentProps,
} from "react";
import type { AssigneeView, PendingInviteView } from "@/core/members";
import {
  getItemWithSubItemsAction,
  historyAction,
  historyDayAction,
  listDoneBeforeAction,
  reorderProjectAction,
  reorderSpaceAction,
  setProjectSpaceAction,
  setBoardFiltersAction,
  setTimeZoneAction,
} from "@/app/actions";
import type { Label, ListAccess, NotificationLevel, OnlyWithin, Project } from "@/core/schema";
import type { BoardItem } from "@/core/boardItems";
import type { NotificationView } from "@/core/notifications";
import type { PendingSpaceInviteView, SpaceView } from "@/core/spaces";
import { activeFilterCount, type ItemFilters, matchesFilters } from "@/lib/filters";
import { isEditableTarget, matchesShortcut } from "@/lib/keyboard";
import { LOCALE_COOKIE } from "@/lib/time";
import { HeartHandshake, MessageSquarePlus, Plus, Rewind, SquareKanban, Sunrise } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AddProjectButton } from "./AddProjectButton";
import { AuditDialog } from "./AuditDialog";
import { BoardHeader, BoardMain, BoardRail, MenuViewTitle } from "./BoardLayout";
import { CommandPalette } from "./CommandPalette";
import { AgendaView } from "./AgendaView";
import { listsIn, RewindView, rewindDay, type HistoryData } from "./RewindView";
import { useMediaQuery } from "./ui/use-media-query";
import { FilterMenu } from "./FilterMenu";
import { InvitesBanner } from "./InvitesBanner";
import type { JoinRequestView } from "@/core/agents";
import { refreshIfCurrent } from "./LatestDeploy";
import { ItemDetailDialog, ItemDetailView } from "./ItemDetailDialog";
import { BoardDrag } from "./BoardDrag";
import { NewItemDialog } from "./NewItemDialog";
import { NotificationsInbox } from "./NotificationsInbox";
import { PostsMenu, PostsProvider } from "./PostCard";
import { formatItemRef } from "@/lib/itemRef";
import { FollowsProvider } from "./follows";
import { ItemRefsProvider, type OpenItemRef, OpenItemRefProvider } from "./item-refs";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { NotificationLevelsProvider, saveLevel } from "./notification-levels";
import { type FeedbackAbout, FeedbackDialog } from "./FeedbackDialog";
import { NewProjectDialog } from "./NewProjectDialog";
import { EAGER_LISTS, LIST_IN_VIEW, listInView, ProjectColumn } from "./ProjectColumn";
import { DeferringView } from "./Deferred";
import { PullToSearch } from "./PullToSearch";
import { runAction } from "./run-action";
import { ShareDialog } from "./ShareDialog";
import { CheckInsView, type CheckIn, type MyDay } from "./CheckInsView";
import type { DayShareInvite } from "@/core/dayShares";
import { InviteDialog } from "./InviteDialog";
import type { InvitationView } from "@/core/invitations";
import { ShareDayDialog } from "./ShareDayDialog";
import { InstallReporter } from "./GetStarted";
import type { GetStarted } from "@/lib/getStarted";
import { SpaceContextMenu, SpaceMenu } from "./SpaceMenu";
import { saveCollapsedTrays, SpaceTray } from "./SpaceTray";
import { useDayStart, useToday } from "./use-day-start";
import { claimDrafts } from "./use-draft";
import { useStoredState, writeStored } from "./use-stored-state";
import { useItemDetailDialog } from "./use-item-detail-dialog";
import { useSameContent } from "./use-same-content";
import { sameContent } from "@/lib/same-content";
import { LabelsContext } from "./Labels";
import { LiveUpdates } from "./LiveUpdates";
import { ReactScan } from "./ReactScan";
import { ListAccessContext } from "./list-access";
import { type ListMove, moveInLists, RemoveListContext, useOptimisticLists } from "./use-list-saves";
import { flipColumns, ListDragging, MoveListDialog, type TrayView } from "./ListDrag";
import {
  applySaved,
  isSaved,
  ItemChangesContext,
  useOptimisticItems,
  useSavedItems,
} from "./use-optimistic-items";
import { defaultItemSaves, type ItemSaves, ItemSavesContext } from "./item-saves";
import { assigneeName, type AvatarUser } from "./UserAvatar";
import type { ChangelogPost } from "@/lib/changelog";
import { UserMenu } from "./UserMenu";
import { createSelection, NAV_KEYS, SelectedItemContext, stepItemRow } from "./useItemShortcuts";
import { createHolds, HoldsContext } from "./use-lingering";

/**
 * A list (a "project" in code) plus per-viewer display data: whether the viewer owns it (vs. it
 * being shared with them), and its display ref-prefix (qualified `alice/SID`
 * when the prefix clashes on this board, bare `SID` otherwise).
 */
export type ProjectView = Project & {
  isOwner: boolean;
  /** What the viewer can do on it: edit, comment or only view. */
  access: ListAccess;
  /** Whose items the viewer sees, when they see only someone's (\`Lorna\`); null for the whole list. */
  onlyItemsOf: { name: string; within: OnlyWithin | null } | null;
  refPrefix: string;
  /** Offered to the admin while the list has no repository: see suggestedRepositories. */
  suggestedRepository?: string;
};

/** The header's views, each at its own path (/brief, /board); / opens the Brief. */
const BOARD_VIEWS = [
  ["brief", "Brief", Sunrise],
  ["board", "Board", SquareKanban],
  ["check-ins", "Check-ins", HeartHandshake],
  ["rewind", "Rewind", Rewind],
] as const;
/** The switch's views, plus Archived, which the account menu opens (/archived). */
export type BoardView = (typeof BOARD_VIEWS)[number][0] | "archived";


const NO_CHECK_INS: CheckIn[] = [];
const NO_DAY_SHARE_INVITES: DayShareInvite[] = [];

// One empty list each, so a list with nothing in it keeps the same props.
const NO_ITEMS: BoardItem[] = [];
const NO_TITLES: Record<string, string> = {};
const NO_INVITES: InvitationView[] = [];
const NO_ASSIGNEES: AssigneeView[] = [];
type HistoryDayRead = Awaited<ReturnType<typeof historyDayAction>>;

/** `copy` with `items`, or `copy` itself when they are its own (applySaved left them). */

function keep<T extends { items: BoardItem[] }>(copy: T, items: BoardItem[]): T {
  return items === copy.items ? copy : { ...copy, items };
}

const NEW_ITEM_CLOSED: { open: boolean; projectId: string | null; dueToday?: boolean } = {
  open: false,
  projectId: null,
};

const SHARE_CLOSED: { open: boolean; projectId: string | null; projectName: string } = {
  open: false,
  projectId: null,
  projectName: "",
};

export function Kanban({
  viewerId,
  viewer,
  timeZone,
  initialView,
  overdueCollapsed,
  noDateCollapsed,
  noDateFoldedLists,
  getStarted,
  posts = [],
  projects: serverProjects,
  itemsByProject: serverItemsByProject,
  completedSince,
  labelsByProject,
  assigneesByProject,
  pendingInvites,
  spaces,
  trayOrder,
  pendingSpaceInvites,
  pendingPhotos,
  joinRequests = [],
  checkIns = NO_CHECK_INS,
  myDay,
  dayShareInvites = NO_DAY_SHARE_INVITES,
  joinInvites = NO_INVITES,
  parentTitles = NO_TITLES,
  refreshAt = null,
  initialCollapsedTrays,
  initialListId,
  initialItemId,
  initialActivityId = null,
  initialOpen = null,
  initialItemExtra,
  notifications,
  notificationLevels,
  filters: savedFilters,
  aiEnabled,
  feedbackEnabled = false,
  admin = false,
  seq,
}: {
  viewerId: string;
  /** The days people share with the viewer: their lists stay off the board. */
  checkIns?: CheckIn[];
  /** The viewer's own shared day and who sees it, for Check-ins. */
  myDay?: MyDay;
  /** Shared days waiting for the viewer to accept, on Check-ins. */
  dayShareInvites?: DayShareInvite[];
  /** Links to join sent from Invite people that nobody has accepted yet. */
  joinInvites?: InvitationView[];
  /** Titles of items, not theirs to see, that hold sub-items they see (hiddenParentTitles). */
  parentTitles?: Record<string, string>;
  /** When a day shown here turns over (the sharer's 4am), to reload then. */
  refreshAt?: number | null;
  /** The viewer's own display fields, for the avatar on the Account button. */
  viewer: AvatarUser | null;
  /** The timezone saved for the viewer, kept in step with their browser. */
  timeZone: string | null;
  /** From the path (/brief, /board, …), so a reload or shared link opens on the same view. */
  initialView: BoardView;
  /** Whether the viewer keeps the Agenda's Overdue section folded away. */
  overdueCollapsed: boolean;
  /** Whether the viewer keeps the Agenda's No date section folded away. */
  noDateCollapsed: boolean;
  /** The lists whose cards the viewer keeps folded in the Agenda's No date. */
  noDateFoldedLists: string[];
  /** Where the viewer is with the Agenda's Get started steps. */
  getStarted: GetStarted;
  /**
   * The changelog posts the viewer hasn't seen (postsToShow): a card in the
   * Brief's sidebar, a menu in the header on phones.
   */
  posts?: ChangelogPost[];
  projects: ProjectView[];
  /**
   * Every list's open items and its items finished at or after this, with
   * their checklists. Older finished items load on demand (the Done view,
   * ⌘K), into the same items.
   */
  itemsByProject: Record<string, BoardItem[]>;
  completedSince: number;
  /** Each list's labels, for every item's labels' emoji. */
  labelsByProject: Record<string, Label[]>;
  assigneesByProject: Record<string, AssigneeView[]>;
  pendingInvites: PendingInviteView[];
  /** Agents asking to join lists the viewer admins. */
  joinRequests?: JoinRequestView[];
  /** The Spaces the viewer has joined, with their role in each. */
  spaces: SpaceView[];
  /** The trays' ids in the viewer's order: "personal" and their Spaces. */
  trayOrder: string[];
  pendingSpaceInvites: PendingSpaceInviteView[];
  /** Photos an agent read, waiting to be reviewed and added. */
  pendingPhotos: Array<{ id: string; agentName: string | null }>;
  /** Trays ("personal" or Space ids) this browser has collapsed, from its cookie. */
  initialCollapsedTrays: string[];
  /** From `?p=`, the list the board opens centred on. */
  initialListId: string | null;
  /** From `?item=`, an item to open on load, as tapping a notification does. */
  initialItemId: string | null;
  /** The Activity row of that item to open at, ready to react to (?activity=). */
  initialActivityId?: string | null;
  /** ?open=: a dialog to open once, from a link elsewhere. */
  initialOpen?: "invite" | "share-day" | null;
  /** ?item= when it isn't on the board (done before this week), with its sub-items. */
  initialItemExtra: BoardItem[];
  notifications: NotificationView[];
  /** The notification levels the viewer has set, by scope. */
  notificationLevels: Record<string, NotificationLevel>;
  /** The viewer's own filters, as they last set them. */
  filters: ItemFilters;
  /** Whether Jev (TYPESAFE_API_KEY) is set up, for AI-only actions. */
  aiEnabled: boolean;
  /** Whether this deployment takes feedback (FEEDBACK_LIST_ID). */
  feedbackEnabled?: boolean;
  /** Whether the viewer is in ADMIN_USER_IDS, for the Admin tools in the account menu and ⌘K. */
  admin?: boolean;
  /** The number of the last change the page was rendered with (changeSeq). */
  seq: number;
}) {
  const railRef = useRef<HTMLDivElement>(null);

  // Rewind's counts for the weeks it shows, and the day picked there with
  // its items, which join the board's (below) so their rows tick and open
  // as anywhere. Read while Rewind is open (below, after the view), and
  // again whenever the server's items are (after any change), so an edit,
  // reopen or delete shows in them too.
  // The period picked; until then 26 weeks, or 12 on a phone.
  const [historyWeeks, setHistoryWeeks] = useState<number | null>(null);
  const phone = useMediaQuery("(max-width: 639px)");
  const rewindWeeks = historyWeeks ?? (phone ? 12 : 26);
  // Which lists it counts: every one ("all"), a Space's, or one list (RewindView's listsIn).
  const [historyScope, setHistoryScope] = useState("all");
  const [history, setHistory] = useState<HistoryData | null>(null);
  const [historyPicked, setHistoryPicked] = useState<string | null>(null);
  const [historyDay, setHistoryDay] = useState<HistoryDayRead | null>(null);
  // Days already read, so going back to one shows it at once, and the days
  // either side of the one picked, read ahead. Emptied whenever the server's
  // items are read again, as any of them may have changed.
  const historyDays = useRef(new Map<string, HistoryDayRead>());
  // Bumped by each save's or live update's rows, which a refresh of the
  // server's items doesn't follow, so the counts read again (below).
  const [historySaves, setHistorySaves] = useState(0);
  // A failed read of the counts stops until Try again, as Done's paging did.
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyTries, setHistoryTries] = useState(0);
  const [, startRead] = useTransition();

  // ⌘K's search isn't kept as state here: the board doesn't show it, and
  // re-rendering it as each search came in held up the typing. Only the
  // matches are, and only when they change.
  const search = useRef("");
  const searchRead = useRef(0);
  const [found, setFound] = useState<{ items: BoardItem[] } | null>(null);
  const readFound = useCallback(
    (typed: string) => {
      search.current = typed;
      const read = ++searchRead.current;
      const query = typed.trim();
      // Too short to read: the last search's matches go, so they don't
      // linger on the board.
      if (query.length < 2) {
        startTransition(() => setFound(null));
        return;
      }
      startRead(async () => {
        // Search is a bonus over the board's own items: a failure leaves those.
        const page = await listDoneBeforeAction({
          before: completedSince,
          limit: 20,
          query,
        }).catch((e) => {
          unstable_rethrow(e);
          return null;
        });
        if (!page || read !== searchRead.current) return;
        // In a transition, as an update after an await otherwise isn't: the
        // board re-renders with them, which the next key shouldn't wait for.
        startTransition(() =>
          setFound((had) => (had && sameContent(had.items, page.items, 4) ? had : { items: page.items })),
        );
      });
    },
    [completedSince],
  );
  // Read again whenever the server's items do (after any change).
  useEffect(() => {
    readFound(search.current);
  }, [readFound, serverItemsByProject]);

  const allItemsByProject = useMemo(() => {
    const extra = [
      ...(historyDay?.items ?? []),
      // Kept while the next search's are read; the palette shows only the
      // ones that match it.
      ...(found?.items ?? []),
    ];
    if (extra.length === 0) return serverItemsByProject;
    // The server's copy wins: an older item reopened is back on the board.
    // Only the lists that gain items are copied, so the rest keep their
    // arrays and their columns skip re-rendering.
    const seen = new Set(Object.values(serverItemsByProject).flat().map((i) => i.id));
    const merged: Record<string, BoardItem[]> = { ...serverItemsByProject };
    const copied = new Set<string>();
    for (const item of extra) {
      if (seen.has(item.id) || !merged[item.projectId]) continue;
      seen.add(item.id);
      if (!copied.has(item.projectId)) {
        copied.add(item.projectId);
        merged[item.projectId] = [...merged[item.projectId]];
      }
      merged[item.projectId].push(item);
    }
    return merged;
  }, [serverItemsByProject, historyDay, found]);

  // Items a notification or ?item= opens can be anywhere the viewer can open:
  // an archived list, or Done from before this week, which is fetched.
  const [fetchedItems, setFetchedItems] = useState<BoardItem[]>(initialItemExtra);
  // Rows item saves and live updates hand back, over the server's (see
  // useSavedItems). Rewind's day, ⌘K's matches and the
  // fetched items are copies no refresh replaces, so the rows go into them
  // too; otherwise an older item would show as it was until they're read
  // again.
  const saved = useSavedItems(allItemsByProject, seq, completedSince);
  const { merge: mergeSaved } = saved;
  // Which items are on a day on Check-ins is worked out on the server
  // (dayOnWholeLists, mySharedDay), so rows that are on one, or are someone's
  // whose day it is, may have moved in or out of it: Check-ins reloads for
  // them (below), rather than the page after every tick elsewhere. Kept
  // while the same, as each refresh sends checkIns and myDay anew: merge
  // depends on it, and every row on the saves that depend on merge.
  const dayIds = useSameContent({
    people: [...checkIns.map((c) => c.personId), ...(myDay?.shares.length ? [viewerId] : [])],
    items: [...checkIns.flatMap((c) => c.alsoItemIds), ...(myDay?.itemIds ?? [])],
  });
  const onDays = useMemo(
    () => ({ people: new Set(dayIds.people), items: new Set(dayIds.items) }),
    [dayIds],
  );
  const daysStale = useRef(false);
  // Shows rows at once: a live update's, which shouldn't wait for anything.
  const merge = useCallback(
    (rows: unknown) => {
      if (!isSaved(rows)) return;
      if (rows.items.some((i) => onDays.items.has(i.id) || i.assigneeIds.some((a) => onDays.people.has(a)))) {
        daysStale.current = true;
      }
      mergeSaved(rows);
      // Rewind's counts read again: a tick or a reopen changes them.
      setHistorySaves((n) => n + 1);
      // Each copy is kept as it was when the rows aren't in it, so it
      // doesn't re-render every list for a change it doesn't show.
      setHistoryDay((d) => d && keep(d, applySaved(d.items, rows)));
      for (const [day, read] of historyDays.current) historyDays.current.set(day, keep(read, applySaved(read.items, rows)));
      setFound((f) => f && keep(f, applySaved(f.items, rows)));
      setFetchedItems((had) => applySaved(had, rows));
    },
    [mergeSaved, onDays],
  );
  // A save's rows, in a transition: they then land in the same render that
  // stops showing its change ahead, rather than one of their own first (an
  // update after an await isn't part of the save's transition otherwise).
  // Only saves: a transition started while another is pending, such as a
  // ⌘K search's read, waits for it, and a live update shouldn't.
  const mergeSave = useCallback(
    (rows: unknown) => startTransition(() => merge(rows)),
    [merge],
  );
  // The fetched items read again whenever the server's items do (after any
  // change), as the Done view's pages and ⌘K's matches are, so a comment, PR,
  // agent or follow on one shows. Not on the first render, which sent them,
  // nor those back on the board, which the page now sends.
  const fetchedNow = useRef(fetchedItems);
  const pageItems = useRef(serverItemsByProject);
  /** The newest re-read's change number: one landing after it is older. */
  const fetchedSeq = useRef(0);
  useEffect(() => {
    fetchedNow.current = fetchedItems;
  }, [fetchedItems]);
  useEffect(() => {
    if (pageItems.current === serverItemsByProject) return;
    pageItems.current = serverItemsByProject;
    const onPage = new Set(Object.values(serverItemsByProject).flat().map((i) => i.id));
    const fetched = new Set(fetchedNow.current.map((i) => i.id));
    // Each with its checklist (/api/items reads groups), so just the tops.
    const tops = fetchedNow.current.filter(
      (i) => !onPage.has(i.id) && !(i.parentId && fetched.has(i.parentId)),
    );
    if (tops.length === 0) return;
    // In the background, so a failure leaves them as they were. Into them
    // alone: the board's own rows came with the page.
    fetch(`/api/items?ids=${tops.map((i) => encodeURIComponent(i.id)).join(",")}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (rows: unknown) => {
          if (!isSaved(rows) || rows.seq < fetchedSeq.current) return;
          fetchedSeq.current = rows.seq;
          setFetchedItems((had) => applySaved(had, rows));
        },
        () => {},
      );
  }, [serverItemsByProject]);
  const liveRows = useMemo(
    () => ({ asOf: saved.asOf, own: saved.own, merge }),
    [saved.asOf, saved.own, merge],
  );
  // Every view reads items and lists from here, so a change shown ahead of the
  // server (a tick, a delete, a move) shows at once wherever it appears.
  const [itemsByProject, itemChanges] = useOptimisticItems(saved.items, mergeSave);
  const itemSaves = useMemo<ItemSaves>(() => {
    const merged =
      <A extends unknown[]>(save: (...args: A) => Promise<unknown>) =>
      (...args: A) =>
        save(...args).then(mergeSave);
    return {
      ...defaultItemSaves,
      updateItem: merged(defaultItemSaves.updateItem),
      reorderItem: merged(defaultItemSaves.reorderItem),
      setItemParent: merged(defaultItemSaves.setItemParent),
      setItemsCollapsed: merged(defaultItemSaves.setItemsCollapsed),
      addSubItem: merged(defaultItemSaves.addSubItem),
    };
  }, [mergeSave]);
  const { lists: projects, removeList, moveList, moving: movingLists } = useOptimisticLists(serverProjects);
  // A list being dragged, shown where it would drop (ListDragging), and one
  // dropped on another Space's tray, waiting there for its move to be confirmed.
  const [listDrag, setListDrag] = useState<ListMove | null>(null);
  const [confirmingList, setConfirmingList] = useState<ListMove | null>(null);
  const [view, setView] = useState<BoardView>(initialView);
  // The view asked for, which the tabs show at once while the view itself
  // renders in the background (switchView). Kept outside React state so
  // that first frame re-renders the tabs alone, not the whole board.
  const [chosenView] = useState(() => valueStore(initialView));
  // The page shows the filters as soon as they're picked; saving them is so
  // the next visit, on any device, opens the same way. A save that fails
  // says so, and leaves them as picked on this page.
  const [filters, setFilters] = useState(savedFilters);
  function changeFilters(next: ItemFilters) {
    setFilters(next);
    void runAction(setBoardFiltersAction(next), "save your filters");
  }
  const switchView = useCallback(
    (next: BoardView) => {
      chosenView.set(next);
      // The tabs' frame paints first, then the view renders in one go. Not
      // a transition: rendering in slices between frames took the board
      // half as long again. The latest choice, so pressing 1 then 2 quickly
      // doesn't render the Brief in between.
      requestAnimationFrame(() => setTimeout(() => setView(chosenView.get())));
    },
    [chosenView],
  );
  // The path follows once the view is on screen: Next answers replaceState
  // with a transition of its own, which would hold up the view's.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.pathname === `/${view}`) return;
    url.pathname = `/${view}`;
    window.history.replaceState(null, "", url.toString());
  }, [view]);

  // The lists Rewind counts, null for all of them; the same while the same.
  const historyListKey =
    listsIn(
      historyScope,
      projects.filter((p) => p.status === "active"),
    )?.join(" ") ?? null;
  const historyListIds = useMemo(() => (historyListKey === null ? null : historyListKey.split(" ").filter(Boolean)), [historyListKey]);
  // Rewind's reads (see its state, above). The counts read once it's open;
  // the day picked from the days read, or once it has stayed picked a moment.
  useEffect(() => {
    if (view !== "rewind" || historyFailed) return;
    let stale = false;
    startRead(async () => {
      // A signed-out read rejects with Next's redirect to /login; let that
      // through so it navigates.
      const counts = await historyAction(rewindWeeks, historyListIds).catch((e) => {
        unstable_rethrow(e);
        return null;
      });
      if (stale) return;
      if (counts) setHistory(counts);
      else setHistoryFailed(true);
    });
    return () => {
      stale = true;
    };
  }, [view, rewindWeeks, historyListIds, historyFailed, historyTries, serverItemsByProject, historySaves]);
  const historyShown = rewindDay(history, historyPicked);
  // A new cache, so a read still in flight from before lands in the old one.
  useEffect(() => {
    historyDays.current = new Map();
  }, [serverItemsByProject]);
  useEffect(() => {
    if (view !== "rewind" || !historyShown || !history) return;
    const cache = historyDays.current;
    let stale = false;
    // The days either side, read quietly: a failure only means reading it when it's picked.
    const readAhead = () => {
      const at = history.days.indexOf(historyShown);
      for (const day of [at > history.from ? history.days[at - 1] : undefined, history.days[at + 1]]) {
        if (!day || cache.has(day)) continue;
        historyDayAction(day)
          .then((read) => void cache.set(day, read))
          .catch((e) => {
            unstable_rethrow(e);
          });
      }
    };
    const had = cache.get(historyShown);
    if (had) {
      setHistoryDay(had);
      readAhead();
      return;
    }
    // Once it has stayed picked a moment, so dragging across the chart reads only the day it stops on.
    const read = setTimeout(
      () =>
        void runAction(
          historyDayAction(historyShown).then((day) => {
            cache.set(historyShown, day);
            if (stale) return;
            setHistoryDay(day);
            readAhead();
          }),
          "load that day",
        ),
      150,
    );
    return () => {
      stale = true;
      clearTimeout(read);
    };
  }, [view, historyShown, history, serverItemsByProject]);
  const retryHistory = useCallback(() => {
    setHistoryFailed(false);
    setHistoryTries((n) => n + 1);
  }, []);

  const router = useRouter();
  // Check-ins, on screen or once it's opened, reloads for rows on a day (merge).
  useEffect(() => {
    if (view !== "check-ins" || !daysStale.current) return;
    daysStale.current = false;
    void refreshIfCurrent(router);
  }, [view, saved.items, router]);
  // Drafts left here by someone else, or for a week, go (use-draft.ts).
  useEffect(() => claimDrafts(viewerId), [viewerId]);
  // Agents work out "today" in the viewer's timezone (list_today), so save
  // the browser's whenever it differs, e.g. after travelling. A tab left open
  // across a flight rechecks when it comes back into view.
  useEffect(() => {
    function sync() {
      // The server writes due labels in this locale on the next load.
      const locale = Intl.DateTimeFormat().resolvedOptions().locale;
      document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; path=/; max-age=31536000; samesite=lax`;
      const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (browserZone && browserZone !== timeZone) {
        // Saving it reloads the board through LiveUpdates, so repeating
        // items reopen by the viewer's day. Not router.refresh() here: on
        // first load that raced the item dialog opening, and Next answered
        // with a full page load.
        void setTimeZoneAction(browserZone);
      }
    }
    sync();
    function onVisible() {
      if (document.visibilityState === "visible") sync();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [timeZone]);

  // When the day turns over with the page open (or a tab comes back the next
  // morning), reload the board: the server reopens repeating items due today.
  const dayStart = useDayStart();
  const shownDay = useRef(dayStart);
  useEffect(() => {
    if (!Number.isFinite(dayStart)) return;
    if (Number.isFinite(shownDay.current) && shownDay.current !== dayStart) {
      void refreshIfCurrent(router);
    }
    shownDay.current = dayStart;
  }, [dayStart, router]);
  const [audit, setAudit] = useState<{ open: boolean; projectId?: string }>({
    open: false,
  });
  // Kept for this tab, so New item and its draft come back after a reload.
  const [newItem, setNewItem] = useStoredState("new-item", NEW_ITEM_CLOSED, "session");
  // New list starts in the Space of the tray whose + opened it, else in none.
  // `thenItem`: opened from adding an item with no list to put it in, so the
  // new list goes on to New item, `dueToday` as asked.
  const [newList, setNewList] = useState<{ open: boolean; spaceId: string; thenItem?: { dueToday?: boolean } }>(
    { open: false, spaceId: "" },
  );
  // Kept for this tab, so Invite people and its draft come back after a reload.
  const [inviting, setInviting] = useStoredState("inviting", false, "session");
  // Share my day: open with who it's for, "" for nobody yet.
  const [sharingDay, setSharingDay] = useStoredState<string | null>("sharing-day", null, "session");
  // Kept for this tab, so Share and its draft come back after a reload.
  const [share, setShare] = useStoredState("share", SHARE_CLOSED, "session");

  // Active lists are on the board, in the viewer's order. Archived lists, and
  // their items, show only in the Archived view, in the same order. Each
  // keeps its own neighbours and ends for the Move items, so a move never
  // crosses into the other (where the position change wouldn't show).
  const active = projects.filter((p) => p.status === "active");
  const archived = projects.filter((p) => p.status === "archived");
  // The lists the views' dialogs (an item's, New item) can reach: archived
  // ones too only from the Archived view.
  const shown = view === "archived" ? projects : active;

  // For someone in a Space, the board groups lists on trays, in their own
  // order: "Personal" for lists in none of their Spaces, and one per Space,
  // empty ones included.
  // Collapsed trays are remembered per browser in a cookie, so the board
  // renders them collapsed from the first paint. The tray holding ?p='s list
  // starts open, so a link to a list shows it.
  const trays = trayOrder.flatMap((id) =>
    id === "personal"
      ? [{ id, name: "Personal", icon: null, color: null, admin: false, canAdd: true }]
      : spaces
          .filter((s) => s.id === id)
          .map((s) => ({
            id,
            name: s.name,
            icon: s.icon,
            color: s.color,
            admin: s.role === "admin",
            // Space viewers and commenters can't put lists in it.
            canAdd: s.role === "admin" || s.role === "member",
          })),
  );
  const trayOf = (p: ProjectView) =>
    spaces.find((s) => s.id === p.spaceId)?.id ?? "personal";
  const trayByList: Record<string, string> = Object.fromEntries(
    active.map((p) => [p.id, trayOf(p)]),
  );
  const [collapsedTrays, setCollapsedTrays] = useState(() => {
    const collapsed = new Set(initialCollapsedTrays);
    if (initialListId) collapsed.delete(trayByList[initialListId]);
    return collapsed;
  });
  function setTrayCollapsed(trayId: string, value: boolean) {
    const next = new Set(collapsedTrays);
    if (value) next.add(trayId);
    else next.delete(trayId);
    setCollapsedTrays(next);
    saveCollapsedTrays([...next]);
    // Once the list in view's tray folds away, it isn't in view.
    const shown = listInView();
    if (value && shown && trayByList[shown] === trayId) writeStored("session", LIST_IN_VIEW, null);
  }
  // The lists whose items render as the board comes up (Deferred), on the
  // page's first load or back from another view: the first few on screen,
  // tray by tray past folded ones, and a link's list (a push's), which the
  // board opens on. Each column also renders if it's by the list in view.
  const onScreen =
    spaces.length === 0
      ? active
      : trays.filter((t) => !collapsedTrays.has(t.id)).flatMap((t) => active.filter((p) => trayOf(p) === t.id));
  const eagerLists = new Set([...onScreen.slice(0, EAGER_LISTS).map((p) => p.id), ...(initialListId ? [initialListId] : [])]);
  // The board's lists as a list drag shows them: the one in hand where it
  // would drop, on the tray it would go to.
  const railLists = listDrag ? moveInLists(active, listDrag) : active;
  const spaceName = (id: string | null) => spaces.find((s) => s.id === id)?.name ?? null;
  // A list goes anywhere along its own tray. Onto another, only as its menu's
  // Move to Space allows (core enforces the same): its owner moves it into a
  // Space they can add lists to, and its owner or an admin of its Space takes
  // it out.
  const canDropList = (listId: string, trayId: string) => {
    const list = active.find((p) => p.id === listId);
    if (!list) return false;
    if (spaces.length === 0 || trayOf(list) === trayId) return true;
    if (trayId === "personal") {
      return list.isOwner || spaces.some((s) => s.id === list.spaceId && s.role === "admin");
    }
    return list.isOwner && spaces.some((s) => s.id === trayId && (s.role === "admin" || s.role === "member"));
  };
  // Held: the column stays dimmed in its new place until it's saved.
  function saveListMove(move: ListMove) {
    const list = projects.find((p) => p.id === move.id);
    if (!list) return Promise.resolve();
    setListDrag(null);
    return moveList(move, () =>
      runAction(
        (async () => {
          if (move.spaceId !== undefined) await setProjectSpaceAction(move.id, move.spaceId);
          if (move.ref) await reorderProjectAction(move.id, move.ref);
        })(),
        move.spaceId === undefined
          ? `move “${list.name}”`
          : move.spaceId
            ? `move “${list.name}” into ${spaceName(move.spaceId)}`
            : `remove “${list.name}” from its Space`,
      ),
    );
  }
  // Dropped on another tray, it waits there until the move is confirmed.
  function dropList(move: ListMove | null) {
    if (!move) setListDrag(null);
    else if (move.spaceId !== undefined) setConfirmingList(move);
    else saveListMove(move);
  }
  const trayView = (spaceId: string | null): TrayView => {
    const s = spaces.find((x) => x.id === spaceId);
    return s
      ? { spaceId: s.id, name: s.name, icon: s.icon, color: s.color }
      : { spaceId: null, name: "Personal", icon: null, color: null };
  };
  const confirmingFrom = projects.find((p) => p.id === confirmingList?.id);
  const confirmingMove =
    confirmingList && confirmingFrom
      ? {
          list: confirmingFrom,
          from: trayView(confirmingFrom.spaceId),
          to: trayView(confirmingList.spaceId ?? null),
        }
      : null;
  // Where an item can move: the board's lists, on their trays (one group
  // without Spaces), in the viewer's order, leaving out lists they can only
  // view or comment on. Nowhere with a single list. Only what the picker
  // shows, so an item added (a list's item count) doesn't change it.
  const movable = active
    .filter((p) => p.access === "edit")
    .map(({ id, name, icon, homepageUrl }) => ({ id, name, icon, homepageUrl }));
  const moveGroups =
    spaces.length === 0
      ? [{ id: "personal", name: "Lists", lists: movable }]
      : trays
          .map((t) => ({ ...t, lists: movable.filter((p) => trayByList[p.id] === t.id) }))
          .filter((t) => t.lists.length > 0);
  // The same object while the lists are, as every list reads it (BoardDrag).
  const moveTargets = useSameContent(movable.length > 1 ? moveGroups : null);
  // Where the viewer can invite people: the lists they own, on their trays
  // (one group without Spaces), and the Spaces they're an admin of.
  const owned = active.filter((p) => p.isOwner);
  const inviteGroups =
    spaces.length === 0
      ? [{ id: "personal", name: "Lists", icon: null, admin: false, lists: owned }]
      : trays
          .map((t) => ({ ...t, lists: owned.filter((p) => trayByList[p.id] === t.id) }))
          .filter((t) => t.admin || t.lists.length > 0);
  // Share my day offers every list on the board, grouped the same way:
  // anyone who can edit a list can share their own items on it; the rest
  // show, dimmed, with why not.
  const dayLists = active.map((p) => (p.access === "edit" ? p : { ...p, unavailable: "You can't edit this list" }));
  const shareDayGroups =
    spaces.length === 0
      ? [{ id: "personal", name: "Lists", icon: null, admin: false, lists: dayLists }]
      : trays
          .map((t) => ({ ...t, lists: dayLists.filter((p) => trayByList[p.id] === t.id) }))
          .filter((t) => t.admin || t.lists.length > 0);
  // Everyone who can hold work on the board's lists, to filter by: viewers
  // and commenters are never assigned. Someone filtered by who has since
  // left every list no longer narrows anything.
  const people = [
    ...new Map(
      active
        .flatMap((p) => (assigneesByProject[p.id] ?? []).filter((a) => a.canEdit))
        .map((a) => [a.userId, a]),
    ).values(),
  ].sort((a, b) => assigneeName(a).localeCompare(assigneeName(b)));
  // Every label on the board's lists; the same name in two lists is one
  // choice. A label since removed everywhere no longer narrows either.
  const labelChoices = [
    ...new Map(
      active
        .flatMap((p) => labelsByProject[p.id] ?? [])
        .reverse()
        .map((l) => [l.name, { name: l.name, emoji: l.emoji }]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  // The same object until the filters change, so the memoized columns skip.
  const shownFilters = useSameContent({
    ...filters,
    assignees: filters.assignees.filter((id) => people.some((p) => p.userId === id)),
    labels: filters.labels.filter((name) => labelChoices.some((l) => l.name === name)),
  });

  // Moving a tray holds it, dimmed, until the board comes back in the new
  // order, as moving a list holds its column.
  const [movingTrays, markTrayMoving] = useOptimistic(
    [] as string[],
    (cur, trayId: string) => [...cur, trayId],
  );
  const [, startTrayMove] = useTransition();
  function moveTray(tray: { id: string; name: string }, ref: string) {
    startTrayMove(async () => {
      markTrayMoving(tray.id);
      await runAction(reorderSpaceAction(tray.id, ref), `move “${tray.name}”`);
    });
  }
  // Setting a Space's notifications holds its tray the same way.
  function setTrayNotifications(tray: { id: string; name: string }, level: NotificationLevel | null) {
    startTrayMove(async () => {
      markTrayMoving(tray.id);
      await saveLevel(`space:${tray.id}`, level, tray.name);
    });
  }

  // Kept out of Kanban's state, so opening and closing the palette re-renders
  // only it (PaletteHost), not the board or Brief under it.
  const [palette] = useState(() => valueStore(false));
  const [filterOpen, setFilterOpen] = useState(false);
  // On phones Filter is in the account menu, and its menu opens from there.
  const accountButton = useRef<HTMLButtonElement>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // What the open form is a thumbs up or down on, or null for the header's.
  const [feedbackAbout, setFeedbackAbout] = useState<FeedbackAbout | null>(null);
  // The item the movement keys selected (stepItemRow), which owns the item
  // shortcuts until the pointer moves.
  // The rows read these, so a refresh that sends the same ones keeps them.
  const sameLabels = useSameContent(labelsByProject);
  // Kept out of state, so moving it doesn't re-render the board.
  const [selection] = useState(createSelection);
  // The items the viewer is busy with, which stay in a view they've left
  // until the viewer moves on (useLingering).
  const [holds] = useState(createHolds);
  // Items opened from the palette get their own dialog here, since the item
  // may sit in a list the current view doesn't show.
  const boardItems = shown.flatMap((p) => itemsByProject[p.id] ?? []);

  // Whether an item just added shows under the viewer's filters, as its list
  // decides (shownInGroups): it matches, taking the date and labels it lacks
  // from its parent, or one of its new sub-items does. Those are bare titles,
  // so they go by their parent's date and labels and have nobody on them.
  const today = useToday();
  const shownOnBoard = (item: BoardItem, subItems: number) => {
    const parent = boardItems.find((i) => i.id === item.parentId);
    const bare = { assigneeIds: [], labels: [], dueDate: null, dueFrom: null };
    return (
      matchesFilters(item, parent, shownFilters, today) ||
      (subItems > 0 && matchesFilters(bare, item, shownFilters, today))
    );
  };
  const loadedItems = projects.flatMap((p) => itemsByProject[p.id] ?? []);
  const detailItems = [
    ...loadedItems,
    ...fetchedItems.filter((f) => !loadedItems.some((i) => i.id === f.id)),
  ];
  // The board's dialog also reopens the item that was open before a reload.
  const paletteDetail = useItemDetailDialog(detailItems, initialItemId, true);
  // Kept from the first render: the URL loses ?item= and ?activity= at once
  // (below), so the next refresh passes null.
  const [opened] = useState({ itemId: initialItemId, activityId: initialActivityId });
  // ?open= opens its dialog once, from a link such as Profile's Invites.
  useEffect(() => {
    if (initialOpen === "invite") setInviting(true);
    else if (initialOpen === "share-day") setSharingDay("");
    else return;
    const url = new URL(window.location.href);
    url.searchParams.delete("open");
    window.history.replaceState(null, "", url.toString());
    // Once, on load, like ?item= below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A link's ?p= becomes the list in view, and its tray stays open from
  // then on, as openList's does. ?item= opens the item once; a reload
  // shouldn't open it again. ?p= goes with it, but stays on its own: every
  // replaceState that changes the search can cost a full reload.
  useEffect(() => {
    if (initialListId) {
      writeStored("session", LIST_IN_VIEW, initialListId);
      if (initialCollapsedTrays.includes(trayByList[initialListId])) saveCollapsedTrays([...collapsedTrays]);
    }
    const url = new URL(window.location.href);
    if (!url.searchParams.has("item")) return;
    for (const key of ["item", "activity", "p"]) url.searchParams.delete(key);
    window.history.replaceState(null, "", url.toString());
    // Once, on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // An item named by its ref as the board shows it (a link in a comment or
  // description), opened over whatever's showing. Not one the board hasn't
  // loaded, nor an old ref from before a move: those load the page.
  const openItemRef: OpenItemRef = (ref, beforeOpen) => {
    const item = detailItems.find((i) => {
      const prefix = projects.find((p) => p.id === i.projectId)?.refPrefix;
      return prefix !== undefined && formatItemRef(prefix, i.number) === ref;
    });
    if (!item) return false;
    beforeOpen?.();
    paletteDetail.openDetail(item);
    return true;
  };
  const paletteProject = projects.find(
    (p) => p.id === paletteDetail.item?.projectId,
  );
  // What an item's details show, wherever they open over the board.
  const detailProps = (item: BoardItem) => ({
    item,
    parent: detailItems.find((i) => i.id === item.parentId) ?? null,
    checklist: detailItems.filter((i) => i.parentId === item.id),
    // The same rule as the board's dialog (ProjectColumn), within the
    // item's own list.
    nestTargets: boardItems.filter(
      (i) =>
        i.projectId === item.projectId &&
        i.parentId === null &&
        i.completedAt === null &&
        i.id !== item.id,
    ),
    prefix: projects.find((p) => p.id === item.projectId)?.refPrefix ?? "",
    assignees: assigneesByProject[item.projectId] ?? [],
    viewerId,
    focusActivity: item.id === opened.itemId ? opened.activityId : null,
  });

  // Centre a list in the rail, switching to the board first when needed; the
  // effect below scrolls to the list in view once the rail mounts. A
  // collapsed tray opens first, and the scroll waits for it to finish widening.
  function openList(projectId: string) {
    writeStored("session", LIST_IN_VIEW, projectId);
    // Without Spaces there are no trays, whatever the cookie says.
    const trayId = spaces.length > 0 ? (trayByList[projectId] ?? "") : "";
    const opening = collapsedTrays.has(trayId);
    if (opening) setTrayCollapsed(trayId, false);
    if (view !== "board") {
      switchView("board");
      return;
    }
    setTimeout(
      () =>
        railRef.current
          ?.querySelector(`[data-project-id="${CSS.escape(projectId)}"]`)
          ?.scrollIntoView({ behavior: "smooth", inline: "center" }),
      opening ? 300 : 0,
    );
  }
  // For a toast's Open, clicked after the board has refreshed: this render's
  // openList knows nothing of a list made since, such as which tray it's in.
  const latestOpenList = useRef(openList);
  useEffect(() => {
    latestOpenList.current = openList;
  });

  const showListActivity = useCallback(
    (projectId: string) => setAudit({ open: true, projectId }),
    [],
  );

  const openShare = useCallback(
    (projectId: string, projectName: string) =>
      setShare({ open: true, projectId, projectName }),
    [setShare],
  );

  // Whether there's a list the viewer can add an item to. Without one, the
  // buttons that add an item are hidden; only C, a shortcut that can't be
  // hidden, still answers, by making a list first.
  const canAddItem = projects.some(
    (p) => p.access === "edit" && (view === "archived" || p.status === "active"),
  );
  // Open the new-item dialog with the caller's list (a list's ⋯ menu), or
  // none (the C shortcut, the palette), which the dialog suggests from the
  // title. With no list to add to, start a list, then go on to the item.
  const openNewItem = useCallback(
    (projectId?: string, dueToday?: boolean) => {
      if (!canAddItem) {
        setNewList({ open: true, spaceId: "", thenItem: { dueToday } });
        return;
      }
      setNewItem({ open: true, projectId: projectId ?? null, dueToday });
    },
    [canAddItem, setNewItem],
  );



  // The columns of a tray, the whole board without Spaces, or the Archived
  // view; the ⋯ menu's moves stay within the group.
  const columns = (group: ProjectView[], draggable = false) =>
    group.map((p, idx) => (
      <ProjectColumn
        key={p.id}
        project={p}
        viewerId={viewerId}
        items={itemsByProject[p.id] ?? NO_ITEMS}
        parentTitles={parentTitles}
        assignees={assigneesByProject[p.id] ?? NO_ASSIGNEES}
        prevId={group[idx - 1]?.id ?? null}
        nextId={group[idx + 1]?.id ?? null}
        firstId={group[0].id}
        lastId={group[group.length - 1].id}
        onShowActivity={showListActivity}
        onAddItem={openNewItem}
        onShare={openShare}
        spaces={spaces}
        filters={shownFilters}
        aiEnabled={aiEnabled}
        draggable={draggable}
        held={movingLists.includes(p.id) || confirmingList?.id === p.id}
        eager={eagerLists.has(p.id)}
      />
    ));

  // Global shortcuts: ⌘K / Ctrl+K toggles the command palette, even from a
  // field. Then Linear-style bare keys: / → palette, C → new item, ⇧C → new
  // list, F → Filter (where the filters apply: the board's columns), N →
  // notifications, 1–2 → the header's views, ! → Send
  // feedback (where it's on), ? → the list of shortcuts (ShortcutsDialog,
  // which lists any new one too). Those are skipped while typing in a field,
  // and when a command modifier is held so we don't shadow ⌘C / Ctrl+C copy.
  // F, N, the views, ! and ? also wait
  // while a dialog is open (an item's, the palette), which they'd act behind,
  // as do the arrows and HJKL, which select an item (Esc lets go).
  // A, I, D, X, ⌫ and ↵ are taken: they act on the hovered or selected item
  // (useItemShortcuts).
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (matchesShortcut(e, { key: "k", mod: true, shift: false, alt: false })) {
        e.preventDefault();
        // Holding the keys repeats keydown; toggle once per press.
        if (!e.repeat) palette.set(!palette.get());
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (matchesShortcut(e, { key: "/" })) {
        e.preventDefault();
        palette.set(true);
      } else if (matchesShortcut(e, { key: "c", shift: true })) {
        e.preventDefault();
        setNewList({ open: true, spaceId: "" });
      } else if (matchesShortcut(e, { key: "c", shift: false })) {
        e.preventDefault();
        openNewItem();
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;
      // An open menu or other widget keeps its own arrows and Esc.
      if (
        (e.target as Element | null)?.closest?.(
          '[role="menu"], [role="listbox"], [role="radiogroup"], [role="tablist"], [role="slider"]',
        )
      ) {
        return;
      }
      if (e.key === "Escape" && selection.get()) {
        selection.select(null);
        return;
      }
      // ? is Shift+/ on most layouts, so it comes before the Shift check.
      if (matchesShortcut(e, { key: "?" })) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      // ! is Shift+1 on most layouts, so it comes before the Shift check too.
      if (feedbackEnabled && matchesShortcut(e, { key: "!" })) {
        e.preventDefault();
        setFeedbackAbout(null);
        setFeedbackOpen(true);
        return;
      }
      if (e.shiftKey) return;
      const dir = NAV_KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      // Not while a row is picked up: dnd-kit moves it with the arrows.
      if (dir && !document.querySelector('[aria-pressed="true"][aria-roledescription]')) {
        const row = stepItemRow(selection.get(), dir);
        if (!row) return;
        e.preventDefault();
        selection.select(row.dataset.itemRow ?? null);
        row.scrollIntoView({ block: "nearest", inline: "nearest" });
        return;
      }
      const nextView = BOARD_VIEWS[Number(e.key) - 1]?.[0];
      if (matchesShortcut(e, { key: "f" }) && filtersApply(chosenView.get())) {
        e.preventDefault();
        setFilterOpen((o) => !o);
      } else if (matchesShortcut(e, { key: "n" })) {
        e.preventDefault();
        setInboxOpen((o) => !o);
      } else if (nextView) {
        e.preventDefault();
        selection.select(null);
        switchView(nextView);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openNewItem, switchView, feedbackEnabled, selection, chosenView, palette]);

  // Moving the pointer hands the shortcuts back to the hovered item. Scrolling
  // to the selection moves rows under a still pointer without moving it.
  useEffect(() => {
    function onMove(e: PointerEvent) {
      if (e.movementX || e.movementY) selection.select(null);
    }
    document.addEventListener("pointermove", onMove);
    return () => document.removeEventListener("pointermove", onMove);
  }, [selection]);

  // On first paint, and on coming back from Agenda or Done (which unmount
  // the rail): scroll to the list in view, if there is one.
  useEffect(() => {
    if (view !== "board") return;
    const targetId = listInView();
    if (!targetId) return;
    const el = railRef.current?.querySelector(
      `[data-project-id="${CSS.escape(targetId)}"]`,
    );
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: "instant", inline: "center" });
    }
  }, [view]);

  // Observe which column is most centred: it's the list in view.
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const id = (visible.target as HTMLElement).dataset.projectId;
        if (!id) return;
        if (listInView() !== id) writeStored("session", LIST_IN_VIEW, id);
      },
      {
        root: rail,
        threshold: [0.55, 0.75, 0.95],
      },
    );

    rail.querySelectorAll("[data-project-id]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [projects, view]);

  // Kept the same across refreshes that don't change it, like the labels.
  const accessByProject = useSameContent(
    Object.fromEntries(
      [...projects, ...checkIns.flatMap((c) => c.lists)].map((p) => [p.id, p.access]),
    ),
  );

  return (
    <ItemRefsProvider prefixes={projects.map((p) => p.refPrefix)}>
    <OpenItemRefProvider open={openItemRef}>
    <FollowsProvider>
    <SelectedItemContext value={selection}>
    <HoldsContext value={holds}>
    <NotificationLevelsProvider levels={notificationLevels}>
    <PostsProvider posts={posts}>
    <ItemChangesContext value={itemChanges}>
    <ItemSavesContext value={itemSaves}>
    <LabelsContext value={sameLabels}>
    <ListAccessContext value={accessByProject}>
    <RemoveListContext value={removeList}>
    <BoardDrag groups={moveTargets}>
      <LiveUpdates seq={seq} rows={liveRows} refreshAt={refreshAt} />
      {admin && <ReactScan />}
      <ListDragging
        nameOf={(id) => projects.find((p) => p.id === id)?.name ?? "list"}
        canDrop={canDropList}
        onPreview={setListDrag}
        onDrop={dropList}
      />
      <MoveListDialog
        request={confirmingMove}
        viewerId={viewerId}
        onConfirm={async () => {
          if (!confirmingList) return;
          // The sheet holds until the move lands; on failure the list goes
          // back and a toast says so.
          await saveListMove(confirmingList);
          setConfirmingList(null);
        }}
        onCancel={() =>
          flipColumns(() => {
            setConfirmingList(null);
            setListDrag(null);
          })
        }
      />
      <BoardMain>
        <BoardHeader
          nav={<ViewTabs view={view} chosen={chosenView} onSwitch={switchView} />}
        >
          {filtersApply(view) && (
            <FilterMenu
              open={filterOpen}
              onOpenChange={setFilterOpen}
              filters={shownFilters}
              onChange={changeFilters}
              people={people}
              labels={labelChoices}
              viewerId={viewerId}
              phoneAnchor={accountButton}
            />
          )}
          {feedbackEnabled && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    aria-label="Send feedback"
                    aria-keyshortcuts="!"
                    onClick={() => {
                      setFeedbackAbout(null);
                      setFeedbackOpen(true);
                    }}
                  >
                    <MessageSquarePlus />
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                Send feedback <Kbd>!</Kbd>
              </TooltipContent>
            </Tooltip>
          )}
          {/* On phones they're in the account menu: the header has no room. */}
          <PostsMenu className="max-sm:hidden min-[900px]:hidden" />
          <NotificationsInbox
            open={inboxOpen}
            onOpenChange={setInboxOpen}
            notifications={notifications}
            viewerId={viewerId}
            // An archived list isn't on the board: it's in Archived.
            onOpenList={(id) => (id in trayByList ? openList(id) : switchView("archived"))}
            onOpenNotification={(n) => {
              const target = new URL(n.url, window.location.href);
              const itemId = target.searchParams.get("item");
              if (!itemId) return;
              // It can be anywhere the viewer can open: an archived list, or
              // Done from before this week, which is fetched.
              const item = detailItems.find((i) => i.id === itemId);
              if (item) {
                // Its list on the board (trayByList has the active ones); an
                // archived list's item opens over the view.
                if (item.projectId in trayByList) openList(item.projectId);
                paletteDetail.openDetail(item);
                return;
              }
              void runAction(
                getItemWithSubItemsAction(itemId).then((found) => {
                  if (found.length === 0) {
                    toast("That item isn't there any more");
                    return;
                  }
                  setFetchedItems((had) => [...had, ...found]);
                  paletteDetail.openDetail(found[0]);
                }),
                "open that item",
              );
            }}
          />
          <UserMenu
            ref={accountButton}
            user={viewer}
            filter={
              filtersApply(view)
                ? { count: activeFilterCount(shownFilters), onOpen: () => setFilterOpen(true) }
                : undefined
            }
            archivedCount={archived.length}
            onShowArchived={() => switchView("archived")}
            onShowActivity={() => setAudit({ open: true })}
            onInvite={() => setInviting(true)}
            admin={admin}
            feedbackEnabled={feedbackEnabled}
          />
        </BoardHeader>
        <InvitesBanner
          invites={pendingInvites}
          spaceInvites={pendingSpaceInvites}
          photos={pendingPhotos}
          joinRequests={joinRequests}
        />
        <InstallReporter done={getStarted.done} />
        {view === "brief" ? (
          <AgendaView
            projects={active}
            overdueCollapsed={overdueCollapsed}
            noDateCollapsed={noDateCollapsed}
            noDateFoldedLists={noDateFoldedLists}
            getStarted={{
              state: getStarted,
              shareable: active.filter((p) => p.isOwner).map(({ id, name }) => ({ id, name })),
              onShare: openShare,
              onAddList: () => setNewList({ open: true, spaceId: "" }),
              onAddItem: (dueToday) => openNewItem(undefined, dueToday),
            }}
            // Greets in the viewer's day, so waits for their browser's timezone.
            greet={timeZone !== null}
            onFeedback={
              feedbackEnabled
                ? (about) => {
                    setFeedbackAbout(about);
                    setFeedbackOpen(true);
                  }
                : undefined
            }
            firstName={viewer?.name?.trim().split(/\s+/)[0] || null}
            onAddForToday={canAddItem ? () => openNewItem(undefined, true) : undefined}
            itemsByProject={itemsByProject}
            assigneesByProject={assigneesByProject}
            viewerId={viewerId}
          />
        ) : view === "check-ins" ? (
          <CheckInsView
            checkIns={checkIns}
            myDay={myDay}
            dayShareInvites={dayShareInvites}
            viewer={{ name: viewer?.name || (viewer?.displayUsername ? `@${viewer.displayUsername}` : "You"), username: viewer?.displayUsername ?? null, image: viewer?.image ?? null }}
            projectsById={new Map(projects.map((p) => [p.id, p]))}
            itemsByProject={itemsByProject}
            assigneesByProject={assigneesByProject}
            parentTitles={parentTitles}
            viewerId={viewerId}
            onShareDay={(person) => setSharingDay(person ?? "")}
          />
        ) : view === "rewind" ? (
          <>
            <RewindView
              projects={active}
              spaces={spaces}
              scope={historyScope}
              onScope={setHistoryScope}
              itemsByProject={itemsByProject}
              assigneesByProject={assigneesByProject}
              viewerId={viewerId}
              weeks={rewindWeeks}
              onWeeks={setHistoryWeeks}
              history={history}
              failed={historyFailed}
              onRetry={retryHistory}
              day={historyShown}
              onDay={setHistoryPicked}
              detail={historyDay}
            />
          </>
        ) : view === "archived" ? (
          // The one place archived lists and their items show. No rail ref:
          // the list in view is one of the board's lists only.
          <>
            <MenuViewTitle title="Archived lists" onBack={() => switchView("board")} />
            <BoardRail>
              {archived.length === 0 ? (
                <div className="m-auto text-sm text-neutral-500">
                  No archived lists — archive one from its ⋯ menu.
                </div>
              ) : (
                columns(archived)
              )}
            </BoardRail>
          </>
        ) : (
          <DeferringView>
            <BoardRail ref={railRef}>
              {spaces.length === 0 ? (
                <>
                  {active.length === 0 && (
                    <div className="m-auto text-sm text-neutral-500">
                      {archived.length > 0
                        ? "Every list is archived — restore one from Archived lists in the account menu, or tap + Add list."
                        : "No lists yet — tap + Add list to start."}
                    </div>
                  )}
                  {columns(railLists, true)}
                  <AddProjectButton onClick={() => setNewList({ open: true, spaceId: "" })} />
                </>
              ) : (
                trays.map((tray, at) => {
                  const inTray = (p: ProjectView) => trayOf(p) === tray.id;
                  const lists = railLists.filter(inTray);
                  const spaceId = tray.id === "personal" ? "" : tray.id;
                  const saving = movingTrays.includes(tray.id);
                  // The tray's menu, from its ⋯ and from right-click on it.
                  const menu = {
                    editId: tray.admin ? tray.id : null,
                    name: tray.name,
                    prevId: trays[at - 1]?.id ?? null,
                    nextId: trays[at + 1]?.id ?? null,
                    firstId: trays[0].id,
                    lastId: trays[trays.length - 1].id,
                    saving,
                    onMove: (ref: string) => moveTray(tray, ref),
                    onSetNotifications:
                      tray.id === "personal"
                        ? undefined
                        : { spaceId: tray.id, set: (level: NotificationLevel | null) => setTrayNotifications(tray, level) },
                  };
                  return (
                    <SpaceTray
                      key={tray.id}
                      trayId={tray.id}
                      name={tray.name}
                      icon={tray.icon}
                      color={tray.color}
                      lists={lists}
                      collapsed={collapsedTrays.has(tray.id)}
                      saving={saving}
                      menu={<SpaceMenu {...menu} />}
                      contextMenu={<SpaceContextMenu trayId={tray.id} {...menu} />}
                      onToggle={() => setTrayCollapsed(tray.id, !collapsedTrays.has(tray.id))}
                      onAddList={tray.canAdd ? () => setNewList({ open: true, spaceId }) : undefined}
                      onOpenList={openList}
                    >
                      {lists.length === 0 && !tray.canAdd ? (
                        <p className="m-auto text-sm text-neutral-500">No lists in {tray.name} yet.</p>
                      ) : lists.length === 0 ? (
                        <AddProjectButton
                          shortcut={tray.id === "personal"}
                          onClick={() => setNewList({ open: true, spaceId })}
                        />
                      ) : (
                        // Moves stay within the tray, where the new order shows.
                        columns(lists, true)
                      )}
                    </SpaceTray>
                  );
                })
              )}
            </BoardRail>
          </DeferringView>
        )}

        <AuditDialog
          open={audit.open}
          projectId={audit.projectId}
          projects={projects}
          assigneesByProject={assigneesByProject}
          items={boardItems}
          // Opening a comment's item swaps Activity for the item's dialog.
          onOpenItem={(item) => {
            setAudit({ open: false });
            paletteDetail.openDetail(item);
          }}
          onClose={() => setAudit({ open: false })}
        />

        <NewItemDialog
          open={newItem.open}
          onOpenChange={(open) => setNewItem((s) => ({ ...s, open }))}
          // From the toast: the item opens in place of New item, not over it.
          onOpenItem={(item) => {
            setNewItem((s) => ({ ...s, open: false }));
            paletteDetail.openDetail(item);
          }}
          findItem={(id) => detailItems.find((i) => i.id === id)}
          renderItem={(item, view) => <ItemDetailView {...detailProps(item)} {...view} />}
          projects={shown.filter((p) => p.access === "edit")}
          assigneesByProject={assigneesByProject}
          viewerId={viewerId}
          initialProjectId={newItem.projectId}
          dueToday={newItem.dueToday}
          shownOnBoard={shownOnBoard}
        />

        <NewProjectDialog
          open={newList.open}
          onOpenChange={(open) => setNewList((s) => ({ ...s, open }))}
          takenPrefixes={projects.filter((p) => p.isOwner).map((p) => p.prefix)}
          spaces={spaces.filter((s) => s.role === "admin" || s.role === "member")}
          defaultSpaceId={newList.spaceId}
          onCreated={(list) => {
            // Says where it went, as adding an item does: from the Brief a
            // new list is nowhere in sight.
            toast.success(`Created “${list.name}”`, {
              id: `list:${list.id}`,
              action: { label: "Open", onClick: () => latestOpenList.current(list.id) },
            });
            if (newList.thenItem) setNewItem({ open: true, projectId: list.id, dueToday: newList.thenItem.dueToday });
          }}
        />

        <PullToSearch onOpen={() => palette.set(true)} />

        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} feedbackEnabled={feedbackEnabled} />
        {feedbackEnabled && (
          <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} about={feedbackAbout} />
        )}
        <PaletteHost
          store={palette}
          lists={active}
          itemsByProject={itemsByProject}
          onNewItem={canAddItem ? () => openNewItem() : undefined}
          onNewList={() => setNewList({ open: true, spaceId: "" })}
          onSwitchView={switchView}
          onShowActivity={() => setAudit({ open: true })}
          onShowShortcuts={() => setShortcutsOpen(true)}
          onOpenList={openList}
          onOpenItem={paletteDetail.openDetail}
          onSearch={readFound}
          admin={admin}
          feedbackEnabled={feedbackEnabled}
        />

        {paletteDetail.item && paletteProject && (
          <ItemDetailDialog
            {...detailProps(paletteDetail.item)}
            onOpenItem={paletteDetail.goTo}
            history={paletteDetail.history}
            open={paletteDetail.open}
            onOpenChange={paletteDetail.onOpenChange}
          />
        )}

        <ShareDialog
          open={share.open}
          onOpenChange={(open) => setShare((s) => ({ ...s, open }))}
          projectId={share.projectId}
          projectName={share.projectName}
          invited={joinInvites}
        />
        <InviteDialog
          open={inviting}
          onOpenChange={setInviting}
          groups={inviteGroups}
          invited={joinInvites}
        />
        <ShareDayDialog
          open={sharingDay !== null}
          person={sharingDay || null}
          onOpenChange={(open) => !open && setSharingDay(null)}
          groups={shareDayGroups}
        />
        {/* New item, floating over every view at every width. z-40 keeps it
            under dialogs, sheets, menus and drag ghosts (z-50), so whatever
            opens over the board covers it. With a mouse, hovering spells it
            out (hover: is mouse-only); keyboard focus does too. Hidden,
            like the other add-item buttons, without a list to add to. Views
            leave 5rem under their content (4rem in a column) to scroll
            clear of it. */}
        {canAddItem && (
        <Button
          aria-label="Add new item"
          aria-keyshortcuts="C"
          onClick={() => openNewItem()}
          className="group/new fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 h-12 min-w-12 gap-0 rounded-full px-3.5 shadow-lg touch:h-14 touch:min-w-14 touch:px-4"
        >
          {/* A 0fr to 1fr column grows to the label's own width, so the
              easing runs its whole length both ways. The label fades in once
              there's room for it, and out before the room starts to go, so it's
              never seen cut off. */}
          <span className="grid grid-cols-[0fr] transition-[grid-template-columns] delay-60 duration-250 ease-[cubic-bezier(0.2,0,0,1)] group-hover/new:grid-cols-[1fr] group-hover/new:delay-0 group-focus-visible/new:grid-cols-[1fr] group-focus-visible/new:delay-0 motion-reduce:transition-none">
            <span className="overflow-hidden">
              <span className="block pr-1.5 opacity-0 transition-opacity duration-60 group-hover/new:opacity-100 group-hover/new:delay-100 group-hover/new:duration-150 group-focus-visible/new:opacity-100 group-focus-visible/new:delay-100 group-focus-visible/new:duration-150 motion-reduce:transition-none">
                Add new
              </span>
            </span>
          </span>
          <Plus className="size-5 touch:size-6" />
        </Button>
        )}
      </BoardMain>
    </BoardDrag>
    </RemoveListContext>
    </ListAccessContext>
    </LabelsContext>
    </ItemSavesContext>
    </ItemChangesContext>
    </PostsProvider>
    </NotificationLevelsProvider>
    </HoldsContext>
    </SelectedItemContext>
    </FollowsProvider>
    </OpenItemRefProvider>
    </ItemRefsProvider>
  );
}

/**
 * Whether the header's filters apply to a view: the board's columns, and
 * Archived's, which are the same. The Brief already shows only the viewer's
 * own, grouped by when it's due, and Done is a record of everything finished.
 */
function filtersApply(view: BoardView) {
  return view === "board" || view === "archived";
}

/** A value kept outside React state, for useSyncExternalStore: the view the
 * tabs show, whether the palette is open. */
function valueStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The command palette, open while its store says so. */
function PaletteHost({
  store,
  ...props
}: Omit<ComponentProps<typeof CommandPalette>, "open" | "onOpenChange"> & {
  /** Whether it's open. */
  store: ReturnType<typeof valueStore<boolean>>;
}) {
  const open = useSyncExternalStore(store.subscribe, store.get, store.get);
  return <CommandPalette {...props} open={open} onOpenChange={store.set} />;
}

/**
 * The Brief and Board switch, with an underline under the current view
 * that slides to the next. Its own component so measuring the underline
 * re-renders only the tabs, not the board under them.
 */
function ViewTabs({
  view: shownView,
  chosen,
  onSwitch,
}: {
  /** The view on screen. */
  view: BoardView;
  chosen: ReturnType<typeof valueStore<BoardView>>;
  onSwitch: (next: BoardView) => void;
}) {
  // The tabs, and their underline, go to the view asked for at once, busy
  // while the view itself catches up. Dimming the view instead cost more
  // than the switch: restyling all of it, then a frame per step of the fade.
  const view = useSyncExternalStore(chosen.subscribe, chosen.get, chosen.get);
  // The view switch's underline sits on the header's bottom border under the
  // current view, and slides to the next one. Measured, since the tabs differ
  // in width and the header's height depends on what's beside them.
  const viewTabs = useRef<HTMLDivElement>(null);
  const [underline, setUnderline] = useState<{ left: number; width: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const group = viewTabs.current;
    const header = group?.closest("[data-board-header]");
    if (!group || !header) return;
    const place = () => {
      const tab = group.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!tab) return setUnderline(null);
      const g = group.getBoundingClientRect();
      const t = tab.getBoundingClientRect();
      const h = header.getBoundingClientRect();
      setUnderline({ left: t.left - g.left, width: t.width, top: h.bottom - g.top - 2 });
    };
    place();
    // Again once the fonts are in (the Brief's serif changes its width), and
    // whenever the header or the tabs change size: the header wrapping or the
    // window resizing. (No ResizeObserver in jsdom.)
    void document.fonts?.ready.then(place);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(header);
    ro?.observe(group);
    window.addEventListener("resize", place);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [view]);

  return (
    <div
      ref={viewTabs}
      role="group"
      aria-label="View"
      aria-busy={view !== shownView || undefined}
      // Tabs that fill the header top to bottom, through its padding
      // (-my-2 against its py-2), so they click anywhere above the
      // underline: at least the header's buttons beside them (28px, 36px
      // on touch) plus that padding, taller when the header wraps. As the
      // installed app's title bar, no taller than it (globals.css).
      className="relative -my-2 flex min-h-11 self-stretch titlebar:my-0 titlebar:min-h-0 text-[13px] font-medium max-[360px]:text-xs touch:min-h-13 touch:text-sm touch:max-[360px]:text-xs"
    >
      {BOARD_VIEWS.map(([v, label, Icon], i) => (
        <Tooltip key={v}>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-pressed={view === v}
                aria-keyshortcuts={String(i + 1)}
                onClick={() => onSwitch(v)}
                // Icon and name; just the icon on phones, where the
                // header is full.
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-neutral-300 sm:px-2.5 dark:focus-visible:ring-neutral-600 [&_svg]:size-3.5 touch:[&_svg]:size-4 touch:max-sm:[&_svg]:size-5 ${
                  view === v
                    ? "text-neutral-900 dark:text-neutral-100"
                    : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                <Icon aria-hidden />
                {/* The Brief's name in the greeting's italic serif. */}
                <span
                  className={`max-sm:sr-only ${
                    v === "brief" ? "font-display text-[18px] leading-none font-normal tracking-[-0.01em] italic" : ""
                  }`}
                >
                  {label}
                </span>
              </button>
            }
          />
          <TooltipContent side="bottom">
            Go to {label} <Kbd>{i + 1}</Kbd>
          </TooltipContent>
        </Tooltip>
      ))}
      {underline && (
        <span
          aria-hidden
          className="pointer-events-none absolute h-0.5 rounded-full bg-neutral-900 transition-[left,width] duration-300 ease-out motion-reduce:transition-none dark:bg-neutral-100"
          style={underline}
        />
      )}
    </div>
  );
}
