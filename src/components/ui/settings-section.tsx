import { useId } from "react"

import { cn } from "@/lib/utils"
import { SectionLabel } from "@/components/ui/section-label"

/**
 * A group on a settings page: a small muted heading, with an optional count
 * and an action or status on its right, over what it holds. What it holds
 * is a list of rows (RowList of SettingsRow), an empty state, or a form
 * that doesn't fit a row; the heading stays outside the box, as in the
 * system settings people know.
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
    <SectionLabel as="h2" id={headingId} className="min-w-0 items-baseline gap-2">
      {title}
      {!!count && <span className="font-normal tabular-nums">{count}</span>}
    </SectionLabel>
  )
  return (
    <section
      data-slot="settings-section"
      aria-labelledby={heading ? headingId : undefined}
      className={cn("space-y-2", className)}
      {...props}
    >
      {action ? (
        <div className="flex min-h-7 items-center justify-between gap-2 px-1">
          {heading}
          {action}
        </div>
      ) : (
        heading && <div className="px-1">{heading}</div>
      )}
      {children}
    </section>
  )
}

/**
 * One setting in a section's RowList: what it is on the left, with a line
 * under it saying what it does or its state, and its control on the right
 * (`control`), which drops below it on a phone. `children` goes under the
 * whole row, full width, for what the row opens to, such as Password's
 * form, or what saving it reports. `labelFor` makes the label the label of
 * the control's field. Without a label, it's only a padded box for
 * `children`.
 */
function SettingsRow({
  label,
  labelFor,
  hint,
  control,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"li">, "children"> & {
  // Not null or false: a conditional label would hide the row's control.
  label?: string | React.ReactElement
  labelFor?: string
  hint?: React.ReactNode
  control?: React.ReactNode
  children?: React.ReactNode
}) {
  const Label = labelFor ? "label" : "p"
  // Named by its label, so it can be found by it, as a list item.
  const labelId = useId()
  // Without a label it's a box for a form that doesn't fit a row, such as
  // naming a new key.
  if (label === undefined)
    return (
      <li data-slot="settings-row" className={cn("space-y-3 px-4 py-3", className)} {...props}>
        {children}
      </li>
    )
  return (
    <li
      data-slot="settings-row"
      aria-labelledby={labelId}
      className={cn("space-y-3 px-4 py-3", className)}
      {...props}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 space-y-0.5">
          <Label id={labelId} htmlFor={labelFor} className="flex items-center gap-2 text-sm font-medium">
            {label}
          </Label>
          {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
        </div>
        {control && <div className="flex shrink-0 flex-wrap items-center gap-2">{control}</div>}
      </div>
      {children}
    </li>
  )
}

export { SettingsRow, SettingsSection }
