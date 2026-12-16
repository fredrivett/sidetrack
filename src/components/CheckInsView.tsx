"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { CircleCheck, Ellipsis, HeartHandshake, Mail, Plus, Quote } from "lucide-react";
import { toast } from "sonner";
import {
  acceptDayShareAction,
  cancelInvitationAction,
  declineDayShareAction,
  leaveDayShareAction,
  resendInvitationAction,
  stopDayShareAction,
  updateDayShareAction,
} from "@/app/actions";
import type { DayShare, DayShareInvite } from "@/core/dayShares";
import type { InvitationView } from "@/core/invitations";
import type { AssigneeView } from "@/core/members";
import type { OnlyWithin } from "@/core/schema";
import type { BoardItem } from "@/core/boardItems";
import type { SeenWrapUp } from "@/core/dayWrapUps";
import { nestItems } from "@/lib/itemTree";
import { inDayOf } from "@/lib/sharedDay";
import { addDays, agendaSection, agendaSections, type AgendaSection, weekday } from "@/lib/time";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { OverdueCard } from "./AgendaView";
import { ItemDetailDialog } from "./ItemDetailDialog";
import { asContextParent, isContextParent, isHiddenParent, ItemGroupView, withHiddenParents } from "./ItemList";
import { UserAvatar } from "./UserAvatar";
import type { ProjectView } from "./Kanban";
import { runAction } from "./run-action";
import { useCardMenu } from "./RowMenu";
import { useItemDetailDialog } from "./use-item-detail-dialog";
import { Reactions } from "./Reactions";
import type { ReactionView } from "@/core/reactions";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionLabel } from "@/components/ui/section-label";

/** Someone who shares their today or week with the viewer, and the lists it covers. */
export type CheckIn = {
  personId: string;
  username: string | null;
  name: string;
  image: string | null;
  within: OnlyWithin;
  /** Their day (YYYY-MM-DD) it counts from: today, or the week's Monday. */
  day: string;
  /** When `day` began, by their clock. */
  startsAt: number;
  /** Their today, by their clock: what its items' due dates read from. */
  today: string;
  /** What they wrote about today, and the mood they tapped, when they chose to share it. */
  note: string | null;
  mood: string[];
  /** How their today went, once they've closed it, as much as they share. */
  wrapUp: SeenWrapUp | null;
  /** The reactions on today's note and wrap-up. */
  reactions?: DayReactions;
  /** The lists shared just for their day: only their items in it show. */
  lists: ProjectView[];
  /** The lists the viewer sees whole that their day shows on too (dayOnWholeLists). */
  alsoListIds: string[];
};

/** The reactions on a day's note and on its wrap-up. */
export type DayReactions = { note: ReactionView[]; wrapUp: ReactionView[] };

/** The viewer's own day, as Check-ins shows it, and who they share it with. */
export type MyDay = {
  within: OnlyWithin;
  /** Their day (YYYY-MM-DD): today, or the week's Monday. */
  day: string;
  /** When `day` began, by their clock. */
  startsAt: number;
  today: string;
  note: string | null;
  mood: string[];
  wrapUp: SeenWrapUp | null;
  /** What people reacted to their note and wrap-up with. */
  reactions?: DayReactions;
  /** The lists their items in the day they share are on (mySharedDay). */
  listIds: string[];
  shares: DayShare[];
  /** Invited by email, not joined yet. */
  invited: InvitationView[];
};

const NO_REACTIONS: DayReactions = { note: [], wrapUp: [] };

const NO_ONE: MyDay = { within: "today", day: "", startsAt: 0, today: "", note: null, mood: [], wrapUp: null, listIds: [], shares: [], invited: [] };

const dayName = (day: string) =>
  day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "";

/**
 * What of a day's items is in it, by the sharer's clock: open and due by
 * its last day (overdue too; a span from its first day), or finished since
 * it began. An undated sub-item is due when its item is. On the sharer's
 * own lists an item's whole checklist comes once any of it is in the day
 * (inDayOf); a step due another day, or finished before it, stays off the card. Its item still
 * shows, as the heading of the steps that are in it, and counts only when
 * it's in the day itself.
 */
