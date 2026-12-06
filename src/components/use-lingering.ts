"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";

/** How long an item that's left a view stays once the viewer is done with it. */
export const LINGER_MS = 1500;

/**
 * The items the viewer is busy with: the row under the pointer or the
 * arrow keys' selection, one whose menu is open, or the one whose dialog is.
 * Each stays held for LINGER_MS after the last of them lets go. A store, so
 * moving the pointer across rows re-renders nothing (useLingering reads
 * only the items that would leave).
 */
export function createHolds() {
  const counts = new Map<string, number>();
  const letting = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    isHeld: (id: string) => counts.has(id) || letting.has(id),
    /** Holds `id` until the returned function lets go. */
    hold(id: string) {
      const was = counts.has(id) || letting.has(id);
      clearTimeout(letting.get(id));
      letting.delete(id);
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (!was) emit();
      return () => {
        const left = (counts.get(id) ?? 1) - 1;
        if (left > 0) return void counts.set(id, left);
        counts.delete(id);
        letting.set(
          id,
          setTimeout(() => {
            letting.delete(id);
            emit();
          }, LINGER_MS),
        );
      };
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type Holds = ReturnType<typeof createHolds>;

/** The board's holds. Null outside it, where nothing lingers. */
export const HoldsContext = createContext<Holds | null>(null);

/** Holds `ids` while `on`. */
export function useHold(ids: readonly string[], on: boolean) {
  const holds = useContext(HoldsContext);
  const key = ids.join(" ");
  useEffect(() => {
    if (!holds || !on || !key) return;
    const lets = key.split(" ").map((id) => holds.hold(id));
    return () => lets.forEach((letGo) => letGo());
  }, [holds, on, key]);
}

/** The items a view keeps showing though they've left it (useLingering). */
export const LingeringContext = createContext<ReadonlySet<string>>(new Set());

const noHolds = () => () => {};

/**
 * What a view shows: `shown`, its items by where they go, except that one
 * the viewer is busy with (held) keeps the place it had, so a change that
 * moves it, such as a new due date, or takes it out of the view, such as
 * giving it to someone else, doesn't snatch it away mid-edit. A lingering
 * item takes its parent and sub-items that moved or left with it, so it
 * keeps its place under or over them. Items that move while nobody holds
 * them go at once.
 */
export function useLingering<T>(
  shown: ReadonlyMap<string, T>,
  parentOf: (id: string) => string | null | undefined,
): { displayed: ReadonlyMap<string, T>; lingering: ReadonlySet<string> } {
  const holds = useContext(HoldsContext);
  const [before, setBefore] = useState<ReadonlyMap<string, T>>(shown);
  // Moved or gone: no longer where it was shown.
  const left = [...before.keys()].filter((id) => shown.get(id) !== before.get(id));
  const heldKey = useSyncExternalStore(
    holds?.subscribe ?? noHolds,
    () => (holds ? left.filter((id) => holds.isHeld(id)).join(" ") : ""),
    () => "",
  );
  const kept = new Set(heldKey ? heldKey.split(" ") : []);
  // Its family goes with it, whichever side of it they're on.
  for (let grew = true; grew; ) {
    grew = false;
    for (const id of left) {
      if (kept.has(id)) continue;
      const parent = parentOf(id);
      if ((parent && kept.has(parent)) || [...kept].some((k) => parentOf(k) === id)) {
        kept.add(id);
        grew = true;
      }
    }
  }
  // The same set while the same items linger, for LingeringContext's rows.
  const lingeringKey = [...kept].sort().join(" ");
  const lingering = useMemo(() => new Set(lingeringKey ? lingeringKey.split(" ") : []), [lingeringKey]);
  const displayed = new Map(shown);
  for (const id of lingering) displayed.set(id, before.get(id) as T);
  // Kept from render to render, as React's derived state is.
  if (displayed.size !== before.size || [...displayed].some(([id, v]) => before.get(id) !== v)) {
    setBefore(displayed);
  }
  return { displayed, lingering };
}
