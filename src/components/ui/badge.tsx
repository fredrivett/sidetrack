import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * A small status tag beside a name: Pending, Admin, View only, Shared,
 * Archived, Agent. Colour says what kind: amber for waiting on someone,
 * violet for admins and agents, sky for sharing, emerald for gaining
 * something and red for losing it, neutral for the rest. Item
 * chips on the board (due dates, repeats, labels) are their own components.
 */
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap uppercase tracking-wide [&_svg:not([class*='size-'])]:size-3",
  {
    variants: {
      tone: {
        neutral: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
        amber: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
        violet: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-400",
        sky: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-400",
        emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
        red: "bg-destructive/10 text-destructive dark:bg-destructive/20",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

function Badge({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge, badgeVariants };
