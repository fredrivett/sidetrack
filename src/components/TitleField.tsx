"use client";

import { CornerDownLeft } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { AssigneeView } from "@/core/members";
import {
  cutTitle,
  type PlacedPart,
  placeParts,
  ruleParts,
  type TitleField as Field,
  type TitlePart,
} from "@/lib/titleParts";
import { type PastedLine, pasteLines } from "@/lib/pasteLines";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadingEllipsis } from "@/components/ui/loading-ellipsis";
import { Struck } from "./Struck";
import { assigneeName } from "./UserAvatar";

/**
 * The colour of each field a title part sets, shared by its words in the
 * title and the chip it fills, so it's clear which words set which field.
 * `dot` marks the part in the panel under the title, and `gap` is the tint
 * as a colour, for the band around a struck word's line.
 */
export const PART_TONE: Record<Field, { text: string; dot: string; gap: string; chip: string }> = {
  due: {
    text: "bg-blue-500/15",
    dot: "bg-blue-500",
    gap: "[--strike-gap:color-mix(in_oklab,var(--color-blue-500)_15%,var(--color-popover))]",
    chip: "border-transparent bg-blue-500/12 [&_svg]:text-blue-600 dark:[&_svg]:text-blue-400",
  },
  repeat: {
    text: "bg-violet-500/15",
    dot: "bg-violet-500",
    gap: "[--strike-gap:color-mix(in_oklab,var(--color-violet-500)_15%,var(--color-popover))]",
    chip: "border-transparent bg-violet-500/12 [&_svg]:text-violet-600 dark:[&_svg]:text-violet-400",
  },
  who: {
    text: "bg-emerald-500/15",
    dot: "bg-emerald-500",
    gap: "[--strike-gap:color-mix(in_oklab,var(--color-emerald-500)_15%,var(--color-popover))]",
    chip: "border-transparent bg-emerald-500/12 [&_svg]:text-emerald-600 dark:[&_svg]:text-emerald-400",
  },
  label: {
    text: "bg-amber-500/15",
    dot: "bg-amber-500",
    gap: "[--strike-gap:color-mix(in_oklab,var(--color-amber-500)_15%,var(--color-popover))]",
    chip: "border-transparent bg-amber-500/12 [&_svg]:text-amber-600 dark:[&_svg]:text-amber-400",
  },
  list: {
    text: "bg-sky-500/15",
    dot: "bg-sky-500",
    gap: "[--strike-gap:color-mix(in_oklab,var(--color-sky-500)_15%,var(--color-popover))]",
    chip: "border-transparent bg-sky-500/12 [&_svg]:text-sky-600 dark:[&_svg]:text-sky-400",
  },
  filler: { text: "", dot: "bg-neutral-400", gap: "", chip: "" },
};

const FIELD_NAME: Record<Field, string> = {
  due: "due date",
  repeat: "repeat",
  who: "assignee",
  label: "label",
  list: "list",
  filler: "",
};

/**
 * A title part as New item uses it: `out` when it's taken out of the title,
 * `stays` when it sets its field and stays, `clash` when it disagrees with a
 * field already picked (which wins, so its words stay), and the value it
 * sets as the chip shows it.
 */
export type ShownPart = PlacedPart & {
  shown: "out" | "stays" | "clash";
  /** Kept in the title by the user. */
  kept: boolean;
  value: string;
};

/**
 * A checklist line as typed, read by the rules alone, without Jev: an
 * @handle of someone who can edit the list assigns them, a #word labels it,
 * and filler such as "Remind me to" goes. Both checklists, New item's and
 * the item's own, read their lines this way, so a line adds the same from
 * either. `reset` forgets what was kept in or dropped, for the next line.
 */
export function useLineParts(title: string, people: AssigneeView[], labels: string[]) {
  const [kept, setKept] = useState<string[]>([]);
  const [dropped, setDropped] = useState<string[]>([]);
  return {
    ...readLine(title, people, labels, kept, dropped),
    onKeep: (p: ShownPart) =>
      setKept((cur) => (cur.includes(partKey(p)) ? cur.filter((k) => k !== partKey(p)) : [...cur, partKey(p)])),
    onDrop: (p: ShownPart) => setDropped((cur) => [...cur, partKey(p)]),
    reset: () => {
      setKept([]);
      setDropped([]);
    },
  };
}

const partKey = (p: TitlePart) => `${p.field}:${p.text.toLowerCase()}`;

