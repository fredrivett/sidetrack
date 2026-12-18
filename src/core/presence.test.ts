import { describe, expect, it } from "vitest";
import { isLooking, markLooking } from "./presence";

describe("presence", () => {
  it("looks while any board is open", () => {
    const first = markLooking("presence-open");
    const second = markLooking("presence-open");
    first();
    expect(isLooking("presence-open")).toBe(true);
    second();
    expect(isLooking("presence-open")).toBe(false);
  });

  // The events stream closes a board both when it ends and when the browser
  // aborts, so one board's close can run twice.
  it("closes a board once however often its close runs", () => {
    const first = markLooking("presence-twice");
    const second = markLooking("presence-twice");
    first();
    first();
    expect(isLooking("presence-twice")).toBe(true);
    second();
    expect(isLooking("presence-twice")).toBe(false);
  });
});
