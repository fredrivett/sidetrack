// The one place the web app talks to Sidetrack's Mac app, which shows
// /quick-add in a floating panel (a WKWebView) opened by a global hotkey. The
// app listens on `window.webkit.messageHandlers.sidetrack`; in an ordinary
// browser there's no such handler and these return false, so the caller does
// what a page would instead.

/** What the page can ask of the Mac app. Its Swift side mirrors this union. */
export type NativeMessage =
  /** Hide the panel: the item was added, or New item was closed. */
  | { type: "closePanel" }
  /**
   * Open an item, the one just added or one Jev pointed at. The app opens
   * `<server>/item/<id>` itself: the page never hands it a URL to open, and
   * an id, unlike a ref, names one item for everyone.
   */
  | { type: "openItem"; id: string };

type MessageHandler = { postMessage(message: NativeMessage): void };

declare global {
  interface Window {
    webkit?: { messageHandlers?: { sidetrack?: MessageHandler } };
  }
}

/** Sends `message` to the Mac app; false outside it. */
function post(message: NativeMessage): boolean {
  const handler = typeof window === "undefined" ? undefined : window.webkit?.messageHandlers?.sidetrack;
  if (!handler) return false;
  handler.postMessage(message);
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
