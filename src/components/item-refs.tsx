"use client";

import { createContext, type ReactNode, useContext, useMemo } from "react";

// The ref prefixes of the viewer's lists, as their board shows them, so a ref
// written in a comment or description (SDT-42) can link to its item. Empty
// outside the board, where nothing links.
const ItemRefsContext = createContext<readonly string[]>([]);
export const useItemRefPrefixes = () => useContext(ItemRefsContext);

/** Each list's prefix, plus its bare form when the board qualifies it (`alice/SID`), which is how its author wrote it. */
export function ItemRefsProvider({ prefixes, children }: { prefixes: string[]; children: ReactNode }) {
  const key = [...new Set(prefixes.flatMap((p) => [p, p.slice(p.lastIndexOf("/") + 1)]))].filter(Boolean).sort().join("\n");
  // The same array until a prefix changes, as Markdown rebuilds its plugins on it.
  const value = useMemo(() => (key ? key.split("\n") : []), [key]);
  return <ItemRefsContext value={value}>{children}</ItemRefsContext>;
}

/**
 * Opens the item a ref names, in place over whatever's showing, if it's one
 * on the board. `beforeOpen` runs first, only when it is: the dialog the click
 * was in closes itself there. False when it isn't, and the link goes on as
 * a page load, which also asks which when the ref matches in two lists.
 */
export type OpenItemRef = (ref: string, beforeOpen?: () => void) => boolean;

const OpenItemRefContext = createContext<OpenItemRef | null>(null);
export const useOpenItemRef = () => useContext(OpenItemRefContext);

export function OpenItemRefProvider({ open, children }: { open: OpenItemRef; children: ReactNode }) {
  return <OpenItemRefContext value={open}>{children}</OpenItemRefContext>;
}

/** An item's dialog is closed by opening another item from its text, rather than left under it. */
export function CloseOnOpenItemRef({ close, children }: { close: () => void; children: ReactNode }) {
  const outer = useOpenItemRef();
  return (
    <OpenItemRefContext value={outer && ((ref) => outer(ref, close))}>{children}</OpenItemRefContext>
  );
}
