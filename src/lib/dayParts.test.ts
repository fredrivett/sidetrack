import { describe, expect, it } from "vitest";
import { partOfDay, shownPart } from "./dayParts";

const at = (h: number, m = 0) => new Date(2026, 11, 7, h, m);

describe("parts of the day", () => {
  it("turns over at 4am, noon and 6pm, the evening running past midnight", () => {
    expect(partOfDay(at(0, 30))).toBe("evening");
    expect(partOfDay(at(3, 59))).toBe("evening");
    expect(partOfDay(at(4))).toBe("morning");
    expect(partOfDay(at(11, 59))).toBe("morning");
    expect(partOfDay(at(12))).toBe("afternoon");
    expect(partOfDay(at(17, 59))).toBe("afternoon");
    expect(partOfDay(at(18))).toBe("evening");
  });

  it("shows an item in its part until that's passed, then in the part it is now", () => {
    expect(shownPart(undefined, "afternoon")).toBe("afternoon");
    expect(shownPart("evening", "afternoon")).toBe("evening");
    expect(shownPart("afternoon", "afternoon")).toBe("afternoon");
    expect(shownPart("morning", "afternoon")).toBe("afternoon");
  });
});
