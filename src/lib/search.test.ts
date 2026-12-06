import { describe, expect, it } from "vitest";
import { matcher, searchable } from "./search";

const score = (search: string, names: string[], keywords?: string[]) =>
  matcher(search)(searchable(names, keywords));

/** The first names in order of how well `search` matches, leaving out misses. */
const rank = (search: string, entries: [names: string[], keywords?: string[]][]) =>
  entries
    .map(([names, keywords]) => ({ n: names[0], s: score(search, names, keywords) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((r) => r.n);

describe("matcher", () => {
  it("finds words in any order, the last one part-typed", () => {
    expect(score("post launch", ["Write the launch post"])).toBeGreaterThan(0);
    expect(score("launch po", ["Write the launch post"])).toBeGreaterThan(0);
  });

  it("needs every word", () => {
    expect(score("launch zebra", ["Write the launch post"])).toBe(0);
  });

  it("doesn't find a couple of letters in the middle of a word", () => {
    // cmdk's fuzzy match found "th" in "GitHub webhook" and "Go to Archived".
    expect(score("th", ["GitHub webhook"])).toBe(0);
    expect(score("th", ["Go to Archived"])).toBe(0);
    expect(score("th", ["Dark theme"])).toBeGreaterThan(0);
  });

  it("finds longer pieces inside words, and a word's letters in order", () => {
    expect(score("hub", ["GitHub"])).toBeGreaterThan(0);
    expect(score("ntfc", ["Notifications"])).toBeGreaterThan(0);
    // In order, but not from the word's start.
    expect(score("tfc", ["Notifications"])).toBe(0);
  });

  it("finds keywords, below the same word in a name", () => {
    expect(score("toggle", ["Dark theme"], ["toggle"])).toBeGreaterThan(0);
    expect(rank("dark", [[["Night mode"], ["dark"]], [["Dark theme"]]])).toEqual(["Dark theme", "Night mode"]);
  });

  it("puts a name starting with the search first, then whole words before parts of them", () => {
    expect(rank("cal", [[["Recalibrate scales"]], [["Fix calendar"]], [["Fix cal"]], [["Calendar sync"]]])).toEqual([
      "Calendar sync",
      "Fix cal",
      "Fix calendar",
      "Recalibrate scales",
    ]);
    expect(rank("new list", [[["Rename the new list"]], [["New list"]]])).toEqual(["New list", "Rename the new list"]);
  });

  it("finds an item by its ref, the exact one first", () => {
    expect(rank("SID-1", [[["Twelve", "SID-12"]], [["One", "SID-1"]], [["Other", "WRK-1"]]])).toEqual(["One", "Twelve"]);
  });

  it("ignores case and accents", () => {
    expect(score("CAFE", ["Book the café"])).toBeGreaterThan(0);
    // Marks outside Latin's combining block too: Hebrew points.
    expect(score("שלום", ["שָׁלוֹם"])).toBeGreaterThan(0);
  });

  it("matches nothing for an empty search", () => {
    expect(score("  ", ["Anything"])).toBe(0);
  });
});
