// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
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
  it("focuses an input before opening, so iOS raises the keyboard within the gesture", () => {
    let focusedOnOpen: Element | null = null;
    const onOpen = vi.fn(() => {
      focusedOnOpen = document.activeElement;
    });
    render(<PullToSearch onOpen={onOpen} />);

    pull(120);

    expect(onOpen).toHaveBeenCalledOnce();
    expect(focusedOnOpen).toBeInstanceOf(HTMLInputElement);
    // Once the palette takes focus, the stand-in is gone, so closing the
    // palette can't hand focus (and the keyboard) back to it.
    (focusedOnOpen as unknown as HTMLInputElement).blur();
    expect(document.querySelector("input")).toBeNull();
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
    // Drops the focus stand-in, as the palette taking focus would.
    (document.activeElement as HTMLElement).blur();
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
