import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Why a form or setting couldn't save, under it, where the person is
 * looking. It's an alert, so a screen reader reads it out as it appears;
 * a standing problem shown on load, such as a calendar's last sync error,
 * passes role="status" instead.
 */
function FormError({ className, role = "alert", ...props }: React.ComponentProps<"p">) {
  return <p data-slot="form-error" role={role} className={cn("text-sm text-destructive", className)} {...props} />
}

export { FormError }
