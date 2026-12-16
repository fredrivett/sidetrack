"use client";

import { CornerDownLeft, X } from "lucide-react";
import { useCallback, useRef } from "react";
import { flushSync } from "react-dom";
import type { AssigneeView } from "@/core/members";
import type { PastedLine } from "@/lib/pasteLines";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadingEllipsis } from "@/components/ui/loading-ellipsis";
import { PART_TONE, readLine } from "./TitleField";
import { useStoredState } from "./use-stored-state";

/** A line of a pasted list, its id kept through removing the others, and
 * whether it's ticked off (missing in a paste kept from before ticks). */
export type Pasted = { id: string; text: string; done?: boolean };

const NONE: Pasted[] = [];

/**
 * The pasted list waiting in a checklist's box, kept under `key` (a
 * `draft:` key) as drafts are: through a reload, and dropped after a week
 * untouched (`at`, read by claimDrafts) or on signing out.
 */
export function usePasted(key: string) {
  const [stored, setStored] = useStoredState<{ lines: Pasted[]; at: number } | null>(key, null);
  const lines = stored?.lines ?? NONE;
  const update = useCallback(
    (next: (cur: Pasted[]) => Pasted[]) =>
      setStored((cur) => {
        const lines = next(cur?.lines ?? NONE);
        return lines.length ? { lines, at: Date.now() } : null;
      }),
    [setStored],
  );
  return {
    lines,
    add: (added: PastedLine[]) =>
      update((cur) => [...cur, ...added.map((l) => ({ id: Math.random().toString(36).slice(2, 10), ...l }))]),
    remove: (id: string) => update((cur) => cur.filter((l) => l.id !== id)),
    tick: (id: string, done: boolean) => update((cur) => cur.map((l) => (l.id === id ? { ...l, done } : l))),
    clear: () => setStored(null),
  };
}

/**
 * A list pasted into a checklist's line, waiting to be added: one dashed
 * box, as a line being typed is, with a line for each, so it's clear none
 * is added yet. Each can be ticked off first, to add it done, as a pasted
 * "[x]" or "✅" line comes ticked. Enter, on its Add button, adds them all;
 * Escape or Cancel drops them, and a line's ✕ drops that one. Its Add button takes focus as
 * it shows, so Enter adds them at once. While they save (`adding`) the box
 * stays as it is, its lines faded and its Add reading "Adding...", so
 * nothing on screen moves or changes size.
 */
