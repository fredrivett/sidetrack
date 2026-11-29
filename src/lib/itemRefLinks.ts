import type { MdNode } from "./mentions";

// Item refs written in comments and descriptions (`SDT-42`) become links.
// Only a ref whose prefix is one of the viewer's lists' counts, so `UTF-8` and
// `SHA-256` stay text. The prefixes are as the viewer's board shows them, so
// a clash is qualified (`alice/SID`); the bare form is matched too, which is
// how its author wrote it.

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Splits text into plain runs and the item refs it names, keeping every
 * character. A ref starts after the start of the text or something that can't
 * be part of a word or path, and isn't followed by more of one (`SDT-4-b`).
 */
export function splitItemRefs(
  text: string,
  prefixes: readonly string[],
): (string | { ref: string })[] {
  if (prefixes.length === 0) return [text];
  // Longest first, so `alice/SID` wins over `SID`.
  const alternatives = [...prefixes].sort((a, b) => b.length - a.length).map(escape).join("|");
  const re = new RegExp(`(?<![\\w/@.#-])(?:${alternatives})-[1-9]\\d*(?![\\w-])`, "g");
  const out: (string | { ref: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ ref: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Replaces each item ref in the Markdown tree's text with a link to it. Code
 * is never text, and what's already a link is left as written.
 */
export function linkItemRefs(node: MdNode, prefixes: readonly string[], hrefOf: (ref: string) => string): void {
  if (!node.children || node.type === "link" || node.type === "linkReference") return;
  node.children = node.children.flatMap((child) => {
    if (child.type !== "text") {
      linkItemRefs(child, prefixes, hrefOf);
      return [child];
    }
    return splitItemRefs(child.value ?? "", prefixes).map((part) =>
      typeof part === "string"
        ? { type: "text", value: part }
        : { type: "link", url: hrefOf(part.ref), children: [{ type: "text", value: part.ref }] },
    );
  });
}
