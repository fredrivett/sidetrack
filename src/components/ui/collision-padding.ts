"use client";

import { createContext, useContext } from "react";

/** Base UI's `collisionPadding`: how far popups keep from the edges of the
 * room they have, each side's edge moved in by as much, or out if negative. */
export type CollisionPadding =
  | number
  | { top?: number; right?: number; bottom?: number; left?: number };

/**
 * The `collisionPadding` every popover, menu, combobox list and tooltip
 * positions with (their Positioners in `ui/`). Unset, Base UI's default:
 * 5px in from the viewport's edges. The Mac app's quick-add panel sets it to
 * let them reach below its window, onto the screen under it (QuickAdd's
 * useMenuRoom).
 */
export const CollisionPaddingContext = createContext<CollisionPadding | undefined>(undefined);

export function useCollisionPadding(): CollisionPadding | undefined {
  return useContext(CollisionPaddingContext);
}
