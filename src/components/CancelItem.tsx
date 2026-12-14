"use client";

import { ArrowRight, CircleX } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { getReplacementAction } from "@/app/actions";
import type { BoardItem } from "@/core/boardItems";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  ResponsiveDialog,
  ResponsiveDialogCloseButton,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from "./ui/responsive-dialog";
import { useDraft } from "./use-draft";
import { useItemChanges } from "./use-optimistic-items";
import type { SubItemsChoice } from "@/core/items";
import { PendingLabel } from "@/components/ui/pending-label";

/**
 * Cancel an item: close it without it being done, with an optional reason
 * and the ref of the item that did its work instead. Held (AGENTS.md,
 * "Saving changes"): the server resolves the ref and can refuse it, so the
 * dialog dims until the cancel lands, then closes; a refusal keeps it open
 * with what was typed. With open items under it, it asks whether to cancel
 * those too (the default, on Enter) or just the item, as ticking asks
 * (CompleteParentDialog).
 */
export function CancelItemDialog({
  item,
  open,
  onOpenChange,
}: {
  item: BoardItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const changes = useItemChanges();
  const [saving, start] = useTransition();
  // Typing a reason is the usual next step, so it starts there, not on ×.
  const reasonRef = useRef<HTMLInputElement>(null);
  const reasonDraft = useDraft(`item:${item.id}:cancel-reason`);
  const replacedByDraft = useDraft(`item:${item.id}:replaced-by`);

  // Counted as it opens: what the choice below is about. A finished item
  // cancels on its own, leaving what's under it as it is.
  const [openUnder] = useState(() => (item.completedAt === null ? changes.openUnder(item) : 0));
  const change = (next: boolean) => {
    if (!saving) onOpenChange(next);
  };
  const cancel = (subItems: SubItemsChoice = "close") =>
    start(async () => {
      const ok = await changes.cancel(item, {
        reason: reasonDraft.value,
        replacedBy: replacedByDraft.value,
        subItems,
      });
      // Refused (an unknown ref, say): stays open with what was typed.
      if (!ok) return;
      reasonDraft.clear();
      replacedByDraft.clear();
      onOpenChange(false);
    });

  return (
    <ResponsiveDialog open={open} onOpenChange={change}>
      <ResponsiveDialogContent initialFocus={reasonRef}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving) cancel();
          }}
          aria-busy={saving || undefined}
          // A column with a scrolling body, as the other dialogs: on a phone
          // the keyboard inset squeezes the drawer, and the body gives way
          // instead of the buttons being cut off below it.
          className={`flex min-h-0 flex-1 flex-col transition-opacity ${saving ? "opacity-60" : ""}`}
        >
          <div className="flex shrink-0 items-start gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <div className="min-w-0 flex-1">
              <ResponsiveDialogTitle>Cancel “{item.title}”</ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="text-sm text-neutral-500">
                It leaves the board without counting as done. You can reopen it later.
                {openUnder > 0 &&
                  (openUnder === 1 ? " 1 item under it is still open." : ` ${openUnder} items under it are still open.`)}
              </ResponsiveDialogDescription>
            </div>
            <ResponsiveDialogCloseButton className="shrink-0" />
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4">
            <label className="block space-y-1">
              <span className="text-xs text-neutral-500">Why (optional)</span>
              <Input
                ref={reasonRef}
                value={reasonDraft.value}
                onChange={(e) => reasonDraft.set(e.target.value)}
                placeholder="Won't do"
                maxLength={500}
                aria-disabled={saving || undefined}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-neutral-500">Replaced by (optional)</span>
              <Input
                value={replacedByDraft.value}
                onChange={(e) => replacedByDraft.set(e.target.value)}
                placeholder="An item's ID, such as SDT-87"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                className="font-mono"
                aria-disabled={saving || undefined}
              />
            </label>
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <Button type="button" variant="ghost" onClick={() => change(false)} aria-disabled={saving || undefined}>
              Keep it open
            </Button>
            {openUnder > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => !saving && cancel("leave")}
                aria-disabled={saving || undefined}
              >
                Cancel just this
              </Button>
            )}
            <Button type="submit" aria-disabled={saving || undefined}>
              <PendingLabel pending={saving} icon={CircleX} pendingLabel="Cancelling">
                {openUnder > 0 ? "Cancel all" : "Cancel item"}
              </PendingLabel>
            </Button>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

/** The chip a cancelled item wears: "Cancelled", or "→ SDT-87" when another item did its work. */
export function CancelledChip({ item }: { item: BoardItem }) {
  // Kept with the id it's for, so a stale answer never shows on another.
  const [found, setFound] = useState<{ for: string; ref: string; title: string } | null>(null);
  const replacedById = item.replacedById;
  useEffect(() => {
    if (!replacedById) return;
    let live = true;
    // A background read (rule 1): without it the chip just says Cancelled.
    getReplacementAction(item.id)
      .then((r) => {
        if (live && r) setFound({ for: replacedById, ref: r.ref, title: r.title });
      })
      .catch((error) => {
        unstable_rethrow(error);
      });
    return () => {
      live = false;
    };
  }, [item.id, replacedById]);
  const replacement = found && found.for === replacedById ? found : null;

  const chip =
    "inline-flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500 dark:bg-neutral-800";
  return (
    <>
      <span className={chip} title={item.cancelReason ?? undefined}>
        {/* The row's ✕ circle, small: closed without being done. */}
        <CircleX className="size-3" aria-hidden />
        Cancelled
      </span>
      {replacement && (
        <span className={chip} title={`Replaced by ${replacement.title}`} data-item-ref={replacement.ref}>
          <ArrowRight className="size-2.5" aria-label="Replaced by" />
          <span className="font-mono">{replacement.ref}</span>
        </span>
      )}
    </>
  );
}
