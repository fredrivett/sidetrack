// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PullToSearch } from "./PullToSearch";
import { RowMenus } from "./RowMenu";

afterEach(cleanup);

/** Drags one finger straight down `on` (the page by default) by `distance`
 * px and lets go. */
function pull(distance: number, on: Element = document.body) {
  const x = 100;
  const y = 100;
  fireEvent.touchStart(on, { touches: [{ clientX: x, clientY: y }] });
  for (let d = 12; d <= distance; d += 12) {
    fireEvent.touchMove(on, { touches: [{ clientX: x, clientY: y + d }] });
  }
  fireEvent.touchEnd(on, { touches: [] });
}

describe("PullToSearch", () => {
  it("focuses the palette's search field within the release, so iOS raises the keyboard", () => {
    function Board() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <PullToSearch onOpen={() => setOpen(true)} />
          {open && (
            <div role="dialog">
              <input data-slot="command-input" aria-label="Search" />
            </div>
          )}
        </>
      );
    }
    render(<Board />);
    let focused: Element | null = null;
    // Read in the touchend itself: iOS ignores a focus made any later.
    document.addEventListener("touchend", () => (focused = document.activeElement), {
      once: true,
    });

    pull(120);

    expect(focused).toBe(document.querySelector('[data-slot="command-input"]'));
  });

  it("opens from anywhere in the board's right-click menu area, not only its rows", () => {
    // A touch device: no hover, so the right-click menu is off.
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    const onOpen = vi.fn();
    const { getByText } = render(
      <>
        <RowMenus>
          <p>Good morning</p>
        </RowMenus>
        <PullToSearch onOpen={onOpen} />
      </>,
    );

    pull(120, getByText("Good morning"));

    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("doesn't start a pull while the section around the finger is scrolled down", () => {
    const onOpen = vi.fn();
    const { getByText, getByTestId } = render(
      <>
        <div data-testid="outer" style={{ overflowY: "auto" }}>
          <div style={{ overflowY: "auto" }}>
            <p>Lower down</p>
          </div>
        </div>
        <PullToSearch onOpen={onOpen} />
      </>,
    );
    // The page section is scrolled, though the one nearest the finger isn't.
    getByTestId("outer").scrollTop = 200;

    pull(120, getByText("Lower down"));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("neither opens nor focuses anything for a pull short of the threshold", () => {
    const onOpen = vi.fn();
    render(<PullToSearch onOpen={onOpen} />);

    pull(48);

    expect(onOpen).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
    expect(document.querySelector("input")).toBeNull();
  });
});