function dayItems(items: BoardItem[], d: { within: OnlyWithin; day: string; today: string; startsAt: number }) {
  const last = d.within === "week" ? addDays(d.day, 6) : d.today;
  const byId = new Map(items.map((i) => [i.id, i]));
  const inDay = items.filter((i) => {
    if (i.completedAt !== null) return i.completedAt >= d.startsAt;
    const parent = i.parentId ? byId.get(i.parentId) : undefined;
    const due = i.dueDate ? i : parent?.dueDate ? parent : null;
    return due !== null && (due.dueFrom ?? due.dueDate ?? "") <= last;
  });
  const shown = new Set(inDay.flatMap((i) => [i.id, ...(i.parentId ? [i.parentId] : [])]));
  return { all: items, inDay, shown };
}

/** "Today · mood and note", what someone sees of the viewer's day. */
function seesWords(s: DayShare): string {
  if (s.pending) return "Invite pending";
  const extra = [s.mood && "mood", s.note && "note"].filter(Boolean).join(" and ");
  return [s.within === "today" ? "Today" : "This week", extra].filter(Boolean).join(" · ");
}

/**
 * Check-ins, side by side: the viewer's own day and who sees it, then the
 * days people share with them, one card each. Those lists aren't on the
 * viewer's board: they follow someone's day rather than work on it, and can
 * open an item to comment; nothing on someone else's day edits.
 */
