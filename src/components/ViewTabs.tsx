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
  /** None in the loading skeleton (BoardSkeleton), which shows the tabs as they'll be. */
  onSwitch?: (next: ViewTab) => void;
}) {
  // The view switch's underline sits on the header's bottom border under the
  // current view, and slides to the next one. Measured, since the tabs differ
  // in width and the header's height depends on what's beside them.
  const viewTabs = useRef<HTMLDivElement>(null);
  const [underline, setUnderline] = useState<{ left: number; width: number; top: number } | null>(null);
  // Whether the view has changed since the tabs came up: only then does the
  // current name fade in, not as the page loads.
  const [shownFirst, setShownFirst] = useState(view);
  const [switched, setSwitched] = useState(false);
  // The views just left, whose names fold away as the new one opens out,
  // each until its fold ends (onAnimationEnd: the view renders first, which
  // can hold the animation's start back). Several, after quick switches.
  const [leaving, setLeaving] = useState<(ViewTab | "archived")[]>([]);
  if (shownFirst !== view) {
    setShownFirst(view);
    setSwitched(true);
    setLeaving((had) => [...had.filter((v) => v !== view), shownFirst]);
  }
  // Each tab's left edge in the group as last laid out (offsetLeft, so not
  // where a slide has it), to slide it from there.
  const lefts = useRef<number[]>([]);
  useLayoutEffect(() => {
    const group = viewTabs.current;
    const header = group?.closest("[data-header]");
    if (!group || !header) return;
    // Below 800px only the current tab is named, so switching moves the tabs
    // between. Each tab's icon and name (its face, not the button, whose
    // padding changes with it on phones) take their new places at once and
    // slide there from where they were by transform (FLIP), which the
    // compositor runs: the view renders in one long task right after, which
    // would freeze a width or left transition and then jump it to its end.
    const tabs = [...group.querySelectorAll<HTMLElement>("[data-tab-face]")];
    const now = tabs.map((t) => t.offsetLeft);
    const before = lefts.current;
    lefts.current = now;
    if (before.length === now.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      tabs.forEach((t, i) => {
        // From where it is on screen: mid-slide, its place then plus the
        // transform its slide is at.
        const at = typeof DOMMatrixReadOnly === "undefined" ? 0 : new DOMMatrixReadOnly(getComputedStyle(t).transform).e;
        const dx = before[i] + at - now[i];
        if (Math.abs(dx) < 0.5) return;
        t.style.transition = "none";
        t.style.transform = `translateX(${dx}px)`;
        t.getBoundingClientRect();
        t.style.transition = "transform 300ms ease-out";
        t.style.transform = "";
      });
    }
    const place = () => {
      const tab = group.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!tab) return setUnderline(null);
      const g = group.getBoundingClientRect();
      const h = header.getBoundingClientRect();
      // Where the tab is laid out (offset*, in the group, which is relative),
      // not where its slide has it on screen right now.
      setUnderline({ left: tab.offsetLeft, width: tab.offsetWidth, top: h.bottom - g.top - 2 });
    };
    place();
    // Again once the fonts are in (the Brief's serif changes its width), and
    // whenever the header or the tabs change size: the header wrapping or the
    // window resizing. (No ResizeObserver in jsdom.)
    void document.fonts?.ready.then(place);
    const ro =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            lefts.current = tabs.map((t) => t.offsetLeft);
            place();
          });
    ro?.observe(header);
    ro?.observe(group);
    window.addEventListener("resize", place);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [view]);

  // The underline is as wide as its tab, so its rounded ends stay round; to
  // slide to the next tab it starts stretched to the old one's width (FLIP),
  // and settles to scale 1, all by transform.
  const bar = useRef<HTMLSpanElement>(null);
  const barWas = useRef<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    const was = barWas.current;
    barWas.current = underline;
    if (!el || !underline || !was || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (was.left === underline.left && was.width === underline.width) return;
    // From where it is on screen: mid-slide (a second switch), the transform
    // the transition is at, scaled from the width it had then.
    const at =
      typeof DOMMatrixReadOnly === "undefined" ? null : new DOMMatrixReadOnly(getComputedStyle(el).transform);
    const from = at ? { left: at.e, width: was.width * at.a } : was;
    el.style.transition = "none";
    el.style.transform = `translateX(${from.left}px) scaleX(${from.width / underline.width})`;
    el.getBoundingClientRect();
    el.style.transition = "";
    el.style.transform = `translateX(${underline.left}px)`;
  }, [underline]);

  return (
    <div
      ref={viewTabs}
      role="group"
      aria-label="View"
      aria-busy={busy || undefined}
      // In the loading skeleton, which has nothing to switch to yet, they
      // aren't buttons: not focused, pressed or read out.
      inert={!onSwitch}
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
            onClick={() => onSwitch?.(v)}
            // Icon and name; below 800px, where the header can't fit all four
            // names beside its buttons (a touch screen's 768px is 2px short),
            // the current one's only, so it still says where you are. On
            // phones the others are tight and the current one has room round
            // its name, which still fits Check-ins at 360px with a touch.
            className={`flex items-center whitespace-nowrap rounded-md outline-none ${
              view === v ? "px-3 touch:max-sm:px-2.5" : "px-2 touch:max-sm:px-1.5"
            } transition-colors focus-visible:ring-2 focus-visible:ring-neutral-300 sm:px-2.5 dark:focus-visible:ring-neutral-600 [&_svg]:size-3.5 touch:[&_svg]:size-4 touch:max-sm:[&_svg]:size-5 ${
              view === v
                ? "text-neutral-900 dark:text-neutral-100"
                : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
            }`}
          >
            <span data-tab-face className="relative flex items-center gap-1.5">
              <Icon aria-hidden />
              {/* The Brief's name in the greeting's italic serif. Switching,
                  the new name opens out from its icon as it fades in, and the
                  old one folds back into its icon, out of the way of the
                  tabs sliding over it, both as long as the slide. */}
              <span
                className={`${
                  view === v
                    ? switched
                      ? "max-[50rem]:motion-safe:animate-[name-in_300ms_ease-out_backwards]"
                      : ""
                    : leaving.includes(v)
                      ? "max-[50rem]:pointer-events-none max-[50rem]:absolute max-[50rem]:left-[calc(100%+0.375rem)] max-[50rem]:motion-safe:animate-[name-out_300ms_ease-out_forwards] max-[50rem]:motion-reduce:sr-only"
                      : "max-[50rem]:sr-only"
                } ${v === "brief" ? "font-display text-[18px] leading-none font-normal tracking-[-0.01em] italic" : ""}`}
                onAnimationEnd={(e) => {
                  if (e.animationName === "name-out") setLeaving((had) => had.filter((l) => l !== v));
                }}
              >
                {label}
              </span>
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
          ref={bar}
          // Placed by transform, not left, and resized by a transform on the
          // way, so it slides on the compositor while the view renders (see
          // the tabs' slide above).
          className="pointer-events-none absolute left-0 h-0.5 origin-left rounded-full bg-neutral-900 transition-transform duration-300 ease-out motion-reduce:transition-none dark:bg-neutral-100"
          style={{ top: underline.top, width: underline.width, transform: `translateX(${underline.left}px)` }}
        />
      )}
    </div>
  );
}
