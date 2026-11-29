"use client";

import { useSyncExternalStore } from "react";
import { useCopy } from "@/components/ui/use-copy";

const noSubscribe = () => () => {};

/** Copy the full link to a path of this app (see `@/lib/links`), with `copied` feedback. */
export function useCopyLink(path: string) {
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  return useCopy(`${origin}${path}`);
}
