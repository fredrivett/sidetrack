import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The small muted heading over a group: a settings section, a picker's
 * group, a sheet's part, a day's column. `as` sets its level (h3 by
 * default); the caller adds the padding that lines it up with what's under
 * it, such as px-2 over a picker's rows. An icon goes before the text.
 */
function SectionLabel({
  as: Tag = "h3",
  className,
  ...props
}: React.ComponentProps<"h3"> & { as?: "h2" | "h3" | "h4" | "div" }) {
  return (
    <Tag
      data-slot="section-label"
      className={cn("flex items-center gap-1.5 text-xs font-medium text-muted-foreground", className)}
      {...props}
    />
  )
}

export { SectionLabel }