export function PastedLines({
  lines,
  people,
  labels,
  onAdd,
  onRemove,
  onTick,
  onCancel,
  disabled: held,
  adding = false,
}: {
  lines: Pasted[];
  /** Who an @handle can assign: the list's editors. */
  people: AssigneeView[];
  /** The list's labels, for a #word to set. */
  labels: string[];
  onAdd: () => void;
  /** Drops a line; the box closes itself once the last one's gone. */
  onRemove: (id: string) => void;
  onTick: (id: string, done: boolean) => void;
  onCancel: () => void;
  disabled: boolean;
  /** Its lines are saving: held, as `disabled`, and shown so. */
  adding?: boolean;
}) {
  const disabled = held || adding;
  const group = useRef<HTMLDivElement>(null);
  function remove(i: number) {
    if (disabled) return;
    const { id } = lines[i];
    if (lines.length === 1) return onRemove(id);
    // Its ✕ goes with it: focus moves to the next line's, or the one above
    // for the last, so the keyboard stays in the box.
    const next = lines[i + 1] ?? lines[i - 1];
    flushSync(() => onRemove(id));
    group.current?.querySelector<HTMLElement>(`[data-line-id="${next.id}"] [data-remove]`)?.focus();
  }
  return (
    <div
      ref={group}
      role="group"
      aria-label={`${lines.length} pasted sub-items, not added yet`}
      aria-busy={adding || undefined}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          // Drops the paste, not the dialog.
          e.preventDefault();
          e.stopPropagation();
          if (!disabled) onCancel();
        }
      }}
      // Its lines sit exactly where they'll be once added, so Add moves
      // none of them: 28px rows (36px on touch) 4px apart, the first in the
      // slot the first added line takes, and its Add row in the input's,
      // so the dialog keeps its height too. The box reaches 4px past those
      // above and below, into the gaps. What shows sits 9 to 10px from its
      // border all round: a circle 9px from the top (3px, plus 6px in its
      // row) and from the left, so the box reaches 6px past the checklist
      // there; the ✕'s glyph 10px from the right (5px, plus 5px in its
      // button), and the Add button, a box itself, 5px from right and bottom.
      className="-my-1 -mr-[2px] -ml-[6px] flex flex-col gap-1 rounded-md border border-dashed border-neutral-300 bg-neutral-50 py-[3px] pr-[5px] pl-[9px] dark:border-neutral-600 dark:bg-neutral-800/50"
    >
      {lines.map(({ id, text, done = false }, i) => (
        <div
          key={id}
          data-line-id={id}
          className={cn(
            "flex items-start gap-2 py-0.5 transition-opacity touch:py-1.5",
            adding && "opacity-50",
          )}
        >
          {/* Its circle, ticked off as an added line's is. It and the ✕ sit
              level with a wrapped line's first line (24px):
              the circle 4px down, the ✕ (32px on touch) 4px up and down, the
              row's touch padding 6px to keep an added line's 36px. */}
          <Checkbox
            checked={done}
            onCheckedChange={(next) => onTick(id, next)}
            readOnly={disabled}
            aria-label={`${done ? "Uncomplete" : "Complete"} ${text}`}
            className="mt-1"
          />
          {/* Wrapped, not cut short: each line can be read before it's added. */}
          <span
            className={cn(
              "min-w-0 flex-1 break-words text-base leading-6 text-neutral-600 md:text-sm dark:text-neutral-300",
              done && "text-neutral-400 line-through dark:text-neutral-500",
            )}
          >
            <Tinted text={text} people={people} labels={labels} />
          </span>
          <button
            type="button"
            data-remove
            onClick={() => remove(i)}
            aria-disabled={disabled || undefined}
            aria-label={`Don’t add ${text}`}
            className="flex size-6 shrink-0 items-center touch:-my-1 justify-center rounded-md text-neutral-400 hover:bg-neutral-200/70 hover:text-neutral-600 touch:size-8 dark:hover:bg-neutral-700 dark:hover:text-neutral-300"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      <div className="flex items-center justify-end gap-1.5 py-0.5">
        <button
          type="button"
          onClick={() => {
            if (!disabled) onCancel();
          }}
          aria-disabled={disabled || undefined}
          className="inline-flex h-6 shrink-0 items-center rounded-[6px] px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground touch:h-8"
        >
          Cancel
        </button>
        <button
          type="button"
          autoFocus
          onClick={() => {
            if (!disabled) onAdd();
          }}
          aria-disabled={disabled || undefined}
          className={cn(
            "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[6px] bg-background px-2 text-xs font-medium text-foreground ring-1 ring-border outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-neutral-400 touch:h-8",
            // Held by the dialog it's in, it dims; saving, it says so instead.
            !adding && "aria-disabled:opacity-50",
          )}
        >
          {/* The same live region either way, so screen readers announce
              "Adding..." on the button that keeps focus. */}
          <span aria-live="polite" className="inline-flex items-center gap-1.5">
            {adding ? (
              // One span, so the row's gap doesn't split the dots off.
              <span>
                Adding
                <LoadingEllipsis />
              </span>
            ) : (
              <>
                Add {lines.length}
                <CornerDownLeft aria-hidden className="size-3 touch:hidden" />
              </>
            )}
          </span>
        </button>
      </div>
    </div>
  );
}

/** A line as pasted, the parts that set a field tinted as they are while typed. */
function Tinted({ text, people, labels }: { text: string; people: AssigneeView[]; labels: string[] }) {
  const parts = readLine(text, people, labels).parts.filter((p) => p.field !== "filler");
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const p of parts) {
    out.push(text.slice(at, p.start));
    out.push(
      <span key={p.start} className={cn("rounded-sm", PART_TONE[p.field].text)}>
        {text.slice(p.start, p.end)}
      </span>,
    );
    at = p.end;
  }
  out.push(text.slice(at));
  return <>{out}</>;
}
