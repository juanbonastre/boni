/**
 * What one change of a page's text is to its Undo (task 217, problem 71): letters typed one after another are one
 * step, letters deleted one after another another one, and anything else (a word replaced, blocks made or joined) a
 * step of its own. Deleting a word after a sentence written without a pause gives back that word, not the page
 * without the sentence.
 */
import type { Block } from "./selection.ts";

export type EditKind = "typed" | "deleted" | "other";

const textOf = (b: Block | undefined) =>
  b && "text" in b && typeof b.text === "string" ? b.text : null;

/** What a change of one block's text did, seen from the text before and after. */
export function editKind(before: readonly Block[], after: readonly Block[], id: string): EditKind {
  if (before.length !== after.length) return "other";
  const was = textOf(before.find((b) => b.id === id));
  const now = textOf(after.find((b) => b.id === id));
  if (was === null || now === null) return "other";
  const min = Math.min(was.length, now.length);
  let start = 0;
  while (start < min && was[start] === now[start]) start++;
  let end = 0;
  while (end < min - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  // Everything the shorter text has is in the longer one: only added, or only taken.
  if (start + end < min) return "other";
  return now.length >= was.length ? "typed" : "deleted";
}

/** Keystrokes closer than this are one step. */
export const TYPING_MS = 1500;

/** The last change remembered: the block it was typed in ("" for none), what it was and when. */
export interface LastEdit {
  typing: string;
  kind: EditKind;
  at: number;
}

/** Whether a change goes on the last step instead of starting one. */
export const sameStep = (last: LastEdit, id: string, kind: EditKind, now: number): boolean =>
  id !== "" &&
  last.typing === id &&
  kind !== "other" &&
  last.kind === kind &&
  now - last.at < TYPING_MS;

/** What the step goes on as: a word replaced by typing goes on with the letters that follow. */
export const goesOnAs = (kind: EditKind): EditKind => (kind === "other" ? "typed" : kind);
