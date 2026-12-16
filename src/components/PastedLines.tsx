"use client";

import { CornerDownLeft, X } from "lucide-react";
import type { AssigneeView } from "@/core/members";
import { cn } from "@/lib/utils";
import { PART_TONE, readLine } from "./TitleField";

/**
 * A list pasted into a checklist's line, waiting to be added: one dashed
 * box, as a line being typed is, with a line for each, so it's clear none
 * is added yet. Enter, on its Add button, adds them all; Escape or Cancel
 * drops them, and a line's ✕ drops that one. Its Add button takes focus as
 * it shows, so Enter adds them at once.
 */
export function PastedLines({
  lines,
  people,
  labels,
  onAdd,
  onRemove,
  onCancel,
  disabled,
}: {
  lines: string[];
  /** Who an @handle can assign: the list's editors. */
  people: AssigneeView[];
  /** The list's labels, for a #word to set. */
  labels: string[];
  onAdd: () => void;
  onRemove: (index: number) => void;
  onCancel: () => void;
  disabled: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={`${lines.length} pasted sub-items, not added yet`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          // Drops the paste, not the dialog.
          e.preventDefault();
          e.stopPropagation();
          if (!disabled) onCancel();
        }
      }}
      className="flex flex-col gap-0.5 rounded-md border border-dashed border-neutral-300 bg-neutral-50 py-px pr-px pl-[3px] dark:border-neutral-600 dark:bg-neutral-800/50"
    >
      {lines.map((text, i) => (
        <div key={i} className="flex items-center gap-2 py-0.5 touch:py-1">
          {/* The circle the line will have, fainter: a stand-in, not a control. */}
          <span
            aria-hidden
            className="size-4 shrink-0 rounded-full border-[1.5px] border-neutral-200 dark:border-neutral-700"
          />
          <span className="min-w-0 flex-1 truncate text-base leading-6 text-neutral-600 md:text-sm dark:text-neutral-300">
            <Tinted text={text} people={people} labels={labels} />
          </span>
          <button
            type="button"
            onClick={() => {
              if (!disabled) onRemove(i);
            }}
            aria-disabled={disabled || undefined}
            aria-label={`Don’t add ${text}`}
            className="flex size-6 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-200/70 hover:text-neutral-600 touch:size-8 dark:hover:bg-neutral-700 dark:hover:text-neutral-300"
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
          className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[6px] bg-background px-2 text-xs font-medium text-foreground ring-1 ring-border outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-neutral-400 aria-disabled:opacity-50 touch:h-8"
        >
          Add {lines.length}
          <CornerDownLeft aria-hidden className="size-3 touch:hidden" />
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
