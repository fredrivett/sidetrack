"use client";

import { CalendarArrowUp, Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import type { AiReadResult } from "@/app/api/ai/reads";
import { addDays, type Due, sameDue, spanDates } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { aiRead } from "./ai-read";
import { DueCalendar } from "./DueDatePicker";
import { QUICK_DUE_ICONS } from "./ItemRow";
import { useItemSaves } from "./item-saves";
import { runAction } from "./run-action";

type Found = NonNullable<AiReadResult<"whatsLeft">>;

// Not newDays.ts's dayName: that module holds the model call, kept off the client.
const weekdayOf = (day: string, style: "long" | "short") =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: style, timeZone: "UTC" });

/**
 * What's left of the day as it's closed, one item at a time: each with the
 * day Claude (or the rules) suggests and why, to move it there, pick
 * another day of the week ahead or any date at all ("next weekend", 3 Jan),
 * or leave it. Each move is the item's own
 * due-date change, saved there and then and held until it lands, so
 * closing the day never waits on them. Asked for once `ask` is first true.
 */
export function WhatsLeft({ today, ask }: { today: string; ask: boolean }) {
  const saves = useItemSaves();
  // Undefined until asked and answered; null when there's nothing to show.
  const [found, setFound] = useState<Found | null | undefined>(undefined);
  const [asked, setAsked] = useState(false);
  if (ask && !asked) setAsked(true);
  const [step, setStep] = useState(0);
  const [moved, setMoved] = useState<Due[]>([]);
  const [picking, setPicking] = useState(false);
  const [saving, start] = useTransition();
  // Where focus goes when the buttons it was on go: a picked day, or the last step.
  const group = useRef<HTMLDivElement>(null);

  // A suggestion: one that can't be had leaves the step out.
  useEffect(() => {
    if (!asked) return;
    const stop = new AbortController();
    aiRead("whatsLeft", {}, stop.signal).then(setFound, () => setFound(null));
    return () => stop.abort();
  }, [asked]);

  if (!asked || found === null || found?.items.length === 0) return null;
  // A quick span or a day of the week ahead by its name; any other by its dates.
  const nameOf = (due: Due) => {
    const { dueFrom, dueDate } = due;
    const span = found?.spans.find((s) => sameDue(s, due));
    if (span) return span.label.toLowerCase();
    if (dueFrom || !found?.ahead.some((d) => d.day === dueDate)) return spanDates(dueFrom ?? dueDate, dueDate, today);
    return dueDate === addDays(today, 1) ? "tomorrow" : weekdayOf(dueDate, "long");
  };
  const onDay = (day: string): Due => ({ dueFrom: null, dueDate: day });

  const heading = (aside: string) => (
    <div className="mt-3 flex items-baseline gap-2 border-t border-stone-200 pt-2.5 text-sm dark:border-stone-700">
      <span className="shrink-0 text-neutral-800 dark:text-neutral-200">What&apos;s left</span>
      <span aria-live="polite" className="text-xs text-neutral-500 tabular-nums dark:text-neutral-400">
        {aside}
      </span>
    </div>
  );

  if (found === undefined) {
    return (
      <div role="group" aria-label="What's left" aria-busy>
        {heading("Finding new days…")}
        <div className="mt-2 h-24 animate-pulse rounded-lg bg-white motion-reduce:animate-none dark:bg-neutral-950" />
      </div>
    );
  }

  const { items, ahead, spans } = found;
  const startOf = (due: Due) => due.dueFrom ?? due.dueDate;
  if (step >= items.length) {
    // Soonest first, so "2 to Monday, 1 to 3 Jan".
    const by = new Map<string, number>();
    for (const due of moved.toSorted((a, b) => startOf(a).localeCompare(startOf(b)))) {
      by.set(nameOf(due), (by.get(nameOf(due)) ?? 0) + 1);
    }
    const parts = [...by].map(([name, count]) => `${count} to ${name}`);
    return (
      <div ref={group} tabIndex={-1} role="group" aria-label="What's left" className="outline-none">
        {heading(parts.length ? `Moved ${parts.join(", ")}` : "Nothing moved")}
      </div>
    );
  }

  const item = items[step];
  const next = (due: Due | null) => {
    if (saving) return;
    const refocus = picking || step === items.length - 1;
    const advance = () => {
      setPicking(false);
      setStep((s) => s + 1);
      if (refocus) group.current?.focus();
    };
    if (due === null) {
      advance();
      return;
    }
    start(async () => {
      const done = await runAction(
        saves.updateItem(item.id, due),
        `move “${item.title}” to ${nameOf(due)}`,
      );
      if (!done) return;
      setMoved((m) => [...m, due]);
      advance();
    });
  };
  // How full each chip is counts what this has moved there already: a span,
  // what's moved into it from tomorrow on, on a day or as a span within it.
  const within = (due: Due, span: Due) =>
    span.dueFrom
      ? startOf(due) >= span.dueFrom && due.dueDate <= span.dueDate && due.dueDate > today
      : sameDue(due, span);
  // The day chips and the spans the other date pickers offer, by the day
  // each starts, a span before the day it starts on: This week, Fri, This
  // weekend, Sat… The day chips already have tomorrow, so no Today or Tomorrow.
  const chips = [
    ...spans.map((s) => ({
      due: s as Due,
      name: s.label,
      short: s.label,
      open: s.open,
      // As in the item menu's due dates.
      Icon: QUICK_DUE_ICONS[s.label],
    })),
    ...ahead.map((d) => ({
      due: onDay(d.day),
      name: weekdayOf(d.day, "long"),
      short: weekdayOf(d.day, "short"),
      open: d.open,
      Icon: null,
    })),
  ]
    .map((chip) => ({ ...chip, load: chip.open + moved.filter((m) => within(m, chip.due)).length }))
    .sort(
      (a, b) =>
        startOf(a.due).localeCompare(startOf(b.due)) || Number(!a.due.dueFrom) - Number(!b.due.dueFrom),
    );

  return (
    <div ref={group} tabIndex={-1} role="group" aria-label="What's left" className="outline-none">
      {heading(`${step + 1} of ${items.length}`)}
      <div
        aria-busy={saving || undefined}
        // Every icon in it in the counts' grey, Pick date's too, so they don't outweigh the words.
        className={`mt-2 rounded-lg bg-white p-2.5 transition-opacity dark:bg-neutral-950 [&_svg]:text-neutral-400 dark:[&_svg]:text-neutral-500 ${saving ? "opacity-60" : ""}`}
      >
        <p className="truncate text-sm text-neutral-900 dark:text-neutral-100">{item.title}</p>
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
          {item.context} · {item.why}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="outline"
            onClick={() => next(onDay(item.day))}
            aria-disabled={saving || undefined}
            className="aria-disabled:pointer-events-none"
          >
            <Check aria-hidden />
            Move to {nameOf(onDay(item.day))}
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => !saving && setPicking(!picking)}
            aria-expanded={picking}
            aria-disabled={saving || undefined}
            className="aria-disabled:pointer-events-none"
          >
            <CalendarArrowUp aria-hidden />
            Another day
            {/* It folds the days open below, as Close the day's header does. */}
            <ChevronDown
              aria-hidden
              className={`transition-transform duration-300 ease-out motion-reduce:transition-none ${picking ? "rotate-180" : ""}`}
            />
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => next(null)}
            aria-disabled={saving || undefined}
            className="text-neutral-500 aria-disabled:pointer-events-none dark:text-neutral-400"
          >
            Leave it
          </Button>
        </div>
        {picking && (
          // On a tint of its own, so it reads as Another day's, its corners
          // the chips' (button xs) plus its padding, so they run parallel.
          <div
            role="group"
            aria-label="Move it to"
            className="mt-2 flex flex-wrap gap-1.5 rounded-[calc(min(var(--radius-md),10px)_+_0.375rem)] bg-neutral-100 p-1.5 dark:bg-neutral-900"
          >
            {chips.map(({ due, name, short, load, Icon }) => (
              <Button
                key={name}
                size="xs"
                variant="outline"
                onClick={() => next(due)}
                aria-label={`${name}, ${load} already`}
                aria-disabled={saving || undefined}
                className="aria-disabled:pointer-events-none"
              >
                {Icon && <Icon aria-hidden />}
                {short}
                <span className="text-neutral-400 tabular-nums dark:text-neutral-500">{load}</span>
              </Button>
            ))}
            {/* Any other day, or a span typed as "next weekend". */}
            <DueCalendar due={null} today={today} disabled={false} held={saving} onChange={next} />
          </div>
        )}
      </div>
    </div>
  );
}
