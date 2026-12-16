import { describe, expect, it } from "vitest";
import { pasteLines } from "./pasteLines";

// Pasted into an empty line.
const paste = (text: string) => pasteLines("", 0, 0, text);

describe("pasteLines", () => {
  it("leaves one line to paste as usual", () => {
    expect(paste("Buy milk")).toBeNull();
    expect(paste("")).toBeNull();
  });

  it("leaves a paste that's one line once blanks are gone to paste as usual", () => {
    expect(paste("Buy milk\n")).toBeNull();
    expect(paste("\n\n  Buy milk  \n\n")).toBeNull();
    expect(paste("\n\n")).toBeNull();
  });

  it.each([
    ["Unix", "Milk\nEggs\nBread"],
    ["Windows", "Milk\r\nEggs\r\nBread"],
    ["old Mac", "Milk\rEggs\rBread"],
    ["mixed", "Milk\r\nEggs\nBread"],
    ["Unicode line and paragraph separators", "Milk\u2028Eggs\u2029Bread"],
    ["next line and form feed", "Milk\u0085Eggs\fBread"],
    ["vertical tab", "Milk\vEggs\vBread"],
  ])("splits %s line breaks", (_, text) => {
    expect(paste(text)).toEqual(["Milk", "Eggs", "Bread"]);
  });

  it("counts \\r\\n as one break, not two with a blank between", () => {
    expect(paste("A\r\n\r\nB")).toEqual(["A", "B"]);
  });

  it("drops blank and whitespace-only lines anywhere", () => {
    expect(paste("\n\nMilk\n   \n\t\nEggs\n\n\n")).toEqual(["Milk", "Eggs"]);
  });

  it("drops lines of only invisible characters", () => {
    expect(paste("\ufeffMilk\n\u200b\nEggs\u200b")).toEqual(["Milk", "Eggs"]);
  });

  it("keeps the joiners that hold an emoji together, but drops a line of only joiners", () => {
    const family = "\u{1F468}\u200d\u{1F469}\u200d\u{1F467}";
    expect(paste(`${family} photos\n\u200d\u200c\nEggs`)).toEqual([`${family} photos`, "Eggs"]);
  });

  it("leaves the spacing typed around the caret as it was", () => {
    expect(pasteLines("Buy  the ", 9, 9, "milk\neggs")).toEqual(["Buy  the milk", "eggs"]);
  });

  it("trims each line and squeezes its spacing", () => {
    expect(paste("  Milk  \n\tEggs\tand   ham  ")).toEqual(["Milk", "Eggs and ham"]);
  });

  it("takes off bullets, numbers and checkboxes", () => {
    expect(
      paste(
        [
          "- Milk",
          "* Eggs",
          "+ Bread",
          "• Butter",
          "– Jam",
          "1. Tea",
          "12) Coffee",
          "- [ ] Rice",
          "- [x] Beans",
          "[X] Oats",
        ].join("\n"),
      ),
    ).toEqual(["Milk", "Eggs", "Bread", "Butter", "Jam", "Tea", "Coffee", "Rice", "Beans", "Oats"]);
  });

  it("drops lines of only a bullet", () => {
    expect(paste("- Milk\n-\n• \n- [ ]\nEggs")).toEqual(["Milk", "Eggs"]);
  });

  it("keeps what only looks like a marker", () => {
    expect(paste("-5°C freezer check\n*nix setup\n2024 taxes\n3.5 hours")).toEqual([
      "-5°C freezer check",
      "*nix setup",
      "2024 taxes",
      "3.5 hours",
    ]);
  });

  it("takes off one marker, not the dash in the title", () => {
    expect(paste("- Call Sam - about the van\n- - Odd one")).toEqual(["Call Sam - about the van", "- Odd one"]);
  });

  it("keeps the order and duplicates as pasted", () => {
    expect(paste("B\nA\nB")).toEqual(["B", "A", "B"]);
  });

  it("starts the first line with what's typed before the caret", () => {
    expect(pasteLines("Buy ", 4, 4, "milk\neggs")).toEqual(["Buy milk", "eggs"]);
  });

  it("ends the last line with what's after the caret", () => {
    expect(pasteLines("Buy  today", 4, 4, "milk\neggs")).toEqual(["Buy milk", "eggs today"]);
  });

  it("takes the first pasted line's bullet off before joining it to what's typed", () => {
    expect(pasteLines("Buy ", 4, 4, "- milk\n- eggs")).toEqual(["Buy milk", "eggs"]);
  });

  it("pastes at the caret as is, adding no space", () => {
    expect(pasteLines("Bu", 2, 2, "y\nmilk")).toEqual(["Buy", "milk"]);
  });

  it("replaces the selection", () => {
    expect(pasteLines("Buy THIS now", 4, 8, "milk\neggs")).toEqual(["Buy milk", "eggs now"]);
  });

  it("drops a blank first or last line, keeping what's typed as its own line", () => {
    expect(pasteLines("Buy", 3, 3, "\nmilk\neggs\n")).toEqual(["Buy", "milk", "eggs"]);
  });

  it("joins a single pasted line to what's typed when the rest is blank", () => {
    // One title in the end: pasted as usual, so the input keeps it to edit.
    expect(pasteLines("Buy ", 4, 4, "milk\n\n")).toBeNull();
  });

  it("keeps @handles and #labels for the line to read", () => {
    expect(paste("Call @sam\nBook van #errands")).toEqual(["Call @sam", "Book van #errands"]);
  });
});
