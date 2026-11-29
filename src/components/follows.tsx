"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { setFollowingAction } from "@/app/actions";
import type { Item } from "@/core/schema";
import { runAction } from "./run-action";

/**
 * The items the viewer follows, and Follow/Unfollow for them. Optimistic,
 * like ticking: the menu shows the new state at once, and goes back with a
 * toast if the save fails. A store each row reads its own item from
 * (useFollowing), as RowMenus is: adding an item or commenting follows it,
 * and a context of the whole set would re-render every row for that.
 */
function createFollowsStore(initial: string[]) {
  let followed = new Set(initial);
  // Choices made since this page loaded, before the server says so.
  const chosen = new Map<string, boolean>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    isFollowing: (id: string) => chosen.get(id) ?? followed.has(id),
    setFollowed(ids: string[]) {
      followed = new Set(ids);
      emit();
    },
    setFollowing(item: Item, following: boolean) {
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

export function FollowsProvider({
  followedItemIds,
  children,
}: {
  followedItemIds: string[];
  children: ReactNode;
}) {
  const [store] = useState(() => createFollowsStore(followedItemIds));
  // Before paint, so a row the server now says is followed shows it as the
  // rest of the refresh does.
  useLayoutEffect(() => store.setFollowed(followedItemIds), [store, followedItemIds]);
  return <FollowsContext value={store}>{children}</FollowsContext>;
}

/** Whether the viewer follows `itemId`, and Follow/Unfollow; null outside the board. */
export function useFollowing(itemId: string): {
  following: boolean;
  setFollowing: (item: Item, following: boolean) => void;
} | null {
  const store = useContext(FollowsContext);
  const following = useSyncExternalStore(
    store?.subscribe ?? noFollows,
    () => store?.isFollowing(itemId) ?? false,
    () => store?.isFollowing(itemId) ?? false,
  );
  return store && { following, setFollowing: store.setFollowing };
}
