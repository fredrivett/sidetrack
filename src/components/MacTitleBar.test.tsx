// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MacTitleBar } from "./MacTitleBar";
import type { NativeMessage } from "./native-bridge";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

/** The board's header, with a link and a button in it, and the title bar. */
function header() {
  return render(
    <>
      <MacTitleBar />
      <div data-board-header data-testid="header">
        <span data-testid="text">Sidetrack</span>
        <a href="/board" data-testid="link">
          <span data-testid="in-link">Board</span>
        </a>
        <button type="button" data-testid="button">
          Notifications
        </button>
      </div>
      <p data-testid="page">The page</p>
    </>,
  );
}

describe("MacTitleBar", () => {
  it("drags the window from the header's empty parts, and double-clicks them", () => {
    const sent: NativeMessage[] = [];
    window.webkit = { messageHandlers: { sidetrack: { postMessage: (m) => sent.push(m) } } };
    const { getByTestId } = header();
    fireEvent.mouseDown(getByTestId("header"), { button: 0, detail: 1 });
    fireEvent.mouseDown(getByTestId("text"), { button: 0, detail: 1 });
    fireEvent.mouseDown(getByTestId("header"), { button: 0, detail: 2 });
    expect(sent).toEqual([{ type: "startWindowDrag" }, { type: "startWindowDrag" }, { type: "titleBarDoubleClick" }]);
  });

  it("leaves the header's controls, the rest of the page and other buttons alone", () => {
    const sent: NativeMessage[] = [];
    window.webkit = { messageHandlers: { sidetrack: { postMessage: (m) => sent.push(m) } } };
    const { getByTestId } = header();
    fireEvent.mouseDown(getByTestId("link"), { button: 0, detail: 1 });
    fireEvent.mouseDown(getByTestId("in-link"), { button: 0, detail: 2 });
    fireEvent.mouseDown(getByTestId("button"), { button: 0, detail: 1 });
    fireEvent.mouseDown(getByTestId("page"), { button: 0, detail: 1 });
    fireEvent.mouseDown(getByTestId("header"), { button: 2, detail: 1 });
    expect(sent).toEqual([]);
  });

  it("does nothing outside the app", () => {
    const { getByTestId } = header();
    // Not cancelled, so text can be selected as usual.
    expect(fireEvent.mouseDown(getByTestId("header"), { button: 0, detail: 1 })).toBe(true);
  });
});