export function CheckInsView({
  checkIns,
  myDay = NO_ONE,
  dayShareInvites = [],
  viewer,
  itemsByProject,
  projectsById,
  assigneesByProject,
  parentTitles,
  viewerId,
  onShareDay,
  preview,
}: {
  checkIns: CheckIn[];
  myDay?: MyDay;
  /** Shared days waiting for the viewer to accept. */
  dayShareInvites?: DayShareInvite[];
  viewer: { name: string; username: string | null; image: string | null };
  itemsByProject: Record<string, BoardItem[]>;
  /** The viewer's lists, to show their own items with. */
  projectsById: Map<string, Pick<ProjectView, "name" | "icon" | "homepageUrl" | "refPrefix">>;
  assigneesByProject: Record<string, AssigneeView[]>;
  /** Titles of items they can't see that hold sub-items they can. */
  parentTitles: Record<string, string>;
  viewerId: string;
  /** Opens Share my day, with someone to share it with already filled in. */
  onShareDay: (person?: string) => void;
  /**
   * The landing page's preview: `onOpenItem` instead of an item's dialog,
   * which loads from the server, and `onNeedsAccount` instead of saving a
   * share. Reactions show on the page and save nothing.
   */
  preview?: { onOpenItem: (item: BoardItem) => void; onNeedsAccount: () => void };
}) {
  const every = Object.values(itemsByProject).flat();
  const on = (listIds: string[]) => [...new Set(listIds)].flatMap((id) => itemsByProject[id] ?? []);
  const members = (projectId: string) => assigneesByProject[projectId] ?? [];
  // Theirs on the lists shared for it, which the server sends only as much
  // of as is in it, then on the lists the viewer sees whole, worked out here
  // from the same rows every view shows, so the day keeps up as they change.
  const itemsOf = (c: CheckIn) => [
    ...c.lists.flatMap((l) => itemsByProject[l.id] ?? []),
    ...inDayOf(on(c.alsoListIds), c.personId, c, members),
  ];
  const mine = dayItems(inDayOf(on(myDay.listIds), viewerId, myDay, members), myDay);
  const projectOf = new Map<string, Pick<ProjectView, "name" | "icon" | "homepageUrl" | "refPrefix">>([
    ...projectsById,
    ...checkIns.flatMap((c) => c.lists.map((l) => [l.id, l] as const)),
  ]);
  // Every item, not just those in a day, so an open dialog stays open when
  // its item leaves the day (its due date removed, say), as on the Agenda.
  const detail = useItemDetailDialog(every);
  const openDetail = preview ? preview.onOpenItem : detail.openDetail;
  const detailProject = detail.item ? projectOf.get(detail.item.projectId) : undefined;
  const sharesBack = new Set(myDay.shares.map((s) => s.personId));
  const sharing = myDay.shares.length + myDay.invited.length > 0;

  // Titles of the items those sub-items sit under: hidden ones' (parentTitles),
  // and, on the viewer's own card, ones they can see but aren't in their day.
  const titles = { ...Object.fromEntries(every.map((i) => [i.id, i.title])), ...parentTitles };

  // Grouped by when they're due, by the sharer's clock, as the Brief groups
  // them (agendaSection); a group goes where its soonest open item does,
  // and once it's finished, under Done, or Cancelled if it was cancelled.
  // Only the groups and steps in the day (`shown`, dayItems) show, nested
  // from all the items sent, so a checklist's count still covers every step.
  const groups = ({ all: items, inDay, shown }: ReturnType<typeof dayItems>, today: string) => {
    const many = new Set(items.filter((i) => shown.has(i.id)).map((i) => i.projectId)).size > 1;
    const order = agendaSections(today);
    const inTheDay = new Set(inDay.map((i) => i.id));
    // Someone else's item holding sub-items of theirs shows by its title
    // alone; an item that's here only for its steps in the day, as their
    // heading (asContextParent), not as something due in it.
    return nestItems(withHiddenParents(items, titles))
      .filter((g) => shown.has(g.id))
      .map((g) =>
        isHiddenParent(g) || inTheDay.has(g.id)
          ? g
          : { ...asContextParent(g, g.children.filter((c) => shown.has(c.id))), children: g.children },
      )
      .map((group) => {
      const list = projectOf.get(group.projectId);
      const open = [group, ...group.children.filter((c) => shown.has(c.id))].filter(
        (i) => i.completedAt === null && !isHiddenParent(i) && !isContextParent(i),
      );
      const soonest = open
        .flatMap((i) => {
          // An undated sub-item is planned with its dated item.
          const section = agendaSection(!i.dueDate && group.dueDate ? { ...i, dueDate: group.dueDate, dueFrom: group.dueFrom } : i, undefined, today);
          return section ? [{ section, due: i.dueDate ?? group.dueDate ?? "" }] : [];
        })
        .sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section) || a.due.localeCompare(b.due))[0];
      return {
        section: group.completedAt === null ? (soonest?.section ?? "No date") : null,
        due: soonest?.due ?? "",
        cancelled: group.cancelled,
        node: (
          <ItemGroupView
            key={group.id}
            group={group}
            list={many ? list : undefined}
            prefix={list?.refPrefix ?? ""}
            assignees={assigneesByProject[group.projectId] ?? []}
            viewerId={viewerId}
            onOpenDetail={openDetail}
            shown={shown}
          />
        ),
      };
    });
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-5xl items-start gap-6 px-3 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] min-[900px]:grid-cols-2 min-[900px]:pt-12">
        <div className="min-w-0 space-y-2">
          <SectionLabel as="h2" className="px-1">What you’re sharing</SectionLabel>
          <DayCard
            label="Your day"
            title={myDay.within === "week" ? "Your week" : "Your day"}
            person={{ userId: viewerId, displayUsername: viewer.username, name: viewer.name, email: null, image: viewer.image }}
            sub={myDay.day ? (myDay.within === "today" ? dayName(myDay.day) : `Week of ${dayName(myDay.day)}`) : "Shared with nobody yet"}
            note={myDay.note}
            mood={myDay.mood}
            wrapUp={myDay.wrapUp}
            // Your own: who reacted, nothing to react to.
            react={{ viewerId, canReact: false, offline: !!preview, ...(myDay.reactions ?? NO_REACTIONS) }}
            items={mine.inDay}
            today={myDay.today}
            groups={groups(mine, myDay.today)}
            // Only the lists they share, so it can count less than the Agenda.
            scope={myDay.shares.length ? "Counts only the lists you share." : undefined}
            empty={myDay.shares.length ? "Nothing of yours is due in it yet." : "Share your day and what’s due on it shows here, as they see it."}
            footer={
              <div className="space-y-1 border-t border-stone-100 px-4 py-3 dark:border-stone-800/60">
                <h3 className="pb-1 text-xs text-muted-foreground">
                  {sharing ? "Who sees your day" : "Only you see this."}
                </h3>
                {myDay.shares.map((s) => (
                  <ShareRow key={s.personId} share={s} instead={preview?.onNeedsAccount} />
                ))}
                {myDay.invited.map((i) => (
                  <InvitedRow key={i.id} invitation={i} />
                ))}
                <Button
                  variant={sharing ? "ghost" : "outline"}
                  size="sm"
                  className={sharing ? "-ml-2 text-muted-foreground" : ""}
                  onClick={() => onShareDay()}
                >
                  {sharing ? <Plus aria-hidden className="size-3.5" /> : <HeartHandshake aria-hidden className="size-3.5" />}
                  {sharing ? "Share with someone else" : "Share my day"}
                </Button>
              </div>
            }
          />
        </div>

        <div className="min-w-0 space-y-2">
          <SectionLabel as="h2" className="px-1">Following</SectionLabel>
          {dayShareInvites.map((d) => (
            <DayShareInviteRow key={d.personId} invite={d} />
          ))}
          {checkIns.length === 0 && dayShareInvites.length > 0 ? null : checkIns.length === 0 ? (
            // Rounded and tall like the day cards it stands in for.
            <EmptyState className="rounded-2xl py-8">
              Nobody shares their day with you yet. When someone does, it shows here.
            </EmptyState>
          ) : (
            <div className="space-y-4">
              {checkIns.map((c) => {
                const day = dayItems(itemsOf(c), c);
                const span = c.within === "today" ? "day" : "week";
                return (
                  <DayCard
                    key={c.personId}
                    label={`${c.name}’s ${span}`}
                    title={`${c.name}’s ${span}`}
                    person={{ userId: c.personId, displayUsername: c.username, name: c.name, email: null, image: c.image }}
                    sub={c.within === "today" ? dayName(c.day) : `Week of ${dayName(c.day)}`}
                    actions={(hold) => (
                      <StopSeeingItem personId={c.personId} name={c.name} span={span} hold={hold} instead={preview?.onNeedsAccount} />
                    )}
                    note={c.note}
                    mood={c.mood}
                    wrapUp={c.wrapUp}
                    react={{ viewerId, canReact: true, offline: !!preview, ...(c.reactions ?? NO_REACTIONS) }}
                    items={day.inDay}
                    today={c.today}
                    groups={groups(day, c.today)}
                    empty={`Nothing on ${c.within === "today" ? "today" : "this week"} yet.`}
                    footer={
                      c.username && !sharesBack.has(c.personId) ? (
                        <div className="border-t border-stone-100 px-2 py-1.5 dark:border-stone-800/60">
                          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onShareDay(c.username ?? undefined)}>
                            <HeartHandshake aria-hidden className="size-3.5" />
                            Share your day with {c.name} too
                          </Button>
                        </div>
                      ) : null
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {!preview && detail.item && detailProject && (
        <ItemDetailDialog
          item={detail.item}
          parent={every.find((i) => i.id === detail.item?.parentId) ?? null}
          parentTitle={detail.item.parentId ? titles[detail.item.parentId] : undefined}
          checklist={every.filter((i) => i.parentId === detail.item?.id)}
          // Nothing to nest under here: Check-ins follows a day, it doesn't plan
          // one. New parent stays, for a task that turns out to be part of more.
          nestTargets={[]}
          onOpenItem={detail.goTo}
          history={detail.history}
          prefix={detailProject.refPrefix}
          assignees={assigneesByProject[detail.item.projectId] ?? []}
          viewerId={viewerId}
          open={detail.open}
          onOpenChange={detail.onOpenChange}
        />
      )}
    </div>
  );
}

/** One day, as a card: who and when, their note and mood, progress, then to do, done and cancelled. */
function DayCard({
  label,
  title,
  person,
  sub,
  actions,
  note,
  mood,
  wrapUp,
  react,
  items,
  today,
  groups,
  scope,
  empty,
  footer,
}: {
  label: string;
  title: string;
  person: { userId: string; displayUsername: string | null; name: string; email: null; image: string | null };
  sub: string;
  /** The items of the card's menu, for someone else's day: from its ⋯ and
   * from right-click on the card. `hold` dims the card while a change saves. */
  actions?: (hold: (save: () => Promise<unknown>) => void) => ReactNode;
  note: string | null;
  mood: string[];
  /** How the day went, once it's closed: shown under the note, never over it. */
  wrapUp: SeenWrapUp | null;
  /** The reactions on the note and wrap-up, and whether the viewer can add one. */
  react: { viewerId: string; canReact: boolean; offline: boolean } & DayReactions;
  /** The items in the day, which its progress counts (dayItems). */
  items: BoardItem[];
  today: string;
  /** Each item group, by the section it's in: null once it's closed, done or cancelled. */
  groups: { section: AgendaSection | null; due: string; cancelled: boolean; node: ReactNode }[];
  /** What its progress covers, under the bar, when that's less than it looks. */
  scope?: string;
  empty: string;
  footer: ReactNode;
}) {
  // Every item in the day counts (dayItems), sub-items as much as their items.
  // Cancelled items are listed, but left out of progress, as on the board:
  // they weren't done, and cancelling one shouldn't keep the day from All done.
  const planned = items.filter((i) => !i.cancelled);
  const done = planned.filter((i) => i.completedAt !== null).length;
  // Each section runs by due day, ties keeping list order (as the Brief does).
  const sections = agendaSections(today).map(
    (label) => [label, groups.filter((g) => g.section === label).sort((a, b) => a.due.localeCompare(b.due))] as const,
  ).filter(([, rows]) => rows.length > 0);
  const finished = groups.filter((g) => g.section === null && !g.cancelled);
  const cancelled = groups.filter((g) => g.section === null && g.cancelled);
  // Overdue folds away as on the Brief, for this visit only: it's their day,
  // not the viewer's to keep tidy.
  const [overdueCollapsed, setOverdueCollapsed] = useState(false);
  const overdueId = useId();
  const [saving, start] = useTransition();
  const menu =
    actions?.((save) => {
      if (!saving)
        start(async () => {
          await save();
        });
    }) ?? null;
  const menuKey = `day:${person.userId}`;
  const card = (
    <section
      aria-label={label}
      aria-busy={saving || undefined}
      data-menu={menu ? menuKey : undefined}
      className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition-opacity aria-busy:opacity-60 dark:border-stone-800 dark:bg-neutral-950"
    >
      <header className="flex items-center gap-3 bg-gradient-to-br from-amber-50 via-stone-50 to-rose-50 px-4 pt-4 pb-3 dark:from-amber-950/30 dark:via-neutral-900 dark:to-rose-950/30">
        <UserAvatar user={person} size={44} className="ring-2 ring-white dark:ring-neutral-900" />
        <div className="min-w-0">
          <p className="truncate font-display text-[22px] leading-tight text-neutral-900 italic dark:text-neutral-100">{title}</p>
          <p className="text-xs text-muted-foreground">{sub}</p>
        </div>
        {menu && (
          <div className="ml-auto shrink-0">
            <DropdownMenu onOpenChange={(open, details) => open && saving && details.cancel()}>
              <DropdownMenuTrigger
                aria-label={`${label} options`}
                aria-disabled={saving || undefined}
                className="rounded p-1 text-muted-foreground hover:bg-white/60 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:hover:bg-neutral-800"
              >
                <Ellipsis aria-hidden className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">{menu}</DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </header>
      {(mood.length > 0 || note) && (
        <div className="space-y-2 border-b border-stone-100 bg-stone-50/60 px-4 py-3 dark:border-stone-800/60 dark:bg-neutral-900/40">
          {note && (
            <blockquote className="flex gap-2 font-serif text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300">
              <Quote aria-hidden className="mt-1 size-3.5 shrink-0 text-stone-400" />
              <span className="text-pretty">{note}</span>
            </blockquote>
          )}
          {mood.length > 0 && (
            <ul aria-label="How today feels" className={`flex flex-wrap gap-1.5 ${note ? "pl-[22px]" : ""}`}>
              {mood.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs text-stone-800 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
          <Reactions
            target={{ type: "day_note", id: `${person.userId}:${today}` }}
            reactions={react.note}
            viewerId={react.viewerId}
            canReact={react.canReact}
            offline={react.offline}
            className={note ? "pl-[22px]" : ""}
          />
        </div>
      )}
      {wrapUp && (
        <div
          role="group"
          aria-label="How today went"
          className="space-y-2 border-b border-stone-100 px-4 py-3 dark:border-stone-800/60"
        >
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CircleCheck aria-hidden className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            Wrapped up at{" "}
            {new Date(wrapUp.closedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </p>
          {wrapUp.note && (
            <blockquote className="flex gap-2 font-serif text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300">
              <Quote aria-hidden className="mt-1 size-3.5 shrink-0 text-stone-400" />
              <span className="text-pretty">{wrapUp.note}</span>
            </blockquote>
          )}
          {wrapUp.mood.length > 0 && (
            <ul aria-label="How it went" className={`flex flex-wrap gap-1.5 ${wrapUp.note ? "pl-[22px]" : ""}`}>
              {wrapUp.mood.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs text-stone-800 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
          <Reactions
            target={{ type: "wrap_up", id: `${person.userId}:${today}` }}
            reactions={react.wrapUp}
            viewerId={react.viewerId}
            canReact={react.canReact}
            offline={react.offline}
            className={wrapUp.note ? "pl-[22px]" : ""}
          />
        </div>
      )}
      <div className="space-y-3 px-4 py-3">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-medium text-neutral-700 dark:text-neutral-300">
              {planned.length === 0 ? "Nothing planned yet" : done === planned.length ? "All done" : "Progress"}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {done} of {planned.length} done
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={`${label}: progress`}
            aria-valuemin={0}
            aria-valuemax={planned.length}
            aria-valuenow={done}
            className="h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"
          >
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-500 dark:bg-emerald-400"
              style={{ width: `${planned.length ? Math.round((done / planned.length) * 100) : 0}%` }}
            />
          </div>
          {scope && <p className="text-xs text-muted-foreground">{scope}</p>}
        </div>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">{empty}</p>
        ) : (
          <>
            {sections.map(([section, rows]) =>
              section === "Overdue" ? (
                <OverdueCard
                  key={section}
                  id={overdueId}
                  count={rows.length}
                  collapsed={overdueCollapsed}
                  onToggle={() => setOverdueCollapsed((c) => !c)}
                  heading="h3"
                >
                  {rows.map((g) => g.node)}
                </OverdueCard>
              ) : (
                <div key={section} className="space-y-1.5">
                  <h3 className="text-[11px] font-medium tracking-wide text-neutral-400 uppercase">
                    {/* At the weekend, what's left of the week is the weekend. */}
                    {section === "This week" && today && weekday(today) % 6 === 0 ? "This weekend" : section}
                  </h3>
                  {rows.map((g) => g.node)}
                </div>
              ),
            )}
            {finished.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[11px] font-medium tracking-wide text-neutral-400 uppercase">Done</h3>
                {finished.map((g) => g.node)}
              </div>
            )}
            {cancelled.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[11px] font-medium tracking-wide text-neutral-400 uppercase">Cancelled</h3>
                {cancelled.map((g) => g.node)}
              </div>
            )}
          </>
        )}
      </div>
      {footer}
    </section>
  );
  return (
    <>
      {card}
      {/* Beside the card, not in it, so clicks in the menu don't reach it. */}
      {menu && <DayCardMenu menuKey={menuKey}>{menu}</DayCardMenu>}
    </>
  );
}

/** A day card's items in the board's right-click menu (RowMenus), while it's this card's. */
function DayCardMenu({ menuKey, children }: { menuKey: string; children: ReactNode }) {
  const menu = useCardMenu(menuKey);
  return menu && <ContextMenuContent className="min-w-52">{children}</ContextMenuContent>;
}

/**
 * Someone who sees the viewer's day: what of it, and a ⋯ menu to change it.
 * Each change holds the row (the server decides what they then see), and a
 * failure says so.
 */
function ShareRow({
  share: s,
  instead,
}: {
  share: DayShare;
  /** Done instead of saving, in the landing page's preview. */
  instead?: () => void;
}) {
  const [saving, start] = useTransition();
  const save = (action: () => Promise<unknown>, what: string) => {
    if (instead) instead();
    else if (!saving)
      start(async () => {
        await runAction(action(), what);
      });
  };
  // What they see, from the row's ⋯ and from right-click on it.
  const actions = (
    <>
      <DropdownMenuRadioGroup
        value={s.within}
        onValueChange={(v) => v !== s.within && save(() => updateDayShareAction(s.personId, { within: v as OnlyWithin }), `change what ${s.name} sees`)}
      >
        <DropdownMenuRadioItem value="today">Just today</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="week">This week</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem
        checked={s.mood}
        onCheckedChange={(on) => save(() => updateDayShareAction(s.personId, { mood: on }), `change what ${s.name} sees`)}
      >
        How today feels
      </DropdownMenuCheckboxItem>
      <DropdownMenuCheckboxItem
        checked={s.note}
        onCheckedChange={(on) => save(() => updateDayShareAction(s.personId, { note: on }), `change what ${s.name} sees`)}
      >
        My day note
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        onClick={() => save(() => stopDayShareAction(s.personId), `stop sharing your day with ${s.name}`)}
      >
        Stop sharing with {s.name}
      </DropdownMenuItem>
    </>
  );
  return (
    <ContextMenu onOpenChange={(open, details) => open && saving && details.cancel()}>
      <ContextMenuTrigger
        render={
          <div
            aria-disabled={saving || undefined}
            aria-busy={saving || undefined}
            className="flex min-h-8 items-center gap-2 text-sm aria-disabled:opacity-50"
          />
        }
      >
        <UserAvatar
          user={{ userId: s.personId, displayUsername: s.username, name: s.name, email: null, image: s.image }}
          size={22}
        />
        <span className="min-w-0 flex-1 truncate">
          {s.name} <span className="text-xs text-muted-foreground">{seesWords(s)}</span>
        </span>
        <DropdownMenu onOpenChange={(open, details) => open && saving && details.cancel()}>
          <DropdownMenuTrigger
            aria-label={`What ${s.name} sees`}
            aria-disabled={saving || undefined}
            className="rounded p-1 text-muted-foreground hover:bg-neutral-100 aria-disabled:pointer-events-none dark:hover:bg-neutral-800"
          >
            <Ellipsis aria-hidden className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">{actions}</DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-52">{actions}</ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * Someone invited by email to see the viewer's day, who hasn't joined yet:
 * a ⋯ menu to send it again (a new link) or cancel it. Each holds the row.
 */
export function InvitedRow({ invitation: i }: { invitation: InvitationView }) {
  const [saving, start] = useTransition();
  const save = (action: () => Promise<{ error: string } | undefined | void>, what: string, done?: string) =>
    !saving &&
    start(async () => {
      let refused: string | undefined;
      const ok = await runAction(
        action().then((r) => {
          refused = r?.error;
        }),
        what,
      );
      if (refused) toast.error(refused);
      else if (ok && done) toast.success(done);
    });
  // From the row's ⋯ and from right-click on it.
  const actions = (
    <>
      <DropdownMenuItem onClick={() => save(() => resendInvitationAction(i.id), `send ${i.email} their invite again`, `Invite sent to ${i.email} again`)}>
        Send invite again
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={() => save(() => cancelInvitationAction(i.id), `cancel ${i.email}'s invite`)}>
        Cancel invite
      </DropdownMenuItem>
    </>
  );
  return (
    <ContextMenu onOpenChange={(open, details) => open && saving && details.cancel()}>
      <ContextMenuTrigger
        render={
          <div
            aria-disabled={saving || undefined}
            aria-busy={saving || undefined}
            className="flex min-h-8 items-center gap-2 text-sm aria-disabled:opacity-50"
          />
        }
      >
        <span className="inline-flex size-[22px] shrink-0 items-center justify-center rounded-full bg-neutral-100 text-muted-foreground dark:bg-neutral-800">
          <Mail aria-hidden className="size-3" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate">{i.email}</span>
          <span className="block text-xs text-muted-foreground">{i.expired ? "Invite expired" : "Invited, not joined yet"}</span>
        </span>
        <DropdownMenu onOpenChange={(open, details) => open && saving && details.cancel()}>
          <DropdownMenuTrigger
            aria-label={`Invite to ${i.email}`}
            aria-disabled={saving || undefined}
            className="rounded p-1 text-muted-foreground hover:bg-neutral-100 aria-disabled:pointer-events-none dark:hover:bg-neutral-800"
          >
            <Ellipsis aria-hidden className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">{actions}</DropdownMenuContent>
        </DropdownMenu>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-52">{actions}</ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * Someone else's day card's menu item: stop seeing it, which ends the share
 * (they'd have to share it again). Holds the card while it saves.
 */
function StopSeeingItem({
  personId,
  name,
  span,
  hold,
  instead,
}: {
  personId: string;
  name: string;
  span: string;
  hold: (save: () => Promise<unknown>) => void;
  /** Done instead of saving, in the landing page's preview. */
  instead?: () => void;
}) {
  return (
    <DropdownMenuItem
      variant="destructive"
      onClick={() => {
        if (instead) instead();
        else hold(() => runAction(leaveDayShareAction(personId), `stop seeing ${name}’s ${span}`));
      }}
    >
      Stop seeing {name}’s {span}
    </DropdownMenuItem>
  );
}

/**
 * Someone's shared day waiting for the viewer to accept: one accept covers
 * it all, the places it adds included. Holds the row while it saves.
 */
function DayShareInviteRow({ invite: d }: { invite: DayShareInvite }) {
  const [saving, start] = useTransition();
  const span = d.within === "today" ? "day" : "week";
  const answer = (action: () => Promise<unknown>, what: string) =>
    !saving &&
    start(async () => {
      await runAction(action(), what);
    });
  return (
    <div
      role="group"
      aria-label={`${d.name}’s ${span}, waiting for you`}
      aria-disabled={saving || undefined}
      aria-busy={saving || undefined}
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm aria-disabled:opacity-60 dark:border-amber-900 dark:bg-amber-950/40"
    >
      <UserAvatar user={{ userId: d.personId, displayUsername: d.username, name: d.name, email: null, image: d.image }} size={28} />
      <span className="min-w-0 flex-1 basis-48 text-amber-900 dark:text-amber-200">
        <span className="font-medium">{d.name}</span> wants to share {d.within === "today" ? "today" : "this week"} with you
        {d.places.length > 0 && <span className="block text-xs opacity-80">and lets you comment on {d.places.join(", ")}</span>}
      </span>
      <div className="ml-auto flex shrink-0 gap-2">
        <Button size="sm" aria-disabled={saving || undefined} onClick={() => answer(() => acceptDayShareAction(d.personId), `accept ${d.name}’s ${span}`)}>
          Accept
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-disabled={saving || undefined}
          onClick={() => answer(() => declineDayShareAction(d.personId), `decline ${d.name}’s ${span}`)}
        >
          Decline
        </Button>
      </div>
    </div>
  );
}
