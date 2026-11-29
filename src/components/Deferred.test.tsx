// @vitest-environment jsdom
import { type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Deferred, DeferringView } from "./Deferred";

// Not act(), which would run everything a commit leaves for later: what's
// on the page after a flushSync is what the first paint shows.
let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  root.unmount();
  document.body.innerHTML = "";
});

const paint = (ui: ReactNode) => flushSync(() => root.render(ui));
const later = () => new Promise((resolve) => setTimeout(resolve, 50));

/** What's on the page: rendered, and not in a hidden Activity. */
const showing = () =>
  [...document.querySelectorAll("span")]
    .filter((el) => !el.closest('[style*="display: none"]'))
    .map((el) => el.textContent);

/** A view of parts, as the board's lists; `added` is a part to mount with them. */
const view = (added?: ReactNode) => (
  <DeferringView>
    <Deferred eager>
      <span>on screen</span>
    </Deferred>
    <Deferred eager={false}>
      <span>off screen</span>
    </Deferred>
    <Deferred eager={false} now={() => true}>
      <span>comes back to</span>
    </Deferred>
    {added}
  </DeferringView>
);

it("leaves what's off screen out of each first paint of a view, then brings it in", async () => {
  paint(view());
  expect(showing()).toEqual(["on screen", "comes back to"]);
  await later();
  expect(showing()).toEqual(["on screen", "off screen", "comes back to"]);

  // Switched away and back: the view comes up again, so it waits again.
  paint(<p>another view</p>);
  paint(view());
  expect(showing()).toEqual(["on screen", "comes back to"]);
  await later();
  expect(showing()).toEqual(["on screen", "off screen", "comes back to"]);
});

it("shows a part added once the view is up at once", async () => {
  paint(view());
  await later();
  paint(
    view(
      <Deferred eager={false}>
        <span>added later</span>
      </Deferred>,
    ),
  );
  expect(showing()).toContain("added later");
});
