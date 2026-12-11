"use client";

import { ArrowRightToLine, ChevronDown, ChevronLeft, ChevronRight, Minus, Moon, Quote, Sun, User } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import type { SeenWrapUp } from "@/core/dayWrapUps";
import { daySections, type HistoryCounts } from "@/lib/history";
import { nestItems } from "@/lib/itemTree";
import { addDays, dayLabel, dayOf, localDate } from "@/lib/time";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ProjectIcon, SpaceIcon } from "./ProjectIcon";
import { ItemDetailDialog } from "./ItemDetailDialog";
import { type ItemGroup, ItemGroupView, withContextParents } from "./ItemList";
import type { ProjectView } from "./Kanban";
import { MenuSelect } from "./RepeatPicker";
import { LingeringContext, useLingering } from "./use-lingering";
import { useToday } from "./use-day-start";
import { useItemDetailDialog } from "./use-item-detail-dialog";

/**
 * The period's days and counts, oldest first, up to today or an earlier day
 * to look back; `from` is the first of them that can be picked, the user's
 * `first` day.
 */
export type HistoryData = HistoryCounts & { days: string[]; from: number; first: string; today: string };

/** The day `day` shows: itself when it can be picked, from the user's first day to today, else today. */
export function rewindDay(history: HistoryData | null, day: string | null): string | null {
  if (!history) return null;
  return day && day >= history.first && day <= history.today ? day : history.today;
}

/**
 * The last day of the period that shows `day`: periods of `weeks` step back
 * from today, so looking back a period from its first day, or changing the
 * period, keeps the day picked in view.
 */
export function rewindEnd(today: string, weeks: number, day: string): string {
  const n = weeks * 7;
  const ago = Math.round((localDate(today).getTime() - localDate(day).getTime()) / 86_400_000);
  return ago > 0 ? addDays(today, -Math.floor(ago / n) * n) : today;
}

/** One day of Rewind: when it ran, and the viewer's check-in and wrap-up for it. */
export interface HistoryDay {
  day: string;
  start: number;
  end: number;
  note: { tags: string[]; rest: string } | null;
  wrapUp: SeenWrapUp | null;
}

export const HISTORY_WEEKS = [4, 12, 26, 52] as const;

type ListView = Pick<ProjectView, "id" | "name" | "refPrefix" | "icon" | "homepageUrl" | "spaceId">;

/**
 * The lists `scope` picks out of `lists`, null for all of them:
 * - "all";
 * - "except:<id> <id>…", every list but those, so a list made later counts;
 * - "only:<id> <id>…", just those, so one made later doesn't; "only:" is none.
 *   One naming only lists that are gone (another user's, on this device) counts as all;
 * - from before it picked several, "space:<id>" (a Space's lists) or "list:<id>".
 */
export function listsIn(scope: string, lists: readonly Pick<ListView, "id" | "spaceId">[]): string[] | null {
  const [kind, rest = ""] = scope.split(/:(.*)/);
  const ids = new Set(rest.split(" ").filter(Boolean));
  if (kind === "except") {
    const kept = lists.filter((l) => !ids.has(l.id)).map((l) => l.id);
    return kept.length === lists.length ? null : kept;
  }
  if (kind === "only") {
    const kept = lists.filter((l) => ids.has(l.id)).map((l) => l.id);
    return kept.length > 0 || ids.size === 0 ? kept : null;
  }
  const inSpace = kind === "space" ? lists.filter((l) => l.spaceId === rest).map((l) => l.id) : [];
  if (inSpace.length > 0) return inSpace;
  if (kind === "list" && lists.some((l) => l.id === rest)) return [rest];
  return null;
}

/**
 * The scope that picks `picked` of `lists`, after a change from `scope`:
 * every list is "all"; otherwise it keeps what it counts from, so unticking
 * lists from all of them leaves the rest (and lists made later) counted,
 * while ticking them from none counts just those.
 */
export function scopeOf(scope: string, picked: ReadonlySet<string>, lists: readonly Pick<ListView, "id" | "spaceId">[]): string {
  const ids = lists.filter((l) => picked.has(l.id)).map((l) => l.id);
  if (ids.length === lists.length) return "all";
  if (ids.length === 0) return "only:";
  // A scope that counts every list, such as one naming only lists that are gone, counts from all.
  const fromAll = scope.startsWith("except:") || listsIn(scope, lists) === null;
  return fromAll
    ? `except:${lists
        .filter((l) => !picked.has(l.id))
        .map((l) => l.id)
        .join(" ")}`
    : `only:${ids.join(" ")}`;
}

