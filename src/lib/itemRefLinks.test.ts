import { fromMarkdown } from "mdast-util-from-markdown";
import { describe, expect, it } from "vitest";
import { linkItemRefs, splitItemRefs } from "./itemRefLinks";
import type { MdNode } from "./mentions";

const PREFIXES = ["SDT", "alice/SID", "SID"];

describe("splitItemRefs", () => {
  it("finds the refs of the viewer's lists, keeping every character", () => {
    expect(splitItemRefs("Blocked by SDT-12, then (SDT-3).", PREFIXES)).toEqual([
      "Blocked by ",
      { ref: "SDT-12" },
      ", then (",
      { ref: "SDT-3" },
      ").",
    ]);
  });

  it("leaves what only looks like a ref: another prefix, part of a word, path or longer id", () => {
    for (const text of ["UTF-8", "ISO-8601", "xSDT-1", "/SDT-1", "a/SDT-1", "SDT-1-b", "SDT-1a", "SDT-0", "SDT-", "sdt-1", "mail@SDT-1"]) {
      expect(splitItemRefs(text, PREFIXES), text).toEqual([text]);
    }
  });

  it("takes an owner-qualified ref whole, and the bare one too", () => {
    expect(splitItemRefs("alice/SID-4 and SID-4", PREFIXES)).toEqual([{ ref: "alice/SID-4" }, " and ", { ref: "SID-4" }]);
  });

  it("takes a prefix with digits or a dotted owner, and is not thrown by regex characters in one", () => {
    expect(splitItemRefs("ENG2-3 and a.b_c/SID-4", ["ENG2", "a.b_c/SID"])).toEqual([
      { ref: "ENG2-3" },
      " and ",
      { ref: "a.b_c/SID-4" },
    ]);
    expect(splitItemRefs("aXb/SID-4", ["a.b/SID"])).toEqual(["aXb/SID-4"]);
  });

  it("finds nothing without prefixes", () => {
    expect(splitItemRefs("SDT-1", [])).toEqual(["SDT-1"]);
  });
});

describe("linkItemRefs", () => {
  const html = (md: string) => {
    const tree = fromMarkdown(md) as MdNode;
    linkItemRefs(tree, PREFIXES, (ref) => `/item/${ref}`);
    return JSON.stringify(tree, (k, v) => (k === "position" ? undefined : v));
  };

  it("links a ref in text and in emphasis", () => {
    expect(html("see SDT-1 and *SDT-2*")).toContain('"url":"/item/SDT-1"');
    expect(html("see SDT-1 and *SDT-2*")).toContain('"url":"/item/SDT-2"');
  });

  it("leaves code and existing links alone", () => {
    expect(html("`SDT-1`")).not.toContain('"type":"link"');
    expect(html("```\nSDT-1\n```")).not.toContain('"type":"link"');
    const link = JSON.parse(html("[SDT-1](https://example.com)"));
    expect(JSON.stringify(link)).not.toContain("/item/");
  });
});
