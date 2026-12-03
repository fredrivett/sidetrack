"use client";

import { useEffect } from "react";
import { inMacApp, startWindowDrag, titleBarDoubleClick } from "./native-bridge";

// What's pressed on the board's header but isn't the header's background.
const CONTROL = 'a, button, input, textarea, select, label, [role="button"], [role="tab"], [data-slot="button"], [contenteditable]';

// In the Mac app's main window, the board's header (or, on other pages, the
// strip at the top, layout.tsx) is the window's title bar (globals.css,
// BoardWindow.swift). WKWebView has no -webkit-app-region, so pressing its
// empty parts asks the app to drag the window, and double-clicking them to
// zoom or minimise it, as a title bar would. Nothing outside the app.
export function MacTitleBar() {
  useEffect(() => {
    if (!inMacApp()) return;
    function onMouseDown(event: MouseEvent) {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const bar = event.target.closest("[data-board-header], [data-titlebar-drag]");
      if (!bar || event.target.closest(CONTROL)) return;
      // No text selection or focus change, as on a title bar.
      event.preventDefault();
      if (event.detail === 2) titleBarDoubleClick();
      else startWindowDrag();
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);
  return null;
}
