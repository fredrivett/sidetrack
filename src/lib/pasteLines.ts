// Text pasted into a checklist's line, which is one line long: pasted with
// line breaks, it's a list, each line of it a sub-item.

/** A line of a pasted list: its title, and whether it was ticked off. */
export type PastedLine = { text: string; done: boolean };

// Every kind of line break: Windows', old Mac's, Unix's, and the Unicode
// ones Word and some web pages copy.
const BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;
// What marks a line as a list's: a bullet or a number. Each needs a space
// or the line's end after, so "-5°C" and "*nix" stay as they are.
const BULLET = /^(?:[-*+\u2022\u25e6\u25aa\u2023\u2013\u2014]|\d{1,3}[.)])(?:\s+|$)/;
// Then a box, ticked or not: Markdown's "[x]" and "[ ]" (a space or the
// line's end after), or a tick or cross emoji, as Notes and messages have
// them, often with no space before the text ("✅Milk").
const DONE = "\\u2705\\u2714\\u2611\\u2713";
const OPEN = "\\u2610\\u2b1c\\u274c\\u2717\\u2718";
const BOX = new RegExp(`^(?:\\[([ xX]?)\\](?:\\s+|$)|([${DONE}])\\ufe0f?\\s*|[${OPEN}]\\ufe0f?\\s*)`);
// A tick or cross emoji can end a line instead ("Milk ✅").
const BOX_AFTER = new RegExp(`\\s*(?:([${DONE}])|[${OPEN}])\\ufe0f?$`);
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

/** A pasted line without its bullet and its box, and whether the box was ticked. */
function unmark(line: string): PastedLine {
  const text = line.replace(BULLET, "");
  const box = BOX.exec(text);
  if (box) return { text: text.slice(box[0].length).trim(), done: /x/i.test(box[1] ?? "") || Boolean(box[2]) };
  const after = BOX_AFTER.exec(text);
  if (after) return { text: text.slice(0, after.index).trim(), done: Boolean(after[1]) };
  return { text, done: false };
}

/**
 * The lines pasting `pasted` over `value`'s selection, from `start` to
 * `end`, adds, or null when that leaves one line or none, for the input to
 * paste as usual. Each pasted line loses its bullet and its box, ticked off
 * if its box was; then what was typed before the selection starts the first
 * line, and what's after it ends the last, as in a text editor. Blank
 * lines, and lines of only a bullet or a box, are left out.
 */
export function pasteLines(value: string, start: number, end: number, pasted: string): PastedLine[] | null {
  const lines = pasted.split(BREAK).map((line) => unmark(squeeze(line)));
  if (lines.length < 2) return null;
  // What was typed stays as typed, only trimmed at the line's ends.
  const first = lines[0];
  first.text = (value.slice(0, start) + first.text).trim();
  const last = lines[lines.length - 1];
  last.text = (last.text + value.slice(end)).trim();
  // Visible once its box is off: a box can leave only a joiner behind.
  const kept = lines.filter((l) => l.text.replace(JOINERS, "").trim());
  return kept.length < 2 ? null : kept;
}
