/**
 * The order of what «Buscar» finds (task 221, 279): the best first. A name that is what was typed, then one with a
 * word that starts so, then the rest; among equals, what can be done, Boni's screens, the collections, the pages and
 * the records. A record found only in its text, or named by a code, goes after all of them.
 */
import { isCodeTitle } from "@boni/views";
import type { Found } from "./agent.ts";
import { civilDay } from "./recordLine.ts";

/** Folded: no capitals nor accents, as `words` (findWords.ts). */
const START = /[\p{L}\p{N}]/u;
const startsWord = (name: string, word: string) => {
  for (let i = name.indexOf(word); i >= 0; i = name.indexOf(word, i + 1))
    if (i === 0 || !START.test(name[i - 1] ?? "")) return true;
  return false;
};

/** How well a folded name fits: 0, it is what was typed; 1, a word of it starts with each; 2, it has them; null: no. */
export function fits(name: string, words: readonly string[]): 0 | 1 | 2 | null {
  if (!words.every((w) => name.includes(w))) return null;
  if (name.trim() === words.join(" ")) return 0;
  return words.every((w) => startsWord(name, w)) ? 1 : 2;
}

/** A record's: by its title, or after every name when the words are only in its text or its title is a code. */
export function recordFits(r: Found, folded: string, words: readonly string[]): number {
  const fit = fits(folded, words);
  if (fit === 0) return 0;
  if (isCodeTitle(r.title)) return 4;
  return r.inTitle ? (fit ?? 2) : 3;
}

/** The records as they came, those of one name in one collection together, the latest day first. */
export function sameTogether(rows: readonly Found[]): Found[] {
  const groups = new Map<string, Found[]>();
  for (const r of rows) {
    const key = `${r.type}\n${r.title}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const day = (r: Found) => civilDay(r.says?.date);
  return [...groups.values()].flatMap((g) => g.sort((a, b) => day(b).localeCompare(day(a))));
}
