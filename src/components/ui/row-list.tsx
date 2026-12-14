import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * A bordered list of rows, ruled between them: keys, devices, agents,
 * people, and the gains and losses in a confirm sheet. The one place a
 * settings section has a border (SettingsSection's rule).
 */
function RowList({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="row-list"
      className={cn("divide-y divide-border rounded-lg border border-border", className)}
      {...props}
    />
  )
}

/**
 * The button heading a row that folds open to more (a `Fold` below it, named
 * by `aria-controls`), its chevron at the end turning as it opens.
 * `chevronClassName` sizes the chevron's slot, to line it up with rows
 * around it.
 */
function FoldRowButton({
  open,
  className,
  chevronClassName,
  children,
  ...props
  // \`open\` alone says whether it's expanded, so the chevron and what a
  // screen reader announces can't disagree.
}: Omit<React.ComponentProps<"button">, "aria-expanded"> & { open: boolean; chevronClassName?: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      data-slot="fold-row-button"
      className={cn(
        "flex w-full min-w-0 items-center gap-3 rounded-md px-4 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        className
      )}
      {...props}
    >
      {children}
      <span className={cn("flex shrink-0 justify-end", chevronClassName)}>
        <ChevronDown
          aria-hidden
          className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </span>
    </button>
  )
}

export { FoldRowButton, RowList }
