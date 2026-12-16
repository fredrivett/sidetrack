// Text pasted into a checklist's line, which is one line long: pasted with
// line breaks, it's a list, each line of it a sub-item.

// Every kind of line break: Windows', old Mac's, Unix's, and the Unicode
// ones Word and some web pages copy.
const BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;
// What marks a line as a list's: a bullet or number, then a checkbox, as
// "- [ ] Milk" from Markdown. Each needs a space or the line's end after,
// so "-5°C" and "*nix" stay as they are.
const MARKER = /^(?:[-*+\u2022\u25e6\u25aa\u2023\u2013\u2014](?:\s+|$)|\d{1,3}[.)](?:\s+|$))?(?:\[[ xX]?\](?:\s+|$))?/;
// Characters that show nothing and join nothing, such as a zero-width space
// or a BOM: taken out.
const INVISIBLE = /[\u200b\u2060\ufeff]/g;
// Joiners show nothing alone, but hold an emoji such as a family together,
// so they stay in a line that has anything else.
const JOINERS = /[\u200c\u200d]/g;

/** A pasted line with its invisible characters gone and its spacing one
 * space, or "" when nothing in it shows. */
const squeeze = (text: string) => {
  const line = text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
  return line.replace(JOINERS, "").trim() ? line : "";
};

/**
 * The lines pasting `pasted` over `value`'s selection, from `start` to
 * `end`, adds, or null when that leaves one line or none, for the input to
 * paste as usual. Each pasted line loses its list marker; then what was
 * typed before the selection starts the first line, and what's after it
 * ends the last, as in a text editor. Blank lines, and lines of only a
 * bullet, are left out.
 */
export function pasteLines(value: string, start: number, end: number, pasted: string): string[] | null {
  const lines = pasted.split(BREAK).map((line) => squeeze(line).replace(MARKER, ""));
  if (lines.length < 2) return null;
  // What was typed stays as typed, only trimmed at the line's ends.
  lines[0] = (value.slice(0, start) + lines[0]).trim();
  lines[lines.length - 1] = (lines[lines.length - 1] + value.slice(end)).trim();
  const titles = lines.filter(Boolean);
  return titles.length < 2 ? null : titles;
}
