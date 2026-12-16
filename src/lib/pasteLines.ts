// Text pasted into a checklist's line, which is one line long: pasted with
// line breaks, it's a list, each line of it a sub-item.

// Every kind of line break: Windows', old Mac's, Unix's, and the Unicode
// ones Word and some web pages copy.
const BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;
// What marks a line as a list's: a bullet or number, then a checkbox, as
// "- [ ] Milk" from Markdown. Each needs a space or the line's end after,
// so "-5°C" and "*nix" stay as they are.
const MARKER = /^(?:[-*+\u2022\u25e6\u25aa\u2023\u2013\u2014](?:\s+|$)|\d{1,3}[.)](?:\s+|$))?(?:\[[ xX]?\](?:\s+|$))?/;
// Characters that show nothing, such as a zero-width space or a BOM.
const INVISIBLE = /[\u200b-\u200d\u2060\ufeff]/g;

/** Text with its invisible characters gone and its spacing one space. */
const squeeze = (text: string) => text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();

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
  lines[0] = squeeze(value.slice(0, start) + lines[0]);
  lines[lines.length - 1] = squeeze(lines[lines.length - 1] + value.slice(end));
  const titles = lines.filter(Boolean);
  return titles.length < 2 ? null : titles;
}
