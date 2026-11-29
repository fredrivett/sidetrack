"use client";

import {
  Activity,
  createContext,
  type ReactNode,
  type RefObject,
  startTransition,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/**
 * Whether the view around a Deferred is still coming up: from when it first
 * renders (the page's first load, or a switch from another view) until it
 * has mounted.
 */
const ComingUp = createContext<RefObject<boolean>>({ current: false });

/** Around a view whose parts off screen can wait (Deferred): new each time it mounts. */
export function DeferringView({ children }: { children: ReactNode }) {
  const comingUp = useRef(true);
  // After its parts' own effects, which run first.
  useEffect(() => {
    comingUp.current = false;
  }, []);
  return <ComingUp value={comingUp}>{children}</ComingUp>;
}

/**
 * A part of a view, such as a list on the board, that waits while the view
 * comes up unless it's `eager` (on screen): it's left out, in a hidden
 * Activity, which the server doesn't render either, and once the view is up
 * it comes in, in a transition. React renders it in slices between frames,
 * so the view shows, and takes a click, without waiting on what's off
 * screen. `now` says, as it mounts, that it's on screen after all (by the
 * list the board scrolls back to), and it renders before the first paint. A part
 * mounted later, once the view is up, renders at once. A part that doesn't
 * wait keeps no Activity, which would otherwise hydrate it last.
 */
export function Deferred({
  eager,
  now,
  children,
}: {
  eager: boolean;
  now?: () => boolean;
  children: ReactNode;
}) {
  const comingUp = useContext(ComingUp);
  const [lazy] = useState(() => !eager && comingUp.current);
  const [shown, setShown] = useState(!lazy);
  // Only as it mounts: `now` may read the browser (sessionStorage), which
  // the server render, and hydrating it, can't.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!shown && now?.()) setShown(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!shown) startTransition(() => setShown(true));
  }, [shown]);
  return lazy ? <Activity mode={shown ? "visible" : "hidden"}>{children}</Activity> : children;
}
