"use client"

import * as React from "react"
import { TriangleAlert, UserMinus, UserPlus, type LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { PendingLabel } from "@/components/ui/pending-label"
import {
  ResponsiveDialog,
  ResponsiveDialogCloseButton,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"

/**
 * Asks before a change that reaches past what's on screen, such as moving a
 * list between Spaces or changing someone's access: a title, what the change
 * does, then Cancel and the change's one button. `destructive` makes that
 * button solid red, for a change that takes something away from people.
 * Held, dimmed, while `pending`: closing and both buttons are ignored
 * meanwhile. `disabled` holds the button alone, such as while it checks.
 */
function ConfirmSheet({
  open,
  onClose,
  title,
  description,
  confirm,
  pendingLabel,
  icon,
  destructive = false,
  disabled = false,
  pending,
  onConfirm,
  children,
}: {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  /** For screen readers: what to check before confirming. */
  description: string
  /** The button's label, such as "Move". */
  confirm: string
  /** What it says while saving, without the ellipsis, such as "Moving". */
  pendingLabel: string
  icon?: LucideIcon
  destructive?: boolean
  disabled?: boolean
  pending: boolean
  onConfirm: () => void
  children: React.ReactNode
}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={(o) => !o && !pending && onClose()}>
      <ResponsiveDialogContent
        // A confirmation: nothing to type.
        initialFocus={null}
      >
        <div
          aria-busy={pending}
          className={cn("flex min-h-0 flex-1 flex-col transition-opacity", pending && "opacity-60")}
        >
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle className="flex min-w-0 items-center gap-1.5">{title}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="sr-only">{description}</ResponsiveDialogDescription>
            <ResponsiveDialogCloseButton className="ml-auto" />
          </ResponsiveDialogHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 text-sm">
            {children}
          </div>
          <ResponsiveDialogFooter>
            <Button type="button" variant="outline" size="sm" aria-disabled={pending} onClick={() => !pending && onClose()}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              // Solid red, not the menus' pale destructive: it's the sheet's
              // one action, and it takes something away from people.
              className={
                destructive
                  ? "bg-red-700 text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500"
                  : undefined
              }
              aria-disabled={pending || disabled || undefined}
              onClick={() => !pending && !disabled && onConfirm()}
            >
              <PendingLabel pending={pending} icon={icon} pendingLabel={pendingLabel}>
                {confirm}
              </PendingLabel>
            </Button>
          </ResponsiveDialogFooter>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

/** One part of what the change does, under a small heading, with `aside` on its right. */
function ConfirmSheetSection({
  title,
  aside,
  children,
}: {
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={id} className="text-xs font-medium text-muted-foreground">
          {title}
        </h3>
        {aside && <span className="ml-auto flex gap-1.5">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

/** What people lose with the change, such as coming off items they're on. */
function ConfirmSheetWarning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      {children}
    </p>
  )
}

/** Gaining or losing access to a list, for a row in a ConfirmSheet. */
const ACCESS_CHANGE = {
  gains: {
    Icon: UserPlus,
    label: "Gains access",
    pill: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400",
  },
  loses: {
    Icon: UserMinus,
    label: "Loses access",
    pill: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  },
} as const

/** "Gains access" or "Loses access", as a pill at the end of a row. */
function AccessChange({ change }: { change: keyof typeof ACCESS_CHANGE }) {
  const { Icon, label, pill } = ACCESS_CHANGE[change]
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium", pill)}>
      <Icon className="size-3" />
      {label}
    </span>
  )
}

export { ConfirmSheet, ConfirmSheetSection, ConfirmSheetWarning, AccessChange, ACCESS_CHANGE }
