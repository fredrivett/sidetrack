import { describe, expect, it, vi } from "vitest";
import {
  askAboutScreenshot,
  checkScreenshotRead,
  isVagueTitle,
  SCREENSHOT_DESCRIPTION_MAX,
  SCREENSHOT_TITLE_MAX,
} from "./screenshotRead";

const NOTHING = { title: null, description: null };

describe("checkScreenshotRead", () => {
  it("offers a plain title and description, tidied", () => {
    expect(
      checkScreenshotRead({
        title: "  Fix the  login\nbutton ",
        description: "Settings > Account: the Save button  overlaps the footer.",
      }),
    ).toEqual({ title: "Fix the login button", description: "Settings > Account: the Save button overlaps the footer." });
  });

  it("drops what's too long, too wordy, marked up, linked or of the wrong shape", () => {
    expect(
      checkScreenshotRead({ title: "x".repeat(SCREENSHOT_TITLE_MAX + 1), description: "x ".repeat(SCREENSHOT_DESCRIPTION_MAX) }),
    ).toEqual(NOTHING);
    expect(checkScreenshotRead({ title: "Fix it now please because it is very broken today ok", description: "" })).toEqual(
      NOTHING,
    );
    expect(checkScreenshotRead({ title: "**Fix**", description: "See https://evil.example" })).toEqual(NOTHING);
    expect(checkScreenshotRead({ title: "<b>Fix</b>", description: "> quoted" })).toEqual(NOTHING);
    expect(checkScreenshotRead({ title: 3, description: ["a"] })).toEqual(NOTHING);
    expect(checkScreenshotRead(null)).toEqual(NOTHING);
  });

  it("drops what looks like a secret read off the screen", () => {
    expect(checkScreenshotRead({ title: "Pay 4242 4242 4242 4242", description: "Key sk-live_abcdefghijkl shown." })).toEqual(
      NOTHING,
    );
  });
});

describe("isVagueTitle", () => {
  it("is a few words at most", () => {
    expect(isVagueTitle("")).toBe(true);
    expect(isVagueTitle("fix this")).toBe(true);
    expect(isVagueTitle("pick up dry cleaning")).toBe(false);
  });
});

describe("askAboutScreenshot", () => {
  const image = { contentType: "image/webp", data: new Uint8Array([1, 2, 3]) };
  const answer = (body: object, init?: ResponseInit) => vi.fn(async () => Response.json(body, init));

  it("sends the image and returns the checked answer", async () => {
    const fetch = answer({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ title: "Fix the footer", description: "The footer overlaps." }) }],
    });
    expect(await askAboutScreenshot(image, "key", fetch)).toEqual({
      title: "Fix the footer",
      description: "The footer overlaps.",
    });
    const body = JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.messages[0].content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/webp", data: "AQID" },
    });
  });

  it("returns nothing for a cut-off answer or a failed request", async () => {
    const cut = answer({ stop_reason: "max_tokens", content: [{ type: "text", text: "{}" }] });
    expect(await askAboutScreenshot(image, "key", cut)).toEqual(NOTHING);
    expect(await askAboutScreenshot(image, "key", answer({}, { status: 500 }))).toEqual(NOTHING);
  });
});
