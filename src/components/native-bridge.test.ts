// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  closePanel,
  inMacApp,
  type NativeMessage,
  onShown,
  openItem,
  resizePanel,
  SHOWN_EVENT,
  setBadge,
  startWindowDrag,
  titleBarDoubleClick,
} from "./native-bridge";

/** Stands in for the Mac app's message handler; returns what it's sent. */
function inTheApp() {
  const sent: NativeMessage[] = [];
  window.webkit = { messageHandlers: { sidetrack: { postMessage: (m) => sent.push(m) } } };
  return sent;
}

afterEach(() => {
  delete window.webkit;
});

describe("native-bridge", () => {
  it("knows it's in the Mac app by its message handler", () => {
    expect(inMacApp()).toBe(false);
    // Safari has window.webkit too, without Sidetrack's handler.
    window.webkit = { messageHandlers: {} };
    expect(inMacApp()).toBe(false);
    inTheApp();
    expect(inMacApp()).toBe(true);
  });

  it("sends nothing outside the app, so the caller does what a page would", () => {
    expect(setBadge(3)).toBe(false);
    expect(closePanel()).toBe(false);
    expect(openItem("9yvYQ2cjRAbb")).toBe(false);
    expect(resizePanel(420)).toBe(false);
    expect(startWindowDrag()).toBe(false);
    expect(titleBarDoubleClick()).toBe(false);
  });

  it("sends the app the messages its Swift side decodes", () => {
    const sent = inTheApp();
    expect(setBadge(3)).toBe(true);
    expect(setBadge(0)).toBe(true);
    expect(closePanel()).toBe(true);
    expect(openItem("9yvYQ2cjRAbb")).toBe(true);
    expect(resizePanel(420)).toBe(true);
    expect(startWindowDrag()).toBe(true);
    expect(titleBarDoubleClick()).toBe(true);
    expect(sent).toEqual([
      { type: "setBadge", count: 3 },
      { type: "setBadge", count: 0 },
      { type: "closePanel" },
      { type: "openItem", id: "9yvYQ2cjRAbb" },
      { type: "resize", height: 420 },
      { type: "startWindowDrag" },
      { type: "titleBarDoubleClick" },
    ]);
  });

  it("hears each time the app shows the page, until it stops listening", () => {
    let shown = 0;
    const stop = onShown(() => shown++);
    // What WebPage.didShow evaluates.
    window.dispatchEvent(new Event(SHOWN_EVENT));
    window.dispatchEvent(new Event("sidetrack:shown"));
    expect(shown).toBe(2);
    stop();
    window.dispatchEvent(new Event(SHOWN_EVENT));
    expect(shown).toBe(2);
  });
});
