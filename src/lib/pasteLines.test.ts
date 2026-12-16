import { describe, expect, it } from "vitest";
import { pasteLines as parse } from "./pasteLines";

// The titles a paste adds, for the tests about the text alone.
const pasteLines = (...args: Parameters<typeof parse>) => parse(...args)?.map((l) => l.text) ?? null;
// Pasted into an empty line.
const paste = (text: string) => pasteLines("", 0, 0, text);
// Pasted into an empty line, each line's title and whether it's ticked off.
const ticked = (text: string) => parse("", 0, 0, text)?.map((l) => [l.text, l.done]) ?? null;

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

  it("ticks off a line whose Markdown box is ticked, and leaves an empty box's open", () => {
    expect(ticked("- [x] Milk\n- [ ] Eggs\n* [X] Bread\n[] Jam\nTea")).toEqual([
      ["Milk", true],
      ["Eggs", false],
      ["Bread", true],
      ["Jam", false],
      ["Tea", false],
    ]);
  });

  it("ticks off a line starting with a tick emoji, with or without a space", () => {
    expect(
      ticked("\u2705Donaghy\u2019s\n\u2705 Rivett parents\n\u2714\ufe0f Holz\n\u2611\ufe0fRoss\n\u2713 Begins\nNico"),
    ).toEqual([
      ["Donaghy\u2019s", true],
      ["Rivett parents", true],
      ["Holz", true],
      ["Ross", true],
      ["Begins", true],
      ["Nico", false],
    ]);
  });

  it("takes a cross or an empty box off, leaving the line open", () => {
    expect(ticked("\u274c Olly & Fran\n\u2610 Barry\n\u2b1c Ji\n\u2717 Pixel\n- \u2718 Noa")).toEqual([
      ["Olly & Fran", false],
      ["Barry", false],
      ["Ji", false],
      ["Pixel", false],
      ["Noa", false],
    ]);
  });

  it("reads a tick or cross at the end of a line as its box", () => {
    expect(ticked("Milk \u2705\nEggs\u274c\nBread")).toEqual([
      ["Milk", true],
      ["Eggs", false],
      ["Bread", false],
    ]);
  });

  it("keeps a tick inside the title, and only takes one box off", () => {
    expect(ticked("Check \u2705 works\n\u2705 \u2705 twice")).toEqual([
      ["Check \u2705 works", false],
      ["\u2705 twice", true],
    ]);
  });

  it("drops lines of only a box", () => {
    expect(ticked("\u2705 Milk\n\u2705\n- [x]\n\u274c\n\u2705\u200d\n[x] \u200c\nEggs")).toEqual([
      ["Milk", true],
      ["Eggs", false],
    ]);
  });

  it("reads a box after a bullet or a number", () => {
    expect(ticked("- \u2705 Milk\n1. [x] Eggs\n2) [ ] Bread\n\u2022 \u274c Jam")).toEqual([
      ["Milk", true],
      ["Eggs", true],
      ["Bread", false],
      ["Jam", false],
    ]);
  });

  it("needs a space or the line's end after a Markdown box, so it isn't read in a title", () => {
    expect(ticked("[x]Milk\n[ ]Eggs")).toEqual([
      ["[x]Milk", false],
      ["[ ]Eggs", false],
    ]);
  });

  it("reads a tick with its emoji variation selector at either end", () => {
    expect(ticked("\u2714\ufe0fMilk\nEggs \u2714\ufe0f\nBread \u2611\ufe0f")).toEqual([
      ["Milk", true],
      ["Eggs", true],
      ["Bread", true],
    ]);
  });

  it("reads ticks across Windows line breaks and blank lines", () => {
    expect(ticked("\u2705 Milk\r\n\r\n- [ ] Eggs\r\n")).toEqual([
      ["Milk", true],
      ["Eggs", false],
    ]);
  });

  it("leaves a single ticked line to paste as usual, box and all", () => {
    expect(parse("", 0, 0, "\u2705 Milk")).toBeNull();
    expect(parse("", 0, 0, "- [x] Milk\n\n")).toBeNull();
  });

  it("joins typed text onto a ticked first line, which stays ticked", () => {
    expect(parse("Buy ", 4, 4, "\u2705 milk\neggs")).toEqual([
      { text: "Buy milk", done: true },
      { text: "eggs", done: false },
    ]);
  });

  it("keeps @handles and #labels for the line to read", () => {
    expect(paste("Call @sam\nBook van #errands")).toEqual(["Call @sam", "Book van #errands"]);
  });
});
