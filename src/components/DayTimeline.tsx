"use client";

import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useDroppable,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { type LucideIcon, Moon, Sun, Sunrise } from "lucide-react";
import { type ReactNode, useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import type { BoardItem } from "@/core/boardItems";
import { DAY_PARTS, type DayPart, partOfDay, shownPart } from "@/lib/dayParts";
import { useAgendaSaves } from "./agenda-saves";
import { MOUSE, TOUCH } from "./BoardDrag";
import { useItemSaves } from "./item-saves";
import { asContextParent, dropAnimation, isContextParent, KEYBOARD, lockToColumn, SortableStep, TimelineSteps, type ItemGroup } from "./ItemList";
import type { RowDrag } from "./ItemRow";
import { runAction } from "./run-action";

type Group = ItemGroup;
/** A band's row: an item with the sub-items in that part, or, `head` false, its parent as their heading where it's in another part. */
type Entry = { group: Group; head: boolean; shown: ReadonlySet<string> };

const NAME: Record<DayPart, string> = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };
const ICON: Record<DayPart, LucideIcon> = { morning: Sunrise, afternoon: Sun, evening: Moon };

// Each part's colour, from the time of day: yellow morning, blue afternoon,
// grey-blue evening. The part it is now takes a stronger wash of it.
const BAND: Record<DayPart, string> = {
  morning:
    "[--hue:oklch(0.86_0.14_92)] dark:[--hue:oklch(0.75_0.12_92)]",
  afternoon:
    "[--hue:oklch(0.72_0.11_235)] dark:[--hue:oklch(0.65_0.1_235)]",
  evening:
    "[--hue:oklch(0.45_0.05_265)] dark:[--hue:oklch(0.6_0.06_265)]",
};

const partId = (part: DayPart) => `part:${part}`;

