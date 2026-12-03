"use client";

import { useEffect } from "react";
import { drawsWithGpu, NO_GPU_STORAGE_KEY } from "@/lib/device";

// Marks <html data-no-gpu> when the browser draws without a graphics card,
// such as Chrome with graphics acceleration turned off. It then redraws a
// backdrop blur on the CPU whenever anything on screen changes, a caret
// blink included, so typing in a dialog lagged by up to a second a key:
// globals.css swaps dialogs' blur for a plain dim there. The answer is
// remembered in localStorage, and the root layout's inline script restores
// the mark before first paint, so a dialog open as the page loads (New item
// comes back open after a reload) doesn't start blurred and then switch.
// Checked again on every load, so turning acceleration back on brings the
// blur back on the next one; this load keeps its mark, never switching an
// open dialog back.
export function NoGpu() {
  useEffect(() => {
    function check() {
      const noGpu = !drawsWithGpu();
      if (noGpu) document.documentElement.dataset.noGpu = "";
      try {
        if (noGpu) localStorage.setItem(NO_GPU_STORAGE_KEY, "1");
        else localStorage.removeItem(NO_GPU_STORAGE_KEY);
      } catch {
        // Storage blocked: the mark still applies for this page load.
      }
    }
    // Safari has no requestIdleCallback. A busy page still checks within a
    // second, before someone is likely to be typing in a dialog.
    if (!window.requestIdleCallback) {
      const id = setTimeout(check);
      return () => clearTimeout(id);
    }
    const id = requestIdleCallback(check, { timeout: 1000 });
    return () => cancelIdleCallback(id);
  }, []);
  return null;
}
