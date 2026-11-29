import { describe, expect, it } from "vitest";
import { itemPath, listPath, spacePath } from "./links";

describe("links", () => {
  it("name an item, a list and a Space by id, escaped", () => {
    expect(itemPath("V1StGXR8_Z5jdHi6B-myT")).toBe("/item/V1StGXR8_Z5jdHi6B-myT");
    expect(itemPath("a/b c")).toBe("/item/a%2Fb%20c");
    expect(listPath("TB4wtOWA7qLM")).toBe("/board?p=TB4wtOWA7qLM");
    expect(listPath("a&b")).toBe("/board?p=a%26b");
    expect(spacePath("sp1")).toBe("/settings/spaces#space-sp1");
  });
});
