// The one place the web app talks to Sidetrack's Mac app, which shows
// /quick-add in a floating panel opened by a global hotkey, and the board in
// its window (each a WKWebView). The app listens on
// `window.webkit.messageHandlers.sidetrack`; in an ordinary browser there's
// no such handler and these return false, so the caller does what a page
// would instead. The app tells the page it's been shown with the
// `sidetrack:shown` event (onShown).

/** What the page can ask of the Mac app. Its Swift side mirrors this union. */
export type NativeMessage =
  /** Hide the panel: the item was added, or New item was closed. */
  | { type: "closePanel" }
  /**
   * Open an item, the one just added or one Jev pointed at. The app opens
   * `<server>/item/<id>` itself: the page never hands it a URL to open, and
   * an id, unlike a ref, names one item for everyone.
   */
  | { type: "openItem"; id: string }
  /** The Dock icon's badge: the board's unread notifications, none at 0. A
   * whole number from 0 to 1,000,000; the app ignores anything else. It
   * takes it only from its main window, not the panel. */
  | { type: "setBadge"; count: number }
  /**
   * Quick add's dialog, with its margin, is `height` CSS pixels tall: the app
   * sizes its panel to it, keeping the panel's top where it is and on screen.
   * More than 0 and at most 10,000; the app ignores anything else, and takes
   * it only from the panel. While one of its menus or popovers is open and
   * reaches below that, `overflow` says how far, as many CSS pixels: the app
   * makes the window that much taller, clear under the dialog's card, so the
   * menu shows over the desktop. At least 0 and at most 10,000; absent
   * otherwise, and ignored by app versions from before it.
   */
  | { type: "resize"; height: number; overflow?: number }
  /** The board's header was pressed on its empty part: the app drags its
   * window, as by a title bar. Only from the main window. */
  | { type: "startWindowDrag" }
  /** The board's header was double-clicked on its empty part: the app does
   * what the user's macOS setting says double-clicking a title bar does
   * (zoom, minimise or nothing). Only from the main window. */
  | { type: "titleBarDoubleClick" };

type MessageHandler = { postMessage(message: NativeMessage): void };

declare global {
  interface Window {
    webkit?: { messageHandlers?: { sidetrack?: MessageHandler } };
  }
}

function handler() {
  return typeof window === "undefined" ? undefined : window.webkit?.messageHandlers?.sidetrack;
}

/**
 * Whether the page is in the Mac app, by its message handler rather than the
 * user agent, which is Safari's. For what a WKWebView can't do, such as Web
 * Push and service workers. False on the server and before hydration, so
 * read it in an effect.
 */
export function inMacApp(): boolean {
  return handler() !== undefined;
}

/** Sends `message` to the Mac app; false outside it. */
function post(message: NativeMessage): boolean {
  const sidetrack = handler();
  if (!sidetrack) return false;
  sidetrack.postMessage(message);
  return true;
}

/** Hides the Mac app's panel; false outside it. */
export function closePanel(): boolean {
  return post({ type: "closePanel" });
}

/** Has the Mac app open the item with this id; false outside it. */
export function openItem(id: string): boolean {
  return post({ type: "openItem", id });
}

/** Shows `count` on the Mac app's Dock icon, none at 0; false outside it. */
export function setBadge(count: number): boolean {
  return post({ type: "setBadge", count });
}

/** Has the Mac app size its quick-add panel to `height`, and its window
 * `overflow` taller for an open menu; false outside it. */
export function resizePanel(height: number, overflow = 0): boolean {
  return post(overflow > 0 ? { type: "resize", height, overflow } : { type: "resize", height });
}

/** Has the Mac app drag its window by the title bar; false outside it. */
export function startWindowDrag(): boolean {
  return post({ type: "startWindowDrag" });
}

/** Has the Mac app act on a title bar double-click; false outside it. */
export function titleBarDoubleClick(): boolean {
  return post({ type: "titleBarDoubleClick" });
}

/** What the Mac app dispatches on `window` each time it shows the page's
 * window (WebPage.didShow): a page loaded out of sight, such as quick add's,
 * sets its focus then. */
export const SHOWN_EVENT = "sidetrack:shown";

/** What the app says as it shows the page. `room`: for quick add's panel,
 * how far the screen's usable part reaches below the panel's top, in CSS
 * pixels, which its menus may use (QuickAdd's useMenuRoom). Absent for the
 * board, and from app versions before it. */
export type Shown = { room?: number };

/** Calls `listener` each time the Mac app shows the page; returns what stops
 * it. Never called in a browser. */
export function onShown(listener: (shown: Shown) => void): () => void {
  function shown(event: Event) {
    const room = event instanceof CustomEvent ? event.detail?.room : undefined;
    listener(
      typeof room === "number" && Number.isFinite(room) && room > 0 && room <= 10_000
        ? { room }
        : {},
    );
  }
  window.addEventListener(SHOWN_EVENT, shown);
  return () => window.removeEventListener(SHOWN_EVENT, shown);
}
