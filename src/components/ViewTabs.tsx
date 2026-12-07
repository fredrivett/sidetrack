"use client";

import { HeartHandshake, Rewind, SquareKanban, Sunrise } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** The header's views, each at its own path (/brief, /board); / opens the Brief. */
export const BOARD_VIEWS = [
  ["brief", "Brief", Sunrise],
  ["board", "Board", SquareKanban],
  ["check-ins", "Check-ins", HeartHandshake],
  ["rewind", "Rewind", Rewind],
] as const;
export type ViewTab = (typeof BOARD_VIEWS)[number][0];

/**
 * The Brief, Board, Check-ins and Rewind switch, with an underline under the
 * current view that slides to the next. Shared by the board (Kanban) and the
 * landing page's preview of it (PreviewBoard), which has no shortcuts.
 */
export function ViewTabs({
  view,
  busy = false,
  shortcuts = true,
  onSwitch,
}: {
  /** The view the tabs show as current. */
  view: ViewTab | "archived";
  /** Whether the view on screen is still catching up with it. */
  busy?: boolean;
  /** Whether the number keys switch views, which the tooltips then name. */
  shortcuts?: boolean;
  onSwitch: (next: ViewTab) => void;
}) {
  // The view switch's underline sits on the header's bottom border under the
  // current view, and slides to the next one. Measured, since the tabs differ
  // in width and the header's height depends on what's beside them.
  const viewTabs = useRef<HTMLDivElement>(null);
  const [underline, setUnderline] = useState<{ left: number; width: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const group = viewTabs.current;
    const header = group?.closest("[data-header]");
    if (!group || !header) return;
    const place = () => {
      const tab = group.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!tab) return setUnderline(null);
      const g = group.getBoundingClientRect();
      const t = tab.getBoundingClientRect();
      const h = header.getBoundingClientRect();
      setUnderline({ left: t.left - g.left, width: t.width, top: h.bottom - g.top - 2 });
    };
    place();
    // Again once the fonts are in (the Brief's serif changes its width), and
    // whenever the header or the tabs change size: the header wrapping or the
    // window resizing. (No ResizeObserver in jsdom.)
    void document.fonts?.ready.then(place);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(header);
    ro?.observe(group);
    window.addEventListener("resize", place);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [view]);

  return (
    <div
      ref={viewTabs}
      role="group"
      aria-label="View"
      aria-busy={busy || undefined}
      // Tabs that fill the header top to bottom, through its padding
      // (-my-2 against its py-2), so they click anywhere above the
      // underline: at least the header's buttons beside them (28px, 36px
      // on touch) plus that padding, taller when the header wraps. As the
      // installed app's title bar, no taller than it (globals.css).
      className="relative -my-2 flex min-h-11 self-stretch titlebar:my-0 titlebar:min-h-0 text-[13px] font-medium max-[360px]:text-xs touch:min-h-13 touch:text-sm touch:max-[360px]:text-xs"
    >
      {BOARD_VIEWS.map(([v, label, Icon], i) => {
        const tab = (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            aria-keyshortcuts={shortcuts ? String(i + 1) : undefined}
            onClick={() => onSwitch(v)}
            // Icon and name; on phones, where the header is full, the
            // name of the current one only, so it still says where you are.
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-neutral-300 sm:px-2.5 dark:focus-visible:ring-neutral-600 [&_svg]:size-3.5 touch:[&_svg]:size-4 touch:max-sm:[&_svg]:size-5 ${
              view === v
                ? "text-neutral-900 dark:text-neutral-100"
                : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
            }`}
          >
            <Icon aria-hidden />
            {/* The Brief's name in the greeting's italic serif. */}
            <span
              className={`${view === v ? "" : "max-sm:sr-only"} ${
                v === "brief" ? "font-display text-[18px] leading-none font-normal tracking-[-0.01em] italic" : ""
              }`}
            >
              {label}
            </span>
          </button>
        );
        return shortcuts ? (
          <Tooltip key={v}>
            <TooltipTrigger render={tab} />
            <TooltipContent side="bottom">
              Go to {label} <Kbd>{i + 1}</Kbd>
            </TooltipContent>
          </Tooltip>
        ) : (
          tab
        );
      })}
      {underline && (
        <span
          aria-hidden
          className="pointer-events-none absolute h-0.5 rounded-full bg-neutral-900 transition-[left,width] duration-300 ease-out motion-reduce:transition-none dark:bg-neutral-100"
          style={underline}
        />
      )}
    </div>
  );
}
