// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

afterEach(cleanup);

describe("Markdown", () => {
  it("keeps each typed line on its own line, and a blank line still starts a paragraph", () => {
    const { container } = render(<Markdown>{"Fred\n\nRoss\nFraser & Noa\n\n- one\n- two"}</Markdown>);

    const paragraphs = [...container.querySelectorAll("p")];
    expect(paragraphs.map((p) => p.textContent)).toEqual(["Fred", "Ross\nFraser & Noa"]);
    // The newline is a line break, not a soft break that reads as a space.
    expect(paragraphs[1].querySelectorAll("br")).toHaveLength(1);
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["one", "two"]);
  });
});