/**
 * A checklist line read as useLineParts reads it, with the parts `kept` in
 * the title and `dropped`, by key. A pasted list's lines are read this way,
 * each with none.
 */
export function readLine(
  title: string,
  people: AssigneeView[],
  labels: string[],
  kept: string[] = [],
  dropped: string[] = [],
) {
  const key = partKey;
  const found = ruleParts(title, {
    people: people.map((a) => ({ userId: a.userId, handle: a.displayUsername ?? a.username })),
    labels,
  })
    // A line goes in on Enter, with nothing to review, so a #word only sets
    // a label the list already has: "Fix #42" stays as typed.
    .filter((p) => p.field !== "label" || labels.includes(p.label))
    .filter((p) => !dropped.includes(key(p)));
  const parts: ShownPart[] = placeParts(title, found).map((p) => {
    const person = p.field === "who" ? people.find((a) => a.userId === p.userId) : undefined;
    const isKept = kept.includes(key(p));
    return {
      ...p,
      kept: isKept,
      value: person ? assigneeName(person) : p.field === "label" ? p.label : "",
      shown: p.remove && !isKept ? "out" : "stays",
    };
  });
  const { saved, struck } = cutTitle(title, parts.filter((p) => p.shown === "out"));
  return {
    parts,
    saved,
    struck,
    assigneeIds: [...new Set(parts.flatMap((p) => (p.field === "who" ? [p.userId] : [])))],
    labels: [...new Set(parts.flatMap((p) => (p.field === "label" ? [p.label] : [])))],
  };
}

// The text of each kind of field: a title, large and unboxed; a checklist
// line, boxed as an Input is. The overlay copy and the input share it, so
// the copy sits exactly under the typing. 16px on phones, so iOS doesn't
// zoom in on focus.
const TEXT = {
  title: "text-base leading-6 font-medium",
  line: "text-base leading-6 md:text-sm",
};

/**
 * New item's title, or a checklist line (`variant="line"`): an input over a
 * copy of its text that highlights the parts setting a field and strikes
 * the words the item adds without. The input's own text is transparent, so
 * typing, the caret, selection and undo are the browser's own. Under it,
 * the title it adds as; with the caret in a part, what it sets and the
 * choices to keep it in the title or not set it.
 */
