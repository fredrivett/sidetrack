"use client";

import { useEffect, useRef } from "react";

/** How long between the story's steps. */
export const STORY_PACE = 7_000;
/** How long after the board comes into view the first step plays. */
const FIRST_STEP = 3_000;
/** A step waits until the visitor has left the board alone this long. */
const QUIET = 4_000;

/**
 * Plays the landing page's story, `play(0)` to `play(steps - 1)`, once the
 * element the returned ref is on is mostly in view: one step every
 * STORY_PACE, and once only. A step waits while the visitor is using the
 * board (a press or a key in it lately) or the tab is hidden, so nothing
 * moves under their hand or plays unseen. Without IntersectionObserver
 * nothing plays.
 */
export function useStory(steps: number, play: (step: number) => void) {
  const frame = useRef<HTMLDivElement>(null);
  const latest = useRef(play);
  useEffect(() => {
    latest.current = play;
  });
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let touched = 0;
    let step = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (document.hidden || Date.now() - touched < QUIET) {
        timer = setTimeout(tick, 1_000);
        return;
      }
      latest.current(step++);
      if (step < steps) timer = setTimeout(tick, STORY_PACE);
    };
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        timer = setTimeout(tick, FIRST_STEP);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    const touch = () => {
      touched = Date.now();
    };
    el.addEventListener("pointerdown", touch, true);
    el.addEventListener("keydown", touch, true);
    return () => {
      io.disconnect();
      clearTimeout(timer);
      el.removeEventListener("pointerdown", touch, true);
      el.removeEventListener("keydown", touch, true);
    };
  }, [steps]);
  return frame;
}