/**
 * Looking back through the viewer's days: a chart of what got done and added
 * each day, with how many items were open, to pick a day from; then that
 * day's check-in and wrap-up, what got done and what was added. An item
 * added and done the same day shows once, under Done. Rows are the board's
 * own (`itemsByProject` holds the day's), so ticking one or opening it works
 * as anywhere. The header's filters don't apply: this is the record.
 */
export function RewindView({
  projects: allProjects,
  spaces,
  scope,
  onScope,
  itemsByProject,
  assigneesByProject,
  viewerId,
  weeks,
  onWeeks,
  history,
  failed,
  onRetry,
  day,
  onDay,
  detail,
  onOpenItem,
}: {
  /** The lists on the board; archived lists stay out. */
  projects: ListView[];
  /** The viewer's Spaces, to pick one's lists together. */
  spaces: SpaceView[];
  /** The lists counted and shown (listsIn). */
  scope: string;
  onScope: (scope: string) => void;
  itemsByProject: Record<string, BoardItem[]>;
  assigneesByProject: Record<string, AssigneeView[]>;
  viewerId: string;
  /** Null until it's known (Kanban picks 26, or 12 on a phone). */
  weeks: number | null;
  onWeeks: (weeks: number) => void;
  /** Null until the first read lands. */
  history: HistoryData | null;
  /** The last read failed; nothing reads again until `onRetry`. */
  failed: boolean;
  onRetry: () => void;
  /** The day picked, YYYY-MM-DD; null, or one outside the weeks shown, for today. */
  day: string | null;
  onDay: (day: string) => void;
  /** The picked day once it's read; an earlier one's while it loads. */
  detail: HistoryDay | null;
  /** Opens a row's item instead of its dialog, in the landing page's preview. */
  onOpenItem?: (item: BoardItem) => void;
}) {
  const today = useToday();
  const inScope = listsIn(scope, allProjects);
  const projects = inScope ? allProjects.filter((p) => inScope.includes(p.id)) : allProjects;
  const all = projects.flatMap((p) => itemsByProject[p.id] ?? []);
  const projectOf = new Map(projects.map((p) => [p.id, p]));
  const detailDialog = useItemDetailDialog(all);

  const picked = rewindDay(history, day);
  // The day under the mouse on the chart, previewed in the title until it's picked.
  const [hover, setHover] = useState<string | null>(null);
  const shown = hover && history?.days.includes(hover) ? hover : picked;
  // The last day read, dimmed while the one picked loads or another is previewed.
  const loaded = detail;
  const busy = !detail || detail.day !== shown;
  // A row and its sub-items in the same section, as the Brief shows them
  // (ItemGroupView); a sub-item whose parent isn't in it shows under it, as
  // its heading (withContextParents).
  const row = (group: ItemGroup, reason: (item: BoardItem) => string | undefined) => {
    const project = projectOf.get(group.projectId);
    return (
      <ItemGroupView
        key={group.id}
        group={group}
        prefix={project?.refPrefix ?? ""}
        assignees={assigneesByProject[group.projectId] ?? []}
        viewerId={viewerId}
        list={project}
        reason={reason}
        onOpenDetail={onOpenItem ?? detailDialog.openDetail}
      />
    );
  };
  const detailProject = detailDialog.item ? projectOf.get(detailDialog.item.projectId) : undefined;

  return (
    <div className="flex-1 overflow-y-auto">
      {/* The controls and chart take the view's width; the day, the board's reading width. */}
      <div className="space-y-3 px-3 pt-3 sm:px-4">
        {/* As tall as the Today button, so the chart stays put as it comes and goes. */}
        <div className="flex min-h-7 items-center justify-between gap-2 touch:min-h-9">
          <div>
            {history && picked !== history.today && (
              <Button variant="outline" size="sm" onClick={() => onDay(history.today)}>
                <ArrowRightToLine aria-hidden />
                Today
              </Button>
            )}
          </div>
          {weeks !== null && (
            <div className="flex min-w-0 items-center gap-1.5">
              <ListsFilter lists={allProjects} spaces={spaces} scope={scope} onScope={onScope} />
              <MenuSelect
                label="Period"
                value={String(weeks)}
                options={HISTORY_WEEKS.map((w) => [String(w), w === 52 ? "Last year" : `Last ${w} weeks`])}
                disabled={false}
                onChange={(w) => onWeeks(Number(w))}
              />
            </div>
          )}
        </div>
        {history && picked && !failed && (
          <HistoryChart history={history} day={picked} hover={hover} onHover={setHover} onPick={onDay} />
        )}
      </div>
      <div className="mx-auto w-full max-w-xl space-y-4 p-3 pb-[calc(5rem+env(safe-area-inset-bottom))]">
        {failed ? (
          <p className="py-6 text-center text-sm text-neutral-400">
            {"Couldn't load your history. "}
            <Button variant="link" size="sm" className="h-auto p-0 touch:h-auto touch:p-0" onClick={onRetry}>
              Try again
            </Button>
          </p>
        ) : !history || !today || !picked ? (
          <p className="py-6 text-center text-sm text-neutral-400">Loading…</p>
        ) : (
          <>
            <section aria-label="The day picked" className="space-y-4 pt-6 sm:pt-10">
              {/* In the Brief's voice, at its size; the day's numbers are on the chart, over the day. */}
              <h2 className="px-1 font-display text-[36px] leading-[1.1] sm:text-[46px] font-normal tracking-[-0.01em] text-neutral-900 italic dark:text-neutral-100">
                {longDay(shown ?? picked, today)}
              </h2>

              <div aria-busy={busy || undefined} className="space-y-4 transition-opacity aria-busy:opacity-50">
                {loaded && (loaded.note || loaded.wrapUp) && (
                  <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-3 dark:border-stone-800 dark:bg-neutral-900/40">
                    {loaded.note && (
                      <CheckIn icon={<Sun />} heading="Morning check-in" words={loaded.note.rest} tags={loaded.note.tags} />
                    )}
                    {loaded.wrapUp && (
                      <CheckIn
                        icon={<Moon />}
                        heading={`Wrapped up at ${new Date(loaded.wrapUp.closedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`}
                        words={loaded.wrapUp.note ?? ""}
                        tags={loaded.wrapUp.mood}
                      />
                    )}
                  </div>
                )}

                {loaded ? (
                  // Remade for each day, so rows held on one (useLingering) don't follow to the next.
                  <DaySections key={loaded.day} day={loaded} today={today} items={all} row={row} />
                ) : (
                  <p className="px-1 text-sm text-neutral-400">Loading…</p>
                )}
              </div>
            </section>
          </>
        )}
      </div>

      {detailDialog.item && detailProject && (
        <ItemDetailDialog
          item={detailDialog.item}
          parent={all.find((i) => i.id === detailDialog.item?.parentId) ?? null}
          checklist={all.filter((i) => i.parentId === detailDialog.item?.id)}
          // The same rule as the board's dialog (ProjectColumn), within the
          // item's own list.
          nestTargets={all.filter(
            (i) =>
              i.projectId === detailDialog.item?.projectId &&
              i.parentId === null &&
              i.completedAt === null &&
              i.id !== detailDialog.item?.id,
          )}
          onOpenItem={detailDialog.goTo}
          history={detailDialog.history}
          prefix={detailProject.refPrefix}
          assignees={assigneesByProject[detailDialog.item.projectId] ?? []}
          viewerId={viewerId}
          open={detailDialog.open}
          onOpenChange={detailDialog.onOpenChange}
        />
      )}
    </div>
  );
}

