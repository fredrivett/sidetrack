import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * The dashed box that stands in for a list with nothing in it yet, saying
 * what will show there. `section` sits under a page or settings heading,
 * `inline` is a line inside a dialog or sheet, and `column` fills an empty
 * list on the board, tinted so it reads as a slot in the column card.
 */
const emptyStateVariants = cva("rounded-lg border border-dashed border-border text-balance text-muted-foreground", {
  variants: {
    variant: {
      section: "px-4 py-6 text-center text-sm",
      inline: "px-3 py-2.5",
      // The board keeps its own darker dashes in dark mode, like its columns.
      column: "bg-neutral-50 px-3 py-8 text-center text-xs dark:border-neutral-800 dark:bg-neutral-800/30",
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
