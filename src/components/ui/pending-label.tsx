import type { ReactNode } from "react";
import { Loader2, type LucideIcon } from "lucide-react";

import { LoadingEllipsis } from "@/components/ui/loading-ellipsis";

/**
 * A button's icon and label that, while its change saves, swap to a spinner
 * and the label's -ing form with an animated ellipsis: "Sign in" becomes
 * "Signing in...". Goes inside a `Button` that holds (`aria-disabled` or
 * `disabled`) until the server answers. Where one transition runs several
 * actions, pass `pending` only for the action this button started.
 */
export function PendingLabel({
  pending,
  icon: Icon,
  pendingLabel,
  children,
}: {
  pending: boolean;
  /** The button's icon, which the spinner replaces. Without one, the spinner appears ahead of the label. */
  icon?: LucideIcon;
  /** What it says while saving, without the ellipsis, such as "Saving". */
  pendingLabel: string;
  children: ReactNode;
}) {
  return (
    <>
      {pending ? (
        <Loader2 data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />
      ) : (
        Icon && <Icon data-icon="inline-start" />
      )}
      {/* The same live region either way, so screen readers announce the
          switch to "Saving..." on a button that keeps focus. */}
      <span aria-live="polite">
        {pending ? (
          <>
            {pendingLabel}
            <LoadingEllipsis />
          </>
        ) : (
          children
        )}
      </span>
    </>
  );
}
