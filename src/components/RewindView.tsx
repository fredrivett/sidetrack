"use client";

import { ArrowRightToLine, Moon, Quote, Sun } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import type { SeenWrapUp } from "@/core/dayWrapUps";
import { daySections, type HistoryCounts } from "@/lib/history";
import { nestItems } from "@/lib/itemTree";
import { dayLabel, dayOf, localDate } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { ItemDetailDialog } from "./ItemDetailDialog";
import { type ItemGroup, ItemGroupView, withContextParents } from "./ItemList";
import type { ProjectView } from "./Kanban";
import { MenuSelect } from "./RepeatPicker";
import { LingeringContext, useLingering } from "./use-lingering";
import { useToday } from "./use-day-start";
import { useItemDetailDialog } from "./use-item-detail-dialog";

/** Rewind's counts: one entry per day, oldest first, today last. */
/** The period's days and counts; `from` is the first day that can be picked, the user's first. */
export type HistoryData = HistoryCounts & { days: string[]; from: number };

/** The day `day` shows: itself when it can be picked, else today. */
export function rewindDay(history: HistoryData | null, day: string | null): string | null {
  const at = day && history ? history.days.indexOf(day) : -1;
  return history && at >= history.from ? (day as string) : (history?.days.at(-1) ?? null);
}

/** One day of Rewind: when it ran, and the viewer's check-in and wrap-up for it. */
export interface HistoryDay {
  day: string;
  start: number;
  end: number;
  note: { tags: string[]; rest: string } | null;
  wrapUp: SeenWrapUp | null;
}

export const HISTORY_WEEKS = [4, 12, 26] as const;

type ListView = Pick<ProjectView, "id" | "name" | "refPrefix" | "icon" | "homepageUrl" | "spaceId">;

/**
 * The lists `scope` picks out of `lists`: null for "all" (or a list or Space
 * that's gone, or a Space with no lists, which the menu then shows as All
 * lists), a Space's lists for "space:<id>", one list for "list:<id>".
 */
