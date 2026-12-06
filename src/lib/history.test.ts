import { describe, expect, it } from "vitest";
import { countHistory } from "./history";

// Three days, each 10 long: day 0 is [100, 110), day 1 [110, 120), day 2 [120, 130).
const bounds = [100, 110, 120, 130];
const row = (createdAt: number, completedAt: number | null = null, cancelled = false) => ({ createdAt, completedAt, cancelled });

describe("countHistory", () => {
  it("counts an item done the day after it was added as open on the first day only", () => {
    expect(countHistory([row(105, 115)], bounds)).toEqual({ done: [0, 1, 0], added: [1, 0, 0], open: [1, 0, 0] });
  });

  it("counts an item added and done on one day as added and done, but never open", () => {
    expect(countHistory([row(111, 119)], bounds)).toEqual({ done: [0, 1, 0], added: [0, 1, 0], open: [0, 0, 0] });
  });

  it("carries items from before the range, open until they close", () => {
    expect(countHistory([row(50), row(50, 125)], bounds)).toEqual({
      done: [0, 0, 1],
      added: [0, 0, 0],
      open: [2, 2, 1],
    });
  });

  it("closes a cancelled item without counting it done", () => {
    expect(countHistory([row(105, 112, true)], bounds)).toEqual({ done: [0, 0, 0], added: [1, 0, 0], open: [1, 0, 0] });
  });

  it("puts a change at a day's very start in that day, not the one before", () => {
    // Added at 110, the start of day 1; closed at 120, the start of day 2.
    expect(countHistory([row(110, 120)], bounds)).toEqual({ done: [0, 0, 1], added: [0, 1, 0], open: [0, 1, 0] });
  });
});