type SpaceView = { id: string; name: string; icon: string | null };

/**
 * Which lists Rewind counts: every list with a tick, under its Space, each
 * Space (and Personal) ticking or clearing its lists at once. All are ticked
 * to start; "All lists" clears them all when they are, to tick just a few.
 * It stays open while ticking, so several change at once.
 */
function ListsFilter({
  lists,
  spaces,
  scope,
  onScope,
}: {
  lists: ListView[];
  spaces: SpaceView[];
  scope: string;
  onScope: (scope: string) => void;
}) {
  const picked = new Set(listsIn(scope, lists) ?? lists.map((l) => l.id));
  const set = (ids: string[], on: boolean) => {
    const next = new Set(picked);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onScope(scopeOf(scope, next, lists));
  };
  const ticked = (of: ListView[]) => {
    const n = of.filter((l) => picked.has(l.id)).length;
    return n === 0 ? "none" : n === of.length ? "all" : "some";
  };
  const inSpaces = spaces
    .map((space) => ({ space, lists: lists.filter((l) => l.spaceId === space.id) }))
    .filter((g) => g.lists.length > 0);
  const personal = lists.filter((l) => !inSpaces.some((g) => g.space.id === l.spaceId));
  const groups = [...inSpaces, ...(personal.length > 0 ? [{ space: null, lists: personal }] : [])];
  // Without Spaces, the lists alone, with nothing to head them.
  const flat = inSpaces.length === 0;

  const only = lists.filter((l) => picked.has(l.id));
  const wholeSpace = inSpaces.find((g) => g.lists.length === only.length && ticked(g.lists) === "all")?.space;
  const left = lists.filter((l) => !picked.has(l.id));
  const label =
    only.length === lists.length ? (
      "All lists"
    ) : only.length === 0 ? (
      "No lists"
    ) : only.length === 1 ? (
      <>
        <ProjectIcon icon={only[0].icon} homepageUrl={only[0].homepageUrl} name={only[0].name} size={14} />
        <span className="truncate">{only[0].name}</span>
      </>
    ) : wholeSpace ? (
      <>
        <SpaceIcon space={wholeSpace} size={14} />
        <span className="truncate">{wholeSpace.name}</span>
      </>
    ) : left.length === 1 ? (
      <span className="truncate">All but {left[0].name}</span>
    ) : (
      `${only.length} lists`
    );

  // What the button says, for its accessible name, which its icons don't add to.
  const labelText =
    only.length === lists.length
      ? "All lists"
      : only.length === 0
        ? "No lists"
        : only.length === 1
          ? only[0].name
          : wholeSpace
            ? wholeSpace.name
            : left.length === 1
              ? `All but ${left[0].name}`
              : `${only.length} lists`;

  // A row that ticks `of` at once, with a dash while only some of them are.
  const groupRow = (key: string, of: ListView[], children: ReactNode, className?: string) => {
    const state = ticked(of);
    return (
      <DropdownMenuCheckboxItem
        key={key}
        checked={state === "all"}
        aria-checked={state === "some" ? "mixed" : state === "all"}
        onCheckedChange={() => set(of.map((l) => l.id), state !== "all")}
        className={className}
      >
        {children}
        {state === "some" && <Minus className="pointer-events-none absolute right-2" />}
      </DropdownMenuCheckboxItem>
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Lists: ${labelText}`}
        className="flex h-6 max-w-44 min-w-0 items-center gap-1 rounded-md border border-neutral-200 px-1.5 text-xs transition hover:bg-accent dark:border-neutral-800"
      >
        {label}
        <ChevronDown className="size-3 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {groupRow("all", lists, "All lists")}
        {groups.map((g) => (
          <DropdownMenuGroup key={g.space?.id ?? "personal"}>
            <DropdownMenuSeparator />
            {!flat &&
              groupRow(
                "group",
                g.lists,
                <>
                  {g.space ? <SpaceIcon space={g.space} /> : <User />}
                  <span className="truncate">{g.space?.name ?? "Personal"}</span>
                </>,
                "font-medium",
              )}
            {g.lists.map((l) => (
              <DropdownMenuCheckboxItem
                key={l.id}
                inset={!flat || undefined}
                checked={picked.has(l.id)}
                onCheckedChange={(on) => set([l.id], on)}
              >
                <ProjectIcon icon={l.icon} homepageUrl={l.homepageUrl} name={l.name} size={16} />
                <span className="truncate">{l.name}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The day's Done and Added: what was finished that day, then what was added
 * that day and not finished the same day. An item that leaves either while
 * the viewer is busy with it, such as one reopened, stays a moment
 * (useLingering).
 */
function DaySections({
  day,
  today,
  items,
  row,
}: {
  day: HistoryDay;
  today: string;
  items: BoardItem[];
  row: (group: ItemGroup, reason: (item: BoardItem) => string | undefined) => ReactNode;
}) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const within = (ts: number | null) => ts !== null && ts >= day.start && ts < day.end;
  const sections = daySections(items, day.start, day.end);
  // Each row's section and place in it ("done 3"), which a row lingering
  // keeps. A string, as useLingering compares them by identity.
  const shown = new Map<string, string>([
    ...sections.done.map((i, at) => [i.id, `done ${at}`] as const),
    ...sections.added.map((i, at) => [i.id, `added ${at}`] as const),
  ]);
  const { displayed, lingering } = useLingering(shown, (id) => byId.get(id)?.parentId);
  const place = (v: string) => Number(v.split(" ")[1]);
  const rowsIn = (section: "done" | "added") =>
    [...displayed]
      .filter(([id, v]) => v.startsWith(`${section} `) && byId.has(id))
      .sort(([, a], [, b]) => place(a) - place(b))
      .map(([id]) => byId.get(id) as BoardItem);
  const done = rowsIn("done");
  const added = rowsIn("added");
  const sameDay = done.filter((i) => within(i.createdAt)).length;
  // Each empty section's line, the same each time this day is shown, and
  // never the same for Done and Added: Added's is a step of 1 to n-1 on.
  const seed = [...day.day].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const pick = seed % nothing.length;
  const doneWhen = (item: BoardItem) => {
    if (item.completedAt === null || item.cancelled) return undefined;
    const label = dayLabel(item.completedAt);
    if (label === "Today" || label === "Yesterday") return `Done ${label.toLowerCase()}`;
    // Without the year when it's this year's. The day it counts on, after the
    // 4am turnover, as dayLabel's: 1am on the 15th is the 14th.
    const date = localDate(dayOf(item.completedAt));
    return `Done ${date.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      ...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }),
    })}`;
  };
  return (
    <LingeringContext value={lingering}>
      <Section title="Done" count={done.length} empty={nothing[pick]}>
        {nestItems(withContextParents(done, byId)).map((g) =>
          row(g, (i) => (within(i.createdAt) ? (day.day === today ? "Added today" : "Added that day") : undefined)),
        )}
      </Section>
      <Section
        title="Added"
        count={added.length}
        empty={nothing[(pick + 1 + (seed % (nothing.length - 1))) % nothing.length]}
        note={
          sameDay > 0
            ? `${sameDay} more ${sameDay === 1 ? "was" : "were"} done the same day, so ${sameDay === 1 ? "it's" : "they're"} under Done.`
            : undefined
        }
      >
        {nestItems(withContextParents(added, byId)).map((g) => row(g, doneWhen))}
      </Section>
    </LingeringContext>
  );
}

/** "Today", "Yesterday", or "Wednesday 11 November". */
function longDay(day: string, today: string) {
  const date = localDate(day);
  const t = localDate(today);
  const ago = Math.round((t.getTime() - date.getTime()) / 86_400_000);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() !== t.getFullYear() && { year: "numeric" }),
  });
}

function CheckIn({ icon, heading, words, tags }: { icon: ReactNode; heading: string; words: string; tags: string[] }) {
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-xs text-neutral-500 [&_svg]:size-3.5 [&_svg]:text-neutral-400">
        {icon}
        {heading}
      </p>
      {words && (
        <blockquote className="flex gap-1.5 font-serif text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300">
          <Quote aria-hidden className="mt-1 size-3.5 shrink-0 text-stone-400" />
          <span className="text-pretty">{words}</span>
        </blockquote>
      )}
      {tags.length > 0 && (
        // Under the heading's words, whether or not there are words above.
        <ul className="flex flex-wrap gap-1.5 pl-5">
          {tags.map((tag) => (
            <li
              key={tag}
              className="rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs text-stone-800 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What an empty Done or Added says. Each reads right for either, on any day. */
const nothing = [
  "Nothing here.",
  "Not a thing.",
  "All quiet.",
  "A quiet one.",
  "Crickets.",
  "Tumbleweed.",
  "Nothing doing.",
  "Nothing to see here.",
  "Zilch.",
  "Nada.",
  "A blank page.",
  "None at all.",
];

function Section({
  title,
  count,
  empty,
  note,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 px-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">
        {title}
        <span className="tabular-nums text-neutral-400 dark:text-neutral-500">{count}</span>
      </h3>
      {note && <p className="px-1 text-xs text-neutral-400">{note}</p>}
      {count === 0 ? (
        // In a card like the check-in's, so it sits where the rows would.
        <p className="rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-3 text-sm text-neutral-400 dark:border-stone-800 dark:bg-neutral-900/40">
          {empty}
        </p>
      ) : (
        children
      )}
    </section>
  );
}

/**
 * Open items as a line over the days, and each day's done (up) and added
 * (down) as bars about one baseline. Dragging across it, or the arrow keys,
 * picks a day. Before the period, or after it once looking back, the
 * buttons at its ends, holding a drag at an end, the arrow keys past it, or
 * Page Up and Down go a period further.
 */
function HistoryChart({
  history,
  day,
  hover,
  onHover,
  onPick,
}: {
  history: HistoryData;
  /** The day picked, which may be outside the days shown while the period it's in loads. */
  day: string;
  /** The day under the mouse, which the readout shows; null when it's off the chart. */
  hover: string | null;
  onHover: (day: string | null) => void;
  onPick: (day: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const dragging = useRef(false);
  const n = history.days.length;
  const at = history.days.indexOf(day);
  const earlier = history.days[0] > history.first;
  const later = (history.days.at(-1) as string) < history.today;

  // Picks `to`, kept between the user's first day and today.
  const pick = (to: string) => {
    const next = to < history.first ? history.first : to > history.today ? history.today : to;
    if (next !== day) onPick(next);
  };
  // Picks from the period before the one `from` is in (its last day), or after it (its first).
  const page = (dir: -1 | 1, from: string) => {
    const end = rewindEnd(history.today, n / 7, from);
    const to = dir < 0 ? addDays(end, -n) : addDays(end, 1);
    if (to >= history.first && to <= history.today) onPick(to);
  };
  // A drag held at either end goes a period further every so often, from
  // the latest day picked.
  const latest = useRef(day);
  useLayoutEffect(() => {
    latest.current = day;
  });
  const edge = useRef<{ dir: -1 | 1; timer: ReturnType<typeof setInterval> } | null>(null);
  const holdEdge = (dir: -1 | 1 | null) => {
    if (edge.current?.dir === dir) return;
    if (edge.current) clearInterval(edge.current.timer);
    edge.current = dir ? { dir, timer: setInterval(() => page(dir, latest.current), 700) } : null;
  };
  useEffect(
    () => () => {
      if (edge.current) clearInterval(edge.current.timer);
    },
    [],
  );

  const dayAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(n - 1, Math.max(history.from, Math.floor(((e.clientX - r.left) / r.width) * n)));
  };
  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    // Within a few pixels of an end, or past it.
    const r = e.currentTarget.getBoundingClientRect();
    const dir = earlier && e.clientX < r.left + 8 ? -1 : later && e.clientX > r.right - 8 ? 1 : null;
    // Once held there, only paging moves the day: the days drawn may still be the last period's.
    if (dir && edge.current?.dir === dir) return;
    pick(history.days[dayAt(e)]);
    holdEdge(dir);
  };
  const endDrag = () => {
    dragging.current = false;
    holdEdge(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const start = addDays(rewindEnd(history.today, n / 7, day), 1 - n);
    const to = {
      ArrowLeft: addDays(day, -1),
      ArrowRight: addDays(day, 1),
      Home: start,
      End: addDays(start, n - 1),
      PageUp: addDays(day, -n),
      PageDown: addDays(day, n),
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick(to);
  };

  const bw = width / n;
  const gap = n > 60 ? 1 : 2;
  // Room above the line for the readout over the playhead.
  const lineTop = 40;
  const half = 60;
  const mid = lineTop + half;
  const height = mid + half + 14;
  // One scale for all three, so a done bar and the open line at the same
  // height are the same number: open rises from the baseline like done.
  const most = Math.max(4, ...history.done, ...history.added, ...history.open.slice(history.from));
  const bar = (v: number) => (half * v) / most;
  const openY = (v: number) => mid - bar(v);
  const x = (i: number) => i * bw;
  const ticks = history.days.flatMap((d, i) => {
    const date = localDate(d);
    return (n <= 28 ? date.getDay() === 1 : date.getDate() === 1)
      ? [{ i, label: date.toLocaleDateString(undefined, n <= 28 ? { day: "numeric", month: "short" } : { month: "short" }) }]
      : [];
  });
  // Each weekend as one span of days [i, i + days), for a faint band behind the bars.
  const weekends = history.days.flatMap((d, i) => {
    const isWeekend = (k: number) => localDate(history.days[k]).getDay() % 6 === 0;
    if (!isWeekend(i) || (i > 0 && isWeekend(i - 1))) return [];
    let days = 1;
    while (i + days < n && isWeekend(i + days)) days++;
    return [{ i, days, key: d }];
  });
  const cx = x(at) + bw / 2;
  // The readout follows the mouse; without one, the day picked.
  const hovered = hover ? history.days.indexOf(hover) : -1;
  const shown = hovered >= 0 ? hovered : at;
  const hx = x(shown) + bw / 2;
  // The open line over days [a, b).
  const openPath = (a: number, b: number) =>
    history.open
      .slice(a, b)
      .map((v, k) => `${k ? "L" : "M"}${x(a + k) + bw / 2},${openY(v)}`)
      .join("");

  // A day's done (up) and added (down) bars.
  const dayBars = (d: string, i: number) => (
    <g key={d}>
      <rect
        x={x(i) + gap / 2}
        y={mid - bar(history.done[i])}
        width={Math.max(1, bw - gap)}
        height={bar(history.done[i])}
        className={i === at ? "fill-emerald-600 dark:fill-emerald-500" : "fill-emerald-500/45"}
      />
      <rect
        x={x(i) + gap / 2}
        y={mid + 1}
        width={Math.max(1, bw - gap)}
        height={bar(history.added[i])}
        className={i === at ? "fill-neutral-600 dark:fill-neutral-300" : "fill-neutral-300 dark:fill-neutral-700"}
      />
    </g>
  );
  // How far in from an end with more beyond it the chart fades.
  const fade = 32;
  // An id for url(#…), without the colons React may put in one.
  const fadeId = `fade${useId().replace(/[^\w-]/g, "")}`;

  // Beside the chart, while there's more before or after it: a chevron at each end that has
  // more, to go a period further. Not over it, where it would hide the day at that end.
  const gutters = earlier || later;
  const more = (dir: -1 | 1, has: boolean) =>
    gutters && (
      <div className="relative w-5 shrink-0 touch:w-7">
        {has && (
          <Button
            variant="ghost"
            aria-label={dir < 0 ? "Earlier days" : "Later days"}
            onClick={() => page(dir, day)}
            style={{ top: mid }}
            // Centred on the line, and held there when pressed: Button's press nudge
            // (active:translate-y-px) would replace the centring and drop it half its height.
            className="absolute left-0 h-12 w-5 -translate-y-1/2 active:not-aria-[haspopup]:-translate-y-1/2 p-0 text-neutral-400 hover:bg-transparent hover:text-neutral-900 touch:h-14 touch:w-7 touch:p-0 dark:text-neutral-500 dark:hover:bg-transparent dark:hover:text-neutral-100"
          >
            {dir < 0 ? <ChevronLeft /> : <ChevronRight />}
          </Button>
        )}
      </div>
    );

  return (
    <div className="flex gap-1">
      {more(-1, earlier)}
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label="Day"
        aria-valuemin={history.from}
        aria-valuemax={n - 1}
        // While the period with the day picked loads, the end of this one nearest it, and just its date.
        aria-valuenow={at >= 0 ? at : day < history.days[0] ? history.from : n - 1}
        aria-valuetext={`${localDate(day).toLocaleDateString(undefined, { day: "numeric", month: "long" })}${
          at >= 0 ? `: ${history.done[at]} done, ${history.added[at]} added, ${history.open[at]} open` : ""
        }`}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          pickAt(e);
        }}
        onPointerMove={(e) => {
          if (dragging.current) pickAt(e);
          // A mouse previews the day under it; touch has no hover, only drags.
          if (e.pointerType === "mouse") onHover(history.days[dayAt(e)]);
        }}
        onPointerLeave={() => !dragging.current && onHover(null)}
        onPointerUp={endDrag}
        onPointerCancel={() => {
          endDrag();
          onHover(null);
        }}
        // Focus shows as a bolder line at the day picked, not a box around the chart.
        className="group relative min-w-0 flex-1 cursor-ew-resize touch-none outline-none select-none"
        style={{ height }}
      >
        {width > 0 && (
          <svg width={width} height={height} aria-hidden className="block overflow-visible text-[10px] tabular-nums">
            {/* The ends with more beyond them fade out (all but the day picked), as the chart goes on there. */}
            <defs>
              <linearGradient id={`${fadeId}-g`} gradientUnits="userSpaceOnUse" x1={0} x2={width} y1={0} y2={0}>
                <stop offset={0} stopColor="white" stopOpacity={earlier ? 0 : 1} />
                <stop offset={Math.min(0.5, fade / width)} stopColor="white" />
                <stop offset={Math.max(0.5, 1 - fade / width)} stopColor="white" />
                <stop offset={1} stopColor="white" stopOpacity={later ? 0 : 1} />
              </linearGradient>
              <mask id={fadeId} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
                <rect width={width} height={height} fill={`url(#${fadeId}-g)`} />
              </mask>
            </defs>
            <g mask={`url(#${fadeId})`}>
              {weekends.map((w) => (
                <rect
                  key={w.key}
                  x={x(w.i)}
                  y={lineTop}
                  width={w.days * bw}
                  height={2 * half}
                  className="fill-neutral-100 dark:fill-neutral-900/60"
                />
              ))}
              {/* The baseline, fainter up to the user's first day like the open line. */}
              {history.from > 0 && (
                <line x1={0} x2={x(history.from)} y1={mid} y2={mid} className="stroke-neutral-200/50 dark:stroke-neutral-800/50" />
              )}
              <line x1={x(history.from)} x2={width} y1={mid} y2={mid} className="stroke-neutral-200 dark:stroke-neutral-800" />
              {history.days.map((d, i) => i !== at && dayBars(d, i))}
            </g>
            {at >= 0 && dayBars(history.days[at], at)}
            <g mask={`url(#${fadeId})`}>
              {/* Over the bars, from the user's first day, with a halo of the background so it reads across them. */}
              <path d={openPath(history.from, n)} fill="none" strokeWidth={4} className="stroke-neutral-50 dark:stroke-neutral-950" />
              <path d={openPath(history.from, n)} fill="none" strokeWidth={1.5} className="stroke-amber-500" />
            </g>
            {at >= 0 && (
              <>
                <line
                  x1={cx}
                  x2={cx}
                  y1={26}
                  y2={mid + half}
                  className="stroke-neutral-900 stroke-1 group-focus-visible:stroke-[3] dark:stroke-neutral-100"
                />
                {shown === at && <circle cx={cx} cy={openY(history.open[at])} r={3} className="fill-amber-500" />}
              </>
            )}
            {/* The day under the mouse, fainter than the one picked. */}
            {shown >= 0 && shown !== at && (
              <>
                <line x1={hx} x2={hx} y1={26} y2={mid + half} className="stroke-neutral-400 stroke-1 dark:stroke-neutral-500" />
                <circle cx={hx} cy={openY(history.open[shown])} r={3} className="fill-amber-500" />
              </>
            )}
            {ticks.map((t) => (
              <text key={t.i} x={Math.min(x(t.i), width - 28)} y={height - 2} className="fill-neutral-400">
                {t.label}
              </text>
            ))}
          </svg>
        )}
        {width > 0 && shown >= 0 && (
          <Readout
            x={hx}
            width={width}
            day={history.days[shown]}
            done={history.done[shown]}
            added={history.added[shown]}
            open={history.open[shown]}
          />
        )}
      </div>
      {more(1, later)}
    </div>
  );
}

