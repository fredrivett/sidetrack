"use client";

import { useEffect, useRef } from "react";

/** How long between the story's steps. */
export const STORY_PACE = 7_000;
/** How long after the board comes into view the first step plays. */
const FIRST_STEP = 3_000;
/** How much of the board must be in view for a step to play. */
const IN_VIEW = 0.4;
/** A step waits until the visitor has left the board alone this long. */
const QUIET = 4_000;

/**
 * Plays the landing page's story, `play(0)` to `play(steps - 1)`, once the
 * element the returned ref is on is mostly in view: one step every
 * STORY_PACE, and once only. A step waits while the visitor is using the
 * board (a press held, or a press or key in it lately), the board is
 * scrolled mostly out of view or the tab is hidden, so nothing moves under
 * their hand or plays unseen. Without IntersectionObserver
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
    let pressed = false;
    let visible = false;
    let started = false;
    let step = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (document.hidden || !visible || pressed || Date.now() - touched < QUIET) {
        timer = setTimeout(tick, 1_000);
        return;
      }
      latest.current(step++);
      if (step < steps) timer = setTimeout(tick, STORY_PACE);
    };
    // Watched throughout, so a step waits while the board is scrolled away.
    const io = new IntersectionObserver(
      ([entry]) => {
        visible = !!entry?.isIntersecting && entry.intersectionRatio >= IN_VIEW;
        if (!visible || started) return;
        started = true;
        timer = setTimeout(tick, FIRST_STEP);
      },
      { threshold: [0, IN_VIEW] },
    );
    io.observe(el);
    const touch = () => {
      touched = Date.now();
    };
    // A press holds steps until it ends, however long a drag takes.
    const press = () => {
      pressed = true;
      touch();
    };
    const release = () => {
      if (!pressed) return;
      pressed = false;
      touch();
    };
    el.addEventListener("pointerdown", press, true);
    el.addEventListener("keydown", touch, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    return () => {
      io.disconnect();
      clearTimeout(timer);
      el.removeEventListener("pointerdown", press, true);
      el.removeEventListener("keydown", touch, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
    };
  }, [steps]);
  return frame;
}