export function listsIn(scope: string, lists: readonly Pick<ListView, "id" | "spaceId">[]): string[] | null {
  const [kind, id] = scope.split(":");
  const inSpace = kind === "space" ? lists.filter((l) => l.spaceId === id).map((l) => l.id) : [];
  if (inSpace.length > 0) return inSpace;
  if (kind === "list" && lists.some((l) => l.id === id)) return [id];
  return null;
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
  /** The viewer's Spaces, to count one's lists. */
  spaces: { id: string; name: string }[];
  /** The lists counted and shown: "all", "space:<id>" or "list:<id>" (listsIn). */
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
  const at = picked && history ? history.days.indexOf(picked) : -1;
  // The last day read, dimmed while the one picked loads.
  const loaded = detail;
  const busy = !detail || detail.day !== picked;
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
            {history && picked !== history.days.at(-1) && (
              <Button variant="outline" size="sm" onClick={() => onDay(history.days.at(-1) as string)}>
                <ArrowRightToLine aria-hidden />
                Today
              </Button>
            )}
          </div>
          {weeks !== null && (
            <div className="flex min-w-0 items-center gap-1.5">
              <MenuSelect
                label="Lists"
                value={inScope ? scope : "all"}
                options={[
                  ["all", "All lists"],
                  ...(spaces.length > 0 ? [null, ...spaces.map((s): [string, string] => [`space:${s.id}`, s.name])] : []),
                  null,
                  ...allProjects.map((p): [string, string] => [`list:${p.id}`, p.name]),
                ]}
                disabled={false}
                onChange={onScope}
              />
              <MenuSelect
                label="Period"
                value={String(weeks)}
                options={HISTORY_WEEKS.map((w) => [String(w), `Last ${w} weeks`])}
                disabled={false}
                onChange={(w) => onWeeks(Number(w))}
              />
            </div>
          )}
        </div>
        {history && picked && !failed && <HistoryChart history={history} at={at} onPick={(i) => onDay(history.days[i])} />}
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
            <section aria-label="The day picked" className="space-y-4">
              {/* In the Brief's voice; the day's numbers are on the chart, over the day. */}
              <h2 className="px-1 font-display text-[28px] leading-tight font-normal tracking-[-0.01em] text-neutral-900 italic dark:text-neutral-100">
                {longDay(picked, today)}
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
      <Section title="Done" count={done.length}>
        {nestItems(withContextParents(done, byId)).map((g) =>
          row(g, (i) => (within(i.createdAt) ? (day.day === today ? "Added today" : "Added that day") : undefined)),
        )}
      </Section>
      <Section
        title="Added"
        count={added.length}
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

function Section({ title, count, note, children }: { title: string; count: number; note?: string; children: ReactNode }) {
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
          Nothing.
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
 * picks a day.
 */
function HistoryChart({ history, at, onPick }: { history: HistoryData; at: number; onPick: (i: number) => void }) {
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

  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.min(n - 1, Math.max(history.from, Math.floor(((e.clientX - r.left) / r.width) * n)));
    if (i !== at) onPick(i);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: history.from, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = Math.min(n - 1, Math.max(history.from, to));
    if (next !== at) onPick(next);
  };

  const bw = width / n;
  const gap = n > 60 ? 1 : 2;
  // Room above the line for the readout over the playhead.
  const lineTop = 40;
  const half = 60;
  const mid = lineTop + half;
  const height = mid + half + 14;
  // Open rises from the baseline, 0 open on it, the most at the top.
  const hi = Math.max(1, ...history.open);
  const openY = (v: number) => mid - (mid - lineTop) * (v / hi);
  const most = Math.max(4, ...history.done, ...history.added);
  const bar = (v: number) => (half * v) / most;
  const x = (i: number) => i * bw;
  const ticks = history.days.flatMap((d, i) => {
    const date = localDate(d);
    return (n <= 28 ? date.getDay() === 1 : date.getDate() === 1)
      ? [{ i, label: date.toLocaleDateString(undefined, n <= 28 ? { day: "numeric", month: "short" } : { month: "short" }) }]
      : [];
  });
  const cx = x(at) + bw / 2;
  // The open line over days [a, b).
  const openPath = (a: number, b: number) =>
    history.open
      .slice(a, b)
      .map((v, k) => `${k ? "L" : "M"}${x(a + k) + bw / 2},${openY(v)}`)
      .join("");

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label="Day"
      aria-valuemin={history.from}
      aria-valuemax={n - 1}
      aria-valuenow={at}
      aria-valuetext={
        at >= 0
          ? `${localDate(history.days[at]).toLocaleDateString(undefined, { day: "numeric", month: "long" })}: ${history.done[at]} done, ${history.added[at]} added, ${history.open[at]} open`
          : undefined
      }
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        pickAt(e);
      }}
      onPointerMove={(e) => dragging.current && pickAt(e)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
      // Focus shows as a bolder line at the day picked, not a box around the chart.
      className="group relative cursor-ew-resize touch-none outline-none select-none"
      style={{ height }}
    >
      {width > 0 && (
        <svg width={width} height={height} aria-hidden className="block overflow-visible text-[10px] tabular-nums">
          {/* The baseline, fainter up to the user's first day like the open line. */}
          {history.from > 0 && (
            <line x1={0} x2={x(history.from)} y1={mid} y2={mid} className="stroke-neutral-200/50 dark:stroke-neutral-800/50" />
          )}
          <line x1={x(history.from)} x2={width} y1={mid} y2={mid} className="stroke-neutral-200 dark:stroke-neutral-800" />
          {history.days.map((d, i) => (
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
          ))}
          {/* Over the bars, from the user's first day, with a halo of the background so it reads across them. */}
          <path d={openPath(history.from, n)} fill="none" strokeWidth={4} className="stroke-neutral-50 dark:stroke-neutral-950" />
          <path d={openPath(history.from, n)} fill="none" strokeWidth={1.5} className="stroke-amber-500" />
          {at >= 0 && (
            <>
              <line
                x1={cx}
                x2={cx}
                y1={26}
                y2={mid + half}
                className="stroke-neutral-900 stroke-1 group-focus-visible:stroke-[3] dark:stroke-neutral-100"
              />
              <circle cx={cx} cy={openY(history.open[at])} r={3} className="fill-amber-500" />
            </>
          )}
          {ticks.map((t) => (
            <text key={t.i} x={Math.min(x(t.i), width - 28)} y={height - 2} className="fill-neutral-400">
              {t.label}
            </text>
          ))}
        </svg>
      )}
      {width > 0 && at >= 0 && (
        <Readout
          x={cx}
          width={width}
          day={history.days[at]}
          done={history.done[at]}
          added={history.added[at]}
          open={history.open[at]}
        />
      )}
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
