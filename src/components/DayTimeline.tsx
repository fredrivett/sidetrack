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
import { DAY_PARTS, type DayPart, PART_STARTS, partOfDay, shownPart } from "@/lib/dayParts";
import { useAgendaSaves } from "./agenda-saves";
import { MOUSE, TOUCH } from "./BoardDrag";
import { useItemSaves } from "./item-saves";
import { dropAnimation, KEYBOARD, lockToColumn, SortableStep } from "./ItemList";
import type { RowDrag } from "./ItemRow";
import { runAction } from "./run-action";

type Group = BoardItem & { children: BoardItem[] };

const NAME: Record<DayPart, string> = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };
const ICON: Record<DayPart, LucideIcon> = { morning: Sunrise, afternoon: Sun, evening: Moon };
const ENDS: Record<DayPart, number> = { morning: PART_STARTS.afternoon, afternoon: PART_STARTS.evening, evening: 4 };
const hour = (h: number) => `${h}:00`;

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
 * below when it's first in its part. Each band is its own sortable list; a
 * dragged row moves into the band it's over as it goes. Both saves are
 * optimistic, rolled back with a toast if they fail.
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
  /** An item's row, with its drag wiring, or none for the lifted copy. */
  row: (item: Group, drag: RowDrag | undefined) => ReactNode;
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
    const moved = cur.find((i) => i.id === m.id);
    const rest = cur.filter((i) => i.id !== m.id);
    const [side, anchor] = m.ref.split(":");
    const at = rest.findIndex((i) => i.id === anchor);
    if (!moved || at === -1) return cur;
    const to = side === "after" ? at + 1 : at;
    return [...rest.slice(0, to), moved, ...rest.slice(to)];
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
  const partOf = (id: string) =>
    id === activeId && overPart ? overPart : shownPart(shownPlan[id], now);
  const inPart = (part: DayPart) => order.filter((i) => partOf(i.id) === part);
  const partFor = (id: string | number | undefined): DayPart | null => {
    if (id === undefined) return null;
    const head = DAY_PARTS.find((p) => partId(p) === id);
    return head ?? (order.some((i) => i.id === id) ? partOf(String(id)) : null);
  };
  const title = (id: string | number) => order.find((i) => i.id === id)?.title ?? "item";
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
    if (part && activeId && part !== partOf(activeId)) setOverPart(part);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const id = String(active.id);
    const part = partOf(id);
    setActiveId(null);
    setOverPart(null);
    justDraggedRef.current = true;
    const moved = order.find((i) => i.id === id);
    if (!moved || !over) return;
    // Its place in the band it's dropped in: where the row it's over is.
    const band = inPart(part);
    const from = band.findIndex((i) => i.id === id);
    const to = band.findIndex((i) => i.id === over.id);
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
    // In the part it is now with nothing chosen is where it'd be anyway.
    const newPart = part === now ? null : part;
    const partChanged = (shownPlan[id] ?? null) !== newPart;
    if (unchanged && !partChanged) return;
    navigator.vibrate?.(15);
    start(async () => {
      if (partChanged) showPart({ id, part: newPart });
      if (!unchanged && ref) showOrder({ id, ref });
      await Promise.all([
        partChanged && runAction(agendaSaves.setDayPart(id, newPart), `move “${moved.title}” to the ${part}`),
        !unchanged && ref && runAction(itemSaves.reorderItem(id, ref), `move “${moved.title}”`),
      ]);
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
      <div className="space-y-2">
        {DAY_PARTS.map((part) => (
          <Band key={part} part={part} isNow={nowPart === part} past={DAY_PARTS.indexOf(part) < DAY_PARTS.indexOf(now)} items={inPart(part)}>
            {(item) => (
              <SortableStep key={item.id} id={item.id} disabled={false} justDraggedRef={justDraggedRef}>
                {(drag) => row(item, drag)}
              </SortableStep>
            )}
          </Band>
        ))}
      </div>
      {portal &&
        createPortal(
          <DragOverlay dropAnimation={dropAnimation}>
            {active && (
              <div className="cursor-grabbing rounded-lg **:cursor-grabbing! bg-white shadow-xl transition-[scale,box-shadow] duration-200 ease-out in-[.dnd-dropping]:scale-100! in-[.dnd-dropping]:shadow-none motion-safe:scale-[1.03] motion-safe:animate-[lift_150ms_ease-out] dark:bg-neutral-900">
                {row(active, undefined)}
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
  isNow,
  past,
  items,
  children,
}: {
  part: DayPart;
  isNow: boolean;
  past: boolean;
  items: Group[];
  children: (item: Group) => ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: partId(part), disabled: items.length > 0 });
  // A part gone by stays empty: what's left moves on with the day.
  const bare = items.length === 0 && past;
  const Icon = ICON[part];
  return (
    <section
      ref={setNodeRef}
      aria-label={NAME[part]}
      data-part={part}
      data-now={isNow || undefined}
      className={`${bare ? "pb-0.5" : "pb-1.5"} ${BAND[part]} rounded-xl bg-[color-mix(in_oklab,var(--hue)_7%,transparent)] px-1.5 data-now:bg-[color-mix(in_oklab,var(--hue)_20%,transparent)] data-now:ring-1 data-now:ring-[color-mix(in_oklab,var(--hue)_60%,transparent)] data-now:ring-inset`}
    >
      <h3 className="flex items-center gap-2 px-1 pt-2 pb-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200">
        <span className="flex items-center gap-1.5">
          <Icon
            aria-hidden
            className="size-3.5 text-[color-mix(in_oklab,var(--hue)_65%,black)] dark:text-(--hue)"
          />
          {NAME[part]}
        </span>
        <span className="font-normal tabular-nums text-neutral-500 dark:text-neutral-400">
          {hour(PART_STARTS[part])}–{hour(ENDS[part])}
        </span>
        {isNow && <span className="sr-only">(now)</span>}
      </h3>
      {/* An empty part is a slot the size of a row, inset like one, so the band stays balanced. */}
      {items.length === 0 && !past && (
        <p
          data-over={isOver || undefined}
          className="flex min-h-11 items-center rounded-lg border border-dashed border-[color-mix(in_oklab,var(--hue)_45%,transparent)] px-3 text-xs text-neutral-500 italic transition-colors data-over:border-solid data-over:bg-white/70 dark:text-neutral-400 dark:data-over:bg-neutral-900/50"
        >
          Drag items here for the {part}
        </p>
      )}
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-1.5">{items.map(children)}</div>
      </SortableContext>
    </section>
  );
}
