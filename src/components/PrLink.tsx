import {
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  type LucideIcon,
} from "lucide-react";
import type { PrState } from "@/core/schema";
import { prLabel } from "@/lib/pr";
import { cn } from "@/lib/utils";
import { GitHubMark } from "./GitHubMark";

// GitHub's own icon and colour for each PR state, so an open PR (in review)
// reads at a glance. The text stays muted; only the icon carries the state.
const STATE: Record<PrState, { icon: LucideIcon; label: string; className: string }> = {
  open: { icon: GitPullRequest, label: "Open", className: "text-green-600 dark:text-green-500" },
  draft: { icon: GitPullRequestDraft, label: "Draft", className: "" },
  merged: { icon: GitMerge, label: "Merged", className: "text-purple-600 dark:text-purple-400" },
  closed: { icon: GitPullRequestClosed, label: "Closed", className: "text-red-600 dark:text-red-500" },
};

/**
 * A linked GitHub pull request, as quiet metadata: an icon and `owner/repo#123`
 * in muted text that darkens on hover, or as a `chip` beside an item row's
 * other tags, just `#123`, since the row already shows its list. The icon
 * shows the PR's state when the webhook has reported it, else the GitHub
 * mark. Opens in a new tab and keeps its pointer events to itself, so
 * clicking it inside a row neither starts a drag nor opens the detail sheet.
 */
export function PrLink({
  url,
  state,
  chip = false,
  className,
}: {
  url: string;
  state?: PrState | null;
  chip?: boolean;
  className?: string;
}) {
  const s = state ? STATE[state] : null;
  const Icon = s?.icon;
  const label = prLabel(url);
  // A URL that isn't a GitHub PR keeps showing in full.
  const hash = label === url ? -1 : label.lastIndexOf("#");
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      title={`${s ? `${s.label} · ` : ""}${chip ? label : url}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 rounded text-neutral-500 transition hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100",
        chip
          ? "bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium tabular-nums hover:ring-1 hover:ring-neutral-300 hover:brightness-95 dark:bg-neutral-800 dark:hover:ring-neutral-600 dark:hover:brightness-125"
          : "hover:underline",
        className,
      )}
    >
      {Icon ? (
        <Icon className={cn("size-3 shrink-0", s.className)} aria-hidden />
      ) : (
        <GitHubMark className="size-3 shrink-0" />
      )}
      {chip && hash >= 0 && <span className="sr-only">Pull request </span>}
      <span className="truncate">{chip && hash >= 0 ? label.slice(hash) : label}</span>
      {s && <span className="sr-only">({s.label.toLowerCase()})</span>}
    </a>
  );
}