/** The part of the day it is now, in the viewer's time, kept current while the page is open. */
function useNowPart(): DayPart | null {
  const [now, setNow] = useState<DayPart | null>(null);
  useEffect(() => {
    const tick = () => setNow(partOfDay(new Date()));
    tick();
    const timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

/**
 * Today on the Brief as the viewer's day: morning, afternoon and evening,
 * each a band in its time of day's colour, the one it is now stronger. Items
 * show in the part the viewer put them in (dayPlans.ts), or the part it is
 * now when they haven't, or that part's passed. Every row drags: into another
 * band to put it in that part, and up or down to reorder, directly below the
 * item above it in the one shared order (core/order.ts), or above the one
 * below when it's first in its part. A sub-item goes with its parent until
 * it's put in a part of its own: then it shows there under its parent's
 * heading, and stays when its parent moves. It reorders among its siblings,
 * and never leaves its parent. Each band is its own sortable list, and each
 * checklist in it (TimelineSteps); a dragged row moves into the band it's
 * over as it goes. Both saves are optimistic, rolled back with a toast if
 * they fail.
 */
export function DayTimeline({
  items,
  plan,
  row,
}: {
  /** Today's rows, nested, in the shared order. */
  items: Group[];
  /** Which part of today the viewer put each item in. */
  plan: Record<string, DayPart>;
  /**
   * An item's row, with its drag wiring when it drags; `lifted` for the copy
   * that follows the pointer, whose steps needn't be sortable. `shown` is
   * the steps in the row's part, where its checklist is split across parts.
   */
  row: (item: Group, drag: RowDrag | undefined, lifted?: boolean, shown?: ReadonlySet<string>) => ReactNode;
}) {
  const nowPart = useNowPart();
  const itemSaves = useItemSaves();
  const agendaSaves = useAgendaSaves();
  const [, start] = useTransition();
  const [shownPlan, showPart] = useOptimistic(plan, (p, m: { id: string; part: DayPart | null }) => {
    const next = { ...p };
    if (m.part) next[m.id] = m.part;
    else delete next[m.id];
    return next;
  });
  const [order, showOrder] = useOptimistic(items, (cur, m: { id: string; ref: string }) => {
    const move = <T extends { id: string }>(list: T[]) => {
      const moved = list.find((i) => i.id === m.id);
      const rest = list.filter((i) => i.id !== m.id);
      const [side, anchor] = m.ref.split(":");
      const at = rest.findIndex((i) => i.id === anchor);
      if (!moved || at === -1) return list;
      const to = side === "after" ? at + 1 : at;
      return [...rest.slice(0, to), moved, ...rest.slice(to)];
    };
    // A step moves among its siblings, at any depth.
    const within = (gs: Group[]): Group[] =>
      gs.some((g) => g.id === m.id) ? move(gs) : gs.map((g) => ({ ...g, children: within(g.children) }));
    return within(cur);
  });
  // The row being dragged, and the band it's over while it's dragged.
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overPart, setOverPart] = useState<DayPart | null>(null);
  const justDraggedRef = useRef(false);
  const [portal, setPortal] = useState(false);
  const dndId = useId();
  const sensors = useSensors(
    useSensor(MouseSensor, MOUSE),
    useSensor(TouchSensor, TOUCH),
    useSensor(KeyboardSensor, KEYBOARD),
  );

  // Before the browser says what time it is, everything sits in the morning.
  const now = nowPart ?? "morning";
  // Every step, at any depth, with the item it's under.
  const under = (g: Group): Group[] => g.children.flatMap((c) => [c, ...under(c)]);
  const withParent = (g: Group): [string, Group][] => g.children.flatMap((c) => [[c.id, g], ...withParent(c)]);
  const parentOf = new Map(order.flatMap(withParent));
  const steps = order.flatMap(under);
  // A step under a step goes where that one goes: only a top-level item's
  // steps are put in parts of their own.
  const deep = (id: string) => {
    const parent = parentOf.get(id);
    return !!parent && parentOf.has(parent.id);
  };
  const topOf = (id: string): string => {
    const parent = parentOf.get(id);
    return parent ? topOf(parent.id) : id;
  };
  const doneAt = new Map([...order, ...steps].map((i) => [i.id, i.completedAt] as const));
  // The part an item is in as it's dragged, or, `resting`, where it sits. A
  // dragged step stays put until it's dropped, its band outlined: moving it
  // live would bring its parent's heading too, and the layout shifting under
  // the pointer would move it straight back.
  const partOf = (id: string, resting = false): DayPart => {
    const parent = parentOf.get(id);
    if (parent && deep(id)) return partOf(parent.id, resting);
    if (!resting && id === activeId && overPart && !parentOf.has(id)) return overPart;
    // Ticked off, it stays in the part it was in then: only what's left
    // moves on with the day. Once the browser knows the time, as for now.
    const done = nowPart && doneAt.get(id);
    if (done) return shownPart(shownPlan[id] ?? (parent && shownPlan[parent.id]), partOfDay(new Date(done)));
    return parent && !shownPlan[id] ? partOf(parent.id, resting) : shownPart(shownPlan[id], now);
  };
  const heads = (part: DayPart) => order.filter((g) => partOf(g.id) === part);
  const inPart = (part: DayPart): Entry[] =>
    order.flatMap((g): Entry[] => {
      // Its steps in this part show here; its checklist still counts them all.
      const shown = new Set(under(g).filter((c) => partOf(c.id) === part).map((c) => c.id));
      if (partOf(g.id) === part) {
        // A heading with none of its steps here has nothing to head.
        return isContextParent(g) && shown.size === 0 && g.children.length > 0 ? [] : [{ group: g, head: true, shown }];
      }
      return shown.size > 0 ? [{ group: { ...asContextParent(g, g.children), children: g.children }, head: false, shown }] : [];
    });
  const partFor = (id: string | number | undefined): DayPart | null => {
    if (id === undefined) return null;
    const head = DAY_PARTS.find((p) => partId(p) === id);
    return head ?? (order.some((i) => i.id === id) || parentOf.has(String(id)) ? partOf(String(id)) : null);
  };
  const find = (id: string | number) => order.find((i) => i.id === id) ?? steps.find((c) => c.id === id);
  const title = (id: string | number) => find(id)?.title ?? "item";
  const announce = (overId: string | number | undefined) => {
    const part = partFor(overId);
    return part ? `is in the ${part}` : "can't go here";
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up “${title(active.id)}”.`,
    onDragOver: ({ active, over }) => `“${title(active.id)}” ${announce(over?.id)}.`,
    onDragEnd: ({ active, over }) => `Dropped. “${title(active.id)}” ${announce(over?.id)}.`,
    onDragCancel: ({ active }) => `Put “${title(active.id)}” back.`,
  };

  function onDragOver({ over }: DragOverEvent) {
    const part = partFor(over?.id);
    if (!part || !activeId || deep(activeId)) return;
    if (parentOf.has(activeId)) setOverPart(part);
    else if (part !== partOf(activeId)) setOverPart(part);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const id = String(active.id);
    const part = parentOf.has(id) ? (overPart ?? partOf(id)) : partOf(id);
    setActiveId(null);
    setOverPart(null);
    justDraggedRef.current = true;
    const parent = parentOf.get(id);
    if (parent && over) return dropStep(id, parent, part, String(over.id));
    const moved = order.find((i) => i.id === id);
    if (!moved || !over) return;
    // Its place in the band it's dropped in: where the row it's over is, or
    // the item heading the step it's over.
    const band = heads(part);
    const from = band.findIndex((i) => i.id === id);
    const to = band.findIndex((i) => i.id === topOf(String(over.id)));
    const placed = to === -1 || from === -1 ? band : arrayMove(band, from, to);
    const k = placed.findIndex((i) => i.id === id);
    const ref =
      k > 0 ? `after:${placed[k - 1].id}` : placed[1] ? `before:${placed[1].id}` : null;
    // A ref that leaves it where it is in the order changes nothing.
    const rest = order.filter((i) => i.id !== id).map((i) => i.id);
    const was = order.findIndex((i) => i.id === id);
    const unchanged =
      !ref ||
      (ref.startsWith("after:") ? rest.indexOf(ref.slice(6)) === was - 1 : rest.indexOf(ref.slice(7)) === was);
    // Reordered within the band it was in, its plan stays as it is: a
    // repeating item keeps the part it comes round in.
    const partChanged = part !== partOf(id, true);
    // In the part it is now with nothing chosen is where it'd be anyway.
    // A ticked-off item keeps the part it's dropped in: with none, it'd go
    // back to the part it was ticked off in.
    const newPart = part === now && !moved.completedAt ? null : part;
    if (unchanged && !partChanged) return;
    save(id, moved.title, part, partChanged ? newPart : undefined, unchanged ? null : ref);
  }

  // A step dropped: into another part, its own from then on, or back with
  // its parent, which it then follows again; dropped on a sibling, it
  // reorders among them. Anywhere else, only its part changes.
  function dropStep(id: string, parent: Group, part: DayPart, overId: string) {
    const step = parent.children.find((c) => c.id === id);
    if (!step) return;
    const withParent = partOf(parent.id);
    // Dropped in its parent's part, it follows its parent again: any part of
    // its own goes, even one that's passed or the same as its parent's.
    const newPart = part === withParent && !step.completedAt ? null : part;
    const partChanged = (shownPlan[id] ?? null) !== newPart;
    let ref: string | null = null;
    const sibs = parent.children.filter((c) => partOf(c.id) === part).map((c) => c.id);
    const from = sibs.indexOf(id);
    const to = sibs.indexOf(overId);
    if (from !== -1 && to !== -1 && from !== to) {
      const placed = arrayMove(sibs, from, to);
      const k = placed.indexOf(id);
      ref = k > 0 ? `after:${placed[k - 1]}` : `before:${placed[1]}`;
    }
    if (!ref && !partChanged) return;
    save(id, step.title, part, partChanged ? newPart : undefined, ref);
  }

  /** Saves a drop: its part when given (null clears it), its place when there's a ref. */
  function save(id: string, name: string, part: DayPart, newPart: DayPart | null | undefined, ref: string | null) {
    const partChanged = newPart !== undefined;
    navigator.vibrate?.(15);
    start(async () => {
      if (partChanged) showPart({ id, part: newPart });
      if (ref) showOrder({ id, ref });
      await Promise.all([
        partChanged && runAction(agendaSaves.setDayPart(id, newPart), `move “${name}” to the ${part}`),
        ref && runAction(itemSaves.reorderItem(id, ref), `move “${name}”`),
      ]);
    });
  }

  const lifted = activeId ? find(activeId) : undefined;
  const active: Group | undefined =
    lifted && ("children" in lifted ? (lifted as Group) : { ...(lifted as BoardItem), children: [] });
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
            "To move an item, press Space. Use the up and down arrows to move it, into another part of the day too, then press Space to drop it, or Escape to cancel.",
        },
      }}
      onDragStart={({ active, activatorEvent }) => {
        setPortal(true);
        setActiveId(String(active.id));
        if (!(activatorEvent instanceof KeyboardEvent)) navigator.vibrate?.(10);
      }}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setOverPart(null);
        justDraggedRef.current = true;
      }}
    >
      <TimelineSteps value={justDraggedRef}>
      <div className="space-y-2">
        {DAY_PARTS.map((part) => (
          <Band
            key={part}
            part={part}
            target={!!activeId && parentOf.has(activeId) && overPart === part && part !== partOf(activeId)}
            isNow={nowPart === part} past={DAY_PARTS.indexOf(part) < DAY_PARTS.indexOf(now)} entries={inPart(part)}>
            {({ group, head, shown }) =>
              head ? (
                <SortableStep key={group.id} id={group.id} disabled={false} justDraggedRef={justDraggedRef}>
                  {(drag) => row(group, drag, false, shown)}
                </SortableStep>
              ) : (
                // Its parent heads its steps here; the parent itself is in another part.
                <div key={`${group.id}:${part}`}>{row(group, undefined, false, shown)}</div>
              )
            }
          </Band>
        ))}
      </div>
      </TimelineSteps>
      {portal &&
        createPortal(
          <DragOverlay dropAnimation={dropAnimation}>
            {active && (
              <div className="cursor-grabbing rounded-lg **:cursor-grabbing! bg-white shadow-xl transition-[scale,box-shadow] duration-200 ease-out in-[.dnd-dropping]:scale-100! in-[.dnd-dropping]:shadow-none motion-safe:scale-[1.03] motion-safe:animate-[lift_150ms_ease-out] dark:bg-neutral-900">
                {row(active, undefined, true)}
              </div>
            )}
          </DragOverlay>,
          document.body,
        )}
    </DndContext>
  );
}

/** One part of the day: its heading, and its items as a sortable list; empty, a place to drop. */
function Band({
  part,
  target,
  isNow,
  past,
  entries,
  children,
}: {
  part: DayPart;
  /** Where the step being dragged will go. */
  target: boolean;
  isNow: boolean;
  past: boolean;
  entries: Entry[];
  children: (entry: Entry) => ReactNode;
}) {
  const items = entries.filter((e) => e.head).map((e) => e.group);
  const { setNodeRef, isOver } = useDroppable({ id: partId(part), disabled: items.length > 0 || past });
  // A part gone by stays empty: what's left moves on with the day.
  const bare = entries.length === 0 && past;
  const Icon = ICON[part];
  return (
    <section
      ref={setNodeRef}
      aria-label={NAME[part]}
      data-part={part}
      data-now={isNow || undefined}
      data-target={target || undefined}
      className={`${bare ? "pb-0.5" : "pb-1.5"} ${BAND[part]} rounded-xl bg-[color-mix(in_oklab,var(--hue)_7%,transparent)] px-1.5 data-now:bg-[color-mix(in_oklab,var(--hue)_20%,transparent)] data-now:ring-1 data-now:ring-[color-mix(in_oklab,var(--hue)_60%,transparent)] data-now:ring-inset data-target:ring-2 data-target:ring-[color-mix(in_oklab,var(--hue)_80%,black)] data-target:ring-inset dark:data-target:ring-(--hue)`}
    >
      {/* Inset like a row (1px border + p-2) with the icon the checkbox's size, so the icon centres on the
          checkboxes below and the name lines up with the item titles. */}
      <h3 className="flex items-center gap-2 px-[9px] pt-2 pb-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-200">
        <span className="flex items-center gap-2">
          <Icon
            aria-hidden
            className="size-4 text-[color-mix(in_oklab,var(--hue)_65%,black)] dark:text-(--hue)"
          />
          {NAME[part]}
        </span>
        {isNow && <span className="sr-only">(now)</span>}
      </h3>
      {/* An empty part is a slot the size of a row, inset like one, so the band stays balanced. */}
      {entries.length === 0 && !past && (
        <p
          data-over={isOver || undefined}
          className="flex min-h-11 items-center rounded-lg border border-dashed border-[color-mix(in_oklab,var(--hue)_45%,transparent)] px-3 text-xs text-neutral-500 italic transition-colors data-over:border-solid data-over:bg-white/70 dark:text-neutral-400 dark:data-over:bg-neutral-900/50"
        >
          Drag items here for the {part}
        </p>
      )}
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-1.5">{entries.map(children)}</div>
      </SortableContext>
    </section>
  );
}
