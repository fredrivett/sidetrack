"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";
import { setFollowingAction } from "@/app/actions";
import type { BoardItem } from "@/core/boardItems";
import { runAction } from "./run-action";

/**
 * Follow/Unfollow for the board's items, whose own `followed` says whether
 * the viewer follows them (BoardItem). Optimistic, like ticking: the menu
 * shows the new state at once, and goes back with a toast if the save
 * fails. A store of those choices, each row reading its own item's
 * (useFollowing), as RowMenus is.
 */
function createFollowsStore() {
  // Choices made since this page loaded, before the server says so.
  const chosen = new Map<string, boolean>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    chosen: (id: string) => chosen.get(id),
    setFollowing(item: BoardItem, following: boolean) {
      chosen.set(item.id, following);
      emit();
      void runAction(
        setFollowingAction(item.id, following),
        `${following ? "follow" : "unfollow"} “${item.title}”`,
      ).then((ok) => {
        if (ok) return;
        chosen.delete(item.id);
        emit();
      });
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type FollowsStore = ReturnType<typeof createFollowsStore>;

// Null outside the board (the landing page's preview), where there's
// nothing to follow, so the rows leave Follow out.
const FollowsContext = createContext<FollowsStore | null>(null);

const noFollows = () => () => {};

export function FollowsProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createFollowsStore);
  return <FollowsContext value={store}>{children}</FollowsContext>;
}

/** Whether the viewer follows `item`, and Follow/Unfollow; null outside the board. */
export function useFollowing(item: Pick<BoardItem, "id" | "followed">): {
  following: boolean;
  setFollowing: (item: BoardItem, following: boolean) => void;
} | null {
  const store = useContext(FollowsContext);
  const following = useSyncExternalStore(
    store?.subscribe ?? noFollows,
    () => store?.chosen(item.id) ?? item.followed,
    () => store?.chosen(item.id) ?? item.followed,
  );
  return store && { following, setFollowing: store.setFollowing };
}
