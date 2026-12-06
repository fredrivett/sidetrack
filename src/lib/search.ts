// Matching what someone types against short texts, such as the command
// palette's commands, lists and items. Cheap enough to run over every item on
// a big board each keystroke: the texts are split into words once
// (`searchable`), and the search once (`matcher`). Each word of the search
// must start, or be found in, one of the text's words, in any order. Words
// found in a text's keywords count for less than words in its name.

/** Lower case, accents and other marks dropped, so "Café" is found by
 * "cafe". Letters that don't decompose, such as "ø", stay as they are. */
function normalize(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

function wordsOf(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export interface Searchable {
  /** The names it's shown by, whole, for matching the search as a phrase. */
  names: string[];
  nameWords: string[];
  keywordWords: string[];
}

/**
 * Prepares texts for `matcher`: `names` are what it's shown by, such as
 * a title and a ref; `keywords` are other words it's found by.
 */
export function searchable(names: string[], keywords: string[] = []): Searchable {
  const normalized = names.map(normalize);
  return {
    names: normalized,
    nameWords: normalized.flatMap(wordsOf),
    keywordWords: keywords.map(normalize).flatMap(wordsOf),
  };
}

/** How well one word of the search matches the best of `words`, 0 to 1. */
function wordScore(word: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === word) return 1;
    if (w.startsWith(word)) best = Math.max(best, 0.8);
    // Inside a word or as its letters in order only once there's enough of
    // it to mean something: "th" would otherwise find half of everything.
    else if (word.length >= 3) {
      if (w.includes(word)) best = Math.max(best, 0.5);
      else if (w[0] === word[0] && inOrder(word, w)) best = Math.max(best, 0.3);
    }
  }
  return best;
}

/** Whether `word`'s letters appear in `w` in order: "ntfy" in "notify". */
function inOrder(word: string, w: string): boolean {
  let i = 0;
  for (const c of w) if (c === word[i] && ++i === word.length) return true;
  return false;
}

/**
 * Scores texts against `search`, worked out once for all of them: 0 when one
 * doesn't match, as every word of the search must be found. Higher is
 * better; a name that is the search, or starts with it, comes first.
 */
export function matcher(search: string): (target: Searchable) => number {
  const query = normalize(search).trim();
  const words = wordsOf(query);
  return (target) => {
    if (words.length === 0) return 0;
    let total = 0;
    for (const word of words) {
      const score = Math.max(wordScore(word, target.nameWords), 0.7 * wordScore(word, target.keywordWords));
      if (score === 0) return 0;
      total += score;
    }
    let phrase = 0;
    for (const name of target.names) {
      if (name === query) phrase = Math.max(phrase, 1);
      else if (name.startsWith(query)) phrase = Math.max(phrase, 0.5);
      else if (name.includes(query)) phrase = Math.max(phrase, 0.2);
    }
    return total / words.length + phrase;
  };
}
