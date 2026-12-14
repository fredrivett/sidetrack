import { useId } from "react"

import { cn } from "@/lib/utils"

/**
 * A part of a settings page: a plain heading, with an optional count and an
 * action or status on its right, then its content. No card around it; a list
 * of rows in it brings its own border (RowList). `title` is left out where a
 * field's label already heads it, such as Username's.
 */
function SettingsSection({
  title,
  count,
  action,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  title?: React.ReactNode
  count?: number
  action?: React.ReactNode
}) {
  const headingId = useId()
  const heading = title !== undefined && (
    <h2 id={headingId} className="flex items-baseline gap-2 text-sm font-medium">
      {title}
      {!!count && <span className="text-xs font-normal tabular-nums text-muted-foreground">{count}</span>}
    </h2>
  )
  return (
    <section
      data-slot="settings-section"
      aria-labelledby={heading ? headingId : undefined}
      className={cn("space-y-3", className)}
      {...props}
    >
      {action ? (
        <div className="flex items-center justify-between gap-2">
          {heading}
          {action}
        </div>
      ) : (
        heading
      )}
      {children}
    </section>
  )
}

export { SettingsSection }