export function TitleField({
  inputRef,
  title,
  onTitle,
  parts,
  saved,
  struck,
  onKeep,
  onDrop,
  disabled,
  variant = "title",
  placeholder = "Add a task…",
  label = "Title",
  onKeyDown,
  onAdd,
  onPasteLines,
  done,
  onDone,
  boxed = false,
  adding = false,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  title: string;
  onTitle: (title: string) => void;
  parts: ShownPart[];
  /** The title it adds as. */
  saved: string;
  /** The spans of `title` it adds without, to strike. */
  struck: Array<[number, number]>;
  /** Keeps a part's words in the title (or takes them out again). */
  onKeep: (part: ShownPart) => void;
  /** Stops a part setting its field; its words stay. */
  onDrop: (part: ShownPart) => void;
  disabled: boolean;
  variant?: "title" | "line";
  placeholder?: string;
  /** Its accessible name. Not a task's title: Safari reads it to guess the
   * field, and offered phone-number AutoFill for "Change phone plan". */
  label?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  /** A line's Add button, shown once it has text: what Enter does. */
  onAdd?: () => void;
  /** Text pasted over several lines, as the line it'd be typed into and the
   * rest (pasteLines), to add each as a line, in order. Pasted on one line,
   * it's pasted as usual. */
  onPasteLines?: (lines: PastedLine[]) => void;
  /** A line's tick, to add it done: its circle's a checkbox (held without
   * `onDone`). Without it, the circle's a stand-in. */
  done?: boolean;
  onDone?: (done: boolean) => void;
  /** The line's in a DraftBox, under lines not added yet: the box is its. */
  boxed?: boolean;
  /** Lines it added are still saving: with nothing typed, its button says so. */
  adding?: boolean;
}) {
  const text = TEXT[variant];
  const [scroll, setScroll] = useState(0);
  const [caret, setCaret] = useState<number | null>(null);
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const at = caret == null ? undefined : parts.find((p) => caret >= p.start && caret <= p.end);
  // What each part sets, said while the caret's elsewhere, so the struck
  // words don't leave you guessing once you've moved on.
  const setting = parts.filter((p) => p.shown !== "clash" && p.field !== "filler");
  const track = (e: React.SyntheticEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    setCaret(document.activeElement === input ? input.selectionStart : null);
    setScroll(input.scrollLeft);
  };

  // The copy, cut where a part or a struck word starts or ends.
  const cuts = [
    ...new Set([0, title.length, ...parts.flatMap((p) => [p.start, p.end]), ...struck.flat()]),
  ].sort((a, b) => a - b);
  const runs = cuts.slice(0, -1).map((s, i) => {
    const e = cuts[i + 1];
    const part = parts.find((p) => p.start <= s && e <= p.end && p.field !== "filler");
    const out = struck.some(([a, b]) => a <= s && e <= b);
    const tone = part && part.shown !== "clash" && !part.kept ? PART_TONE[part.field] : null;
    return (
      <span
        key={s}
        className={cn(
          part?.shown === "clash" && "underline decoration-amber-500 decoration-wavy underline-offset-4",
          tone?.text,
        )}
      >
        {out ? (
          // Struck as a done item is (Struck), its gap the colour behind it.
          <Struck className={tone?.gap || "[--strike-gap:var(--color-popover)]"}>
            {title.slice(s, e)}
          </Struck>
        ) : (
          title.slice(s, e)
        )}
      </span>
    );
  });

  return (
    <>
      <div
        data-typed={(variant === "line" && !boxed && Boolean(title.trim())) || undefined}
        className={cn(
          // Laid out as the checklist's rows are, as the line it's about to
          // be, with a faint tint while it's being typed in. Once it has
          // text it's boxed, with its Add button, so a line not yet added
          // can't pass for one that is.
          variant === "line" &&
            "flex scroll-mb-4 items-center gap-2 rounded-md py-0.5 ring-inset transition-colors focus-within:bg-neutral-100/70 touch:py-1.5 dark:focus-within:bg-neutral-800/50",
          // Boxed in the same space it takes while empty, so typing and
          // adding move nothing: the 1px border comes off its padding (its
          // circle stays put), and 1px around the Add button (24px, 32px on
          // touch) keeps the row's 28px (36px).
          variant === "line" && !boxed && "px-1",
          variant === "line" &&
            "data-typed:border data-typed:border-dashed data-typed:border-neutral-300 data-typed:bg-neutral-50 data-typed:py-px data-typed:pr-px data-typed:pl-[3px] data-typed:touch:py-px dark:data-typed:border-neutral-600 dark:data-typed:bg-neutral-800/50",
        )}
      >
      {variant === "line" && done !== undefined ? (
        <Checkbox
          checked={done}
          onCheckedChange={(next) => onDone?.(next)}
          readOnly={!onDone || disabled}
          aria-label="Add it done"
        />
      ) : (
        // The circle the line will have, fainter: a stand-in, not a control.
        variant === "line" && (
        <span
          aria-hidden
          data-line-circle
          className="size-4 shrink-0 rounded-full border-[1.5px] border-border dark:border-neutral-700"
        />
        )
      )}
      <div className={cn("relative", variant === "line" && "min-w-0 flex-1")}>
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre",
            text,
            // A line not yet added is a shade lighter than the added ones,
            // still darker than the placeholder.
            variant === "line" && "text-soft-foreground",
            variant === "line" && done && "text-faint-foreground line-through",
          )}
        >
          <div style={{ transform: `translateX(${-scroll}px)` }}>{runs}</div>
        </div>
        <input
          ref={inputRef}
          value={title}
          onChange={(e) => {
            onTitle(e.target.value);
            track(e);
          }}
          onSelect={track}
          onScroll={track}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            if (!onPasteLines || disabled) return;
            const input = e.currentTarget;
            const lines = pasteLines(
              input.value,
              input.selectionStart ?? input.value.length,
              input.selectionEnd ?? input.value.length,
              e.clipboardData.getData("text/plain"),
            );
            if (!lines) return;
            e.preventDefault();
            onPasteLines(lines);
          }}
          // A checklist line holds while its item saves, keeping focus
          // (aria-disabled, not disabled). The title stays open for the next.
          readOnly={variant === "line" && disabled}
          aria-disabled={(variant === "line" && disabled) || undefined}
          // Tabbing on to the part's choices keeps them; anywhere else drops them.
          onBlur={(e) => {
            if (!panelRef.current?.contains(e.relatedTarget)) setCaret(null);
          }}
          aria-describedby={panelId}
          // Coming back to New item from an item it opened lands here too.
          autoFocus={variant === "title"}
          placeholder={placeholder}
          aria-label={label}
          className={cn(
            "relative w-full bg-transparent text-transparent caret-foreground outline-none placeholder:text-muted-foreground selection:bg-blue-500/30 selection:text-transparent",
            text,
          )}
        />
      </div>
      {onAdd && (title.trim() || adding) && (
        <button
          type="button"
          // Keeps the caret in the line, to type the next one.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (disabled || !title.trim()) return;
            onAdd();
            // From the keyboard, focus was here, and the button goes with the text.
            inputRef.current?.focus();
          }}
          aria-disabled={disabled || !title.trim() || undefined}
          className={cn(
            "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[6px] bg-background px-2 text-xs font-medium text-foreground ring-1 ring-border hover:bg-muted touch:h-8",
            // Held, it dims; saving, it says so instead.
            title.trim() && "aria-disabled:opacity-50",
          )}
        >
          {/* The same live region either way, so screen readers announce
              "Adding..." while focus stays in the input. */}
          <span aria-live="polite" className="inline-flex items-center gap-1.5">
            {title.trim() ? (
              <>
                Add
                <CornerDownLeft aria-hidden className="size-3 touch:hidden" />
              </>
            ) : (
              // One span, so the button's gap doesn't split the dots off.
              <span>
                Adding
                <LoadingEllipsis />
              </span>
            )}
          </span>
        </button>
      )}
      </div>
      {/* One panel: what it adds as, then, while the caret's in a part, that
          part. Always there, as the title's description, so screen readers
          hear it change; out of the layout while empty, so it adds no gap. */}
      <div
        id={panelId}
        ref={panelRef}
        aria-live="polite"
        className="empty:absolute"
        onBlur={(e) => {
          if (e.relatedTarget !== inputRef.current && !e.currentTarget.contains(e.relatedTarget)) {
            setCaret(null);
          }
        }}
      >
      {(saved !== title.trim() || setting.length > 0 || at) && (
        <div className="grid gap-1 rounded-lg bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
          {saved !== title.trim() && (
            <p className="min-w-0">
              Adds as <span className="font-medium text-foreground">“{saved}”</span>
            </p>
          )}
          {/* Not announced: it's rebuilt at each answer while typing. */}
          {!at && setting.length > 0 && (
            <p
              aria-live="off"
              className="flex min-w-0 items-center gap-2 border-t border-border pt-1 first:border-t-0 first:pt-0">
              <span className={cn("size-1.5 shrink-0 rounded-full", PART_TONE[setting[0].field].dot)} />
              <span className="min-w-0">
                {setting
                  .map(
                    (p) =>
                      `“${p.text}” sets the ${FIELD_NAME[p.field]}: ${p.value}` +
                      (p.shown === "stays" ? " (stays in the title)" : ""),
                  )
                  .join(", ")}
              </span>
            </p>
          )}
          {/* Pressing a choice mustn't move the caret out of the part. */}
          {at && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-1 first:border-t-0 first:pt-0">
              <span className={cn("size-1.5 shrink-0 rounded-full", PART_TONE[at.field].dot)} />
              <span className="min-w-0 flex-1 truncate">
                “{at.text}”{" "}
                {at.field === "filler"
                  ? "adds nothing to a task"
                  : at.shown === "clash"
                    ? `says ${at.value}, but the ${FIELD_NAME[at.field]} you picked stands`
                    : `sets the ${FIELD_NAME[at.field]}: ${at.value}`}
              </span>
              {at.shown !== "clash" && at.remove && (
                <PartButton disabled={disabled} onClick={() => onKeep(at)}>
                  {at.kept ? "Take out of title" : "Keep in title"}
                </PartButton>
              )}
              {at.shown !== "clash" && at.field !== "filler" && (
                <PartButton disabled={disabled} onClick={() => onDrop(at)}>
                  Don’t set
                </PartButton>
              )}
            </div>
          )}
        </div>
      )}
      </div>
    </>
  );
}

/** A small button in a panel under New item's title. */
export function PartButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      // Keeps the caret in the title, so the choice applies to this part.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-background px-2 font-medium text-foreground ring-1 ring-border hover:bg-muted disabled:opacity-50 touch:h-8"
    >
      {children}
    </button>
  );
}
