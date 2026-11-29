import { describe, expect, it } from "vitest";
import { itemPath, itemRefPath, listPath, spacePath, spaceSettingsPath } from "./links";

describe("links", () => {
  it("name an item, a list and a Space by id, escaped", () => {
    expect(itemPath("V1StGXR8_Z5jdHi6B-myT")).toBe("/item/V1StGXR8_Z5jdHi6B-myT");
    expect(itemPath("a/b c")).toBe("/item/a%2Fb%20c");
    expect(itemRefPath("alice/SDT-4")).toBe("/item/alice/SDT-4");
    expect(itemRefPath("a b/SDT-4")).toBe("/item/a%20b/SDT-4");
    expect(listPath("TB4wtOWA7qLM")).toBe("/list/TB4wtOWA7qLM");
    expect(listPath("a/b")).toBe("/list/a%2Fb");
    expect(spacePath("sp1")).toBe("/space/sp1");
    expect(spaceSettingsPath("sp1")).toBe("/settings/spaces#space-sp1");
  });
});