/**
 * The day under the playhead and its numbers, in a pill that rides above it
 * and stays inside the chart at either end. It names what each colour is,
 * so the chart itself needs no labels.
 */
function Readout({ x, width, day, done, added, open }: { x: number; width: number; day: string; done: number; added: number; open: number }) {
  const pill = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  // Measured after each change of what it says, to keep it inside the chart.
  useLayoutEffect(() => setW(pill.current?.offsetWidth ?? 0), [day, done, added, open]);
  const left = Math.max(0, Math.min(width - w, x - w / 2));
  return (
    <div
      ref={pill}
      aria-hidden
      style={{ left, visibility: w ? undefined : "hidden" }}
      className="absolute top-0 flex h-[22px] items-center gap-2.5 rounded-full border border-neutral-200 bg-white px-2.5 text-[11px] whitespace-nowrap tabular-nums text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400"
    >
      <span className="font-medium text-neutral-900 dark:text-neutral-100">
        {localDate(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
      </span>
      <span className="flex items-center gap-1">
        <i className="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-500" />
        {done} done
      </span>
      <span className="flex items-center gap-1">
        <i className="size-1.5 rounded-full bg-neutral-600 dark:bg-neutral-300" />
        {added} added
      </span>
      <span className="flex items-center gap-1">
        <i className="size-1.5 rounded-full bg-amber-500" />
        {open} open
      </span>
    </div>
  );
}
