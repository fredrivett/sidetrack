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
