/**
 * Searching the app's lists: each word typed has to start a word in what's searched, in any case, so
 * "ui" finds "UI" and "UI-heavy" but not "build" or "guide".
 */

/** The words searched for, in lower case. */
export function searchWords(search: string): string[] {
  return search.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Whether `word` starts a word somewhere in `text`, both in lower case. */
export function startsAWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])) return true;
  }
  return false;
}

/** Whether every word searched for starts a word in the text; true when nothing is searched for. */
export function matchesWords(text: string, search: string): boolean {
  const lower = text.toLowerCase();
  return searchWords(search).every((w) => startsAWord(lower, w));
}
