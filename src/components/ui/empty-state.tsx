import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * The box that stands in for a list with nothing in it yet, saying what
 * will show there. `section` sits under a page or settings heading and
 * `inline` is a line inside a dialog or sheet: both a soft fill with no
 * border, so they read as "nothing here", not as something to press.
 * `column` fills an empty list on the board, dashed like the board's Add
 * list column, because it's a place to add or drop items.
 */
const emptyStateVariants = cva("rounded-lg text-balance text-muted-foreground", {
  variants: {
    variant: {
      section: "bg-neutral-100 px-4 py-6 text-center text-sm dark:bg-neutral-900",
      // On a dialog's surface, which is lighter than the page in dark mode.
      inline: "bg-muted px-3 py-2.5",
      // The board keeps its own darker dashes in dark mode, like its columns.
      column:
        "border border-dashed border-border bg-neutral-50 px-3 py-8 text-center text-xs dark:border-neutral-800 dark:bg-neutral-800/30",
    },
  },
  defaultVariants: { variant: "section" },
});

function EmptyState({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof emptyStateVariants>) {
  return <div data-slot="empty-state" className={cn(emptyStateVariants({ variant }), className)} {...props} />;
}

export { EmptyState, emptyStateVariants };
