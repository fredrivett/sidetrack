"use client";

import type { BoardItem } from "@/core/boardItems";
import type { SubItemsChoice } from "@/core/items";
import { useState } from "react";
import { Button } from "./ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogCloseButton,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from "./ui/responsive-dialog";

/**
 * Asked when someone ticks an item with open work under it: complete that
 * too, just the item, leaving the rest open under it, or neither. Whatever
 * ticks it (row, dialog, shortcut) asks the same (useOptimisticItems).
 */
export function CompleteParentDialog({
  asking,
  onAnswer,
}: {
  asking: { item: BoardItem; open: number } | null;
  onAnswer: (choice: SubItemsChoice | null) => void;
}) {
  // The last question asked, so it still reads the same as it fades out.
  const [shown, setShown] = useState(asking);
  if (asking && asking !== shown) setShown(asking);
  const last = asking ?? shown;
  const open = last?.open ?? 0;
  return (
    <ResponsiveDialog open={asking !== null} onOpenChange={(next) => !next && onAnswer(null)}>
      {/* A question to answer, with nothing to type. */}
      <ResponsiveDialogContent initialFocus={null}>
        <div className="flex shrink-0 items-start gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
          <div className="min-w-0 flex-1">
            <ResponsiveDialogTitle>Complete “{last?.item.title}”?</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-sm text-neutral-500">
              {open === 1 ? "1 item under it is still open." : `${open} items under it are still open.`}
            </ResponsiveDialogDescription>
          </div>
          <ResponsiveDialogCloseButton className="shrink-0" />
        </div>
        <div className="flex shrink-0 flex-col-reverse gap-2 px-4 py-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => onAnswer(null)}>
            Cancel
          </Button>
          <Button type="button" variant="outline" onClick={() => onAnswer("leave")}>
            Just this item
          </Button>
          <Button type="button" onClick={() => onAnswer("close")}>
            Complete all
          </Button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
