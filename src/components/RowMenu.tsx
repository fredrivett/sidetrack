"use client";

import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";

/**
 * Which row or card the board's one right-click menu is for, and whether
 * it's open. A board has hundreds of rows, and a menu each cost more to
 * mount and re-render than the rows themselves, so the board has one
 * (RowMenus), and only the row or card it's for renders its items
 * (useRowMenu, useCardMenu).
 */
function createRowMenuStore() {
  let row: Element | null = null;
  let open = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    get: () => ({ row, open }),
    forRow(el: Element | null) {
      row = el;
      emit();
    },
    setOpen(next: boolean) {
      open = next;
      emit();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type RowMenuStore = ReturnType<typeof createRowMenuStore>;

const RowMenuContext = createContext<RowMenuStore | null>(null);

const noRowMenu = () => () => {};

/**
 * The board's right-click menu, around everything that shows item rows.
 * A right-click on a row (data-item-row), or else on a card around it that
 * has a menu (data-menu: a list, a Space's tray, someone's day), opens it
 * for the innermost one; anywhere else keeps the browser's own menu. A card
 * holding a save (aria-busy) opens nothing, as its ⋯ won't. Without hover
 * (touch) it's off, as every right-click menu is: tapping a row opens its
 * detail dialog, and a card has its ⋯, with the same actions.
 */
export function RowMenus({ children }: { children: ReactNode }) {
  const [store] = useState(createRowMenuStore);
  // Picks the row before Base UI's own handler opens the menu. For anything
  // that isn't a row it skips that handler, and the trigger's document
  // listener that hides the browser's menu, so links, text and fields keep
  // theirs. Next hydrates React onto the document itself, so that listener
  // sits on the same node as React's: only stopImmediatePropagation stops
  // it, and it can because React's was added first, at hydration, before
  // Base UI's effect added its own. A touch's long press has no document
  // listener to stop, and stopping a touchstart would also stop the board's
  // own, such as pulling down to search (PullToSearch).
  function pickRow(e: React.SyntheticEvent & { preventBaseUIHandler?: () => void }) {
    const row = e.target instanceof Element ? e.target.closest("[data-item-row], [data-menu]") : null;
    if (!row) {
      e.preventBaseUIHandler?.();
      if (e.type === "contextmenu") {
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
      }
      return;
    }
    // Held: no menu, nor the browser's, which the trigger still hides.
    if (row.matches("[data-menu][aria-busy=true]")) return e.preventBaseUIHandler?.();
    store.forRow(row);
  }
  return (
    <RowMenuContext value={store}>
      <ContextMenu onOpenChange={(open) => store.setOpen(open)}>
        <ContextMenuTrigger
          render={<div className="contents" />}
          onContextMenu={pickRow}
          onTouchStart={pickRow}
          // Base UI's trigger turns off iOS's long-press callout; leave it on
          // for links on the board, and the rows turn it off themselves.
          style={{ WebkitTouchCallout: "inherit" }}
        >
          {children}
        </ContextMenuTrigger>
      </ContextMenu>
    </RowMenuContext>
  );
}

/**
 * Whether the board's right-click menu is this row's: null if not, else
 * whether it's open. The row renders the menu's items while it's its own.
 */
export function useRowMenu(row: RefObject<Element | null>): { open: boolean } | null {
  return useMenuFor((el) => el === row.current);
}

/**
 * The same for a card with a menu, by its data-menu key, such as
 * `list:<id>`. It renders the menu's items outside the card, as a row does,
 * so clicks in them don't reach the card's own handlers.
 */
export function useCardMenu(key: string): { open: boolean } | null {
  return useMenuFor((el) => el.getAttribute("data-menu") === key);
}

function useMenuFor(isMine: (el: Element) => boolean): { open: boolean } | null {
  const store = useContext(RowMenuContext);
  const state = useSyncExternalStore(
    store?.subscribe ?? noRowMenu,
    () => {
      const s = store?.get();
      return !s?.row || !isMine(s.row) ? 0 : s.open ? 2 : 1;
    },
    () => 0,
  );
  return state === 0 ? null : { open: state === 2 };
}
