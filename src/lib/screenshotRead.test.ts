import { describe, expect, it } from "vitest";
import { checkScreenshotRead, SCREENSHOT_DESCRIPTION_MAX, SCREENSHOT_TITLE_MAX } from "./screenshotRead";

describe("checkScreenshotRead", () => {
  it("offers a plain title and description, tidied", () => {
    expect(
      checkScreenshotRead(
        { title: "  Fix the  login\nbutton ", description: "The login page's button  overlaps the footer." },
        "fix this",
      ),
    ).toEqual({ title: "Fix the login button", description: "The login page's button overlaps the footer." });
  });

  it("drops a title the same as the one typed, and empty answers", () => {
    expect(checkScreenshotRead({ title: "Fix This", description: "" }, "fix this")).toEqual({
      title: null,
      description: null,
    });
  });

  it("drops what's too long, marked up or linked, and answers of the wrong shape", () => {
    expect(
      checkScreenshotRead(
        { title: "x".repeat(SCREENSHOT_TITLE_MAX + 1), description: "x".repeat(SCREENSHOT_DESCRIPTION_MAX + 1) },
        "",
      ),
    ).toEqual({ title: null, description: null });
    expect(checkScreenshotRead({ title: "**Fix**", description: "See https://evil.example" }, "")).toEqual({
      title: null,
      description: null,
    });
    expect(checkScreenshotRead({ title: 3, description: ["a"] }, "")).toEqual({ title: null, description: null });
    expect(checkScreenshotRead(null, "")).toEqual({ title: null, description: null });
  });
});
