/**
 * What one change of a page's text is to its Undo (task 217, problem 71): letters typed one after another are one
 * step, letters deleted one after another another one, and anything else (a word replaced, blocks made or joined) a
 * step of its own. Deleting a word after a sentence written without a pause gives back that word, not the page
 * without the sentence.
 */
import { isText } from "./docModel.ts";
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

/** A place in a block's text. */
export interface Caret {
  block: string;
  at: number;
}
/** Where the keys go after an Undo or a Redo (nowhere: the page has no blocks), and the blocks it changed. */
export interface Changed {
  focus: { block: string; at: "start" | "end" | number } | null;
  ids: string[];
}

const same = (a: Block | undefined, b: Block | undefined) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);
/** Blocks as one text, a line each; one that is not text counts as a letter. */
const lineOf = (b: Block) => (isText(b) ? b.text : "\ufffc");
const flat = (bs: readonly Block[]) => bs.map(lineOf).join("\n");
/** Where a caret is in those blocks' text, or -1. */
function offsetIn(bs: readonly Block[], c: Caret | null): number {
  let off = 0;
  for (const b of bs) {
    if (c && b.id === c.block) return off + Math.min(c.at, lineOf(b).length);
    off += lineOf(b).length + 1;
  }
  return -1;
}

/** The block itself, or the closed toggle that hides it (its text is not on the screen). */
function shown(blocks: readonly Block[], id: string): string {
  const indent = (b: Block) => ("indent" in b && b.indent) || 0;
  let fold: Block | null = null;
  for (const b of blocks) {
    if (fold && indent(b) <= indent(fold)) fold = null;
    if (b.id === id) return fold?.id ?? id;
    if (!fold && b.type === "toggle" && !b.open) fold = b;
  }
  return id;
}

/**
 * Where the caret goes as Undo or Redo puts the page's blocks `to` in the place of `from` (task 220, problem 153): to
 * the change, wherever it was before. `before`: where it was when the change was first made (the end of what was
 * selected); undone, it goes back there, and redone, after what was written. A change made with no caret in it (from a
 * menu, over blocks selected whole) is found by comparing. `now`: where the caret is, kept when no letter changed.
 */
export function caretAfter(
  from: readonly Block[],
  to: readonly Block[],
  before: Caret | null,
  redo: boolean,
  now: Caret | null,
): Changed {
  const min = Math.min(from.length, to.length);
  let s = 0;
  while (s < min && same(from[s], to[s])) s++;
  let e = 0;
  while (e < min - s && same(from[from.length - 1 - e], to[to.length - 1 - e])) e++;
  const old = from.slice(s, from.length - e);
  const next = to.slice(s, to.length - e);
  const ids = next.map((b) => b.id);
  const go = (block: string, at: "start" | "end" | number): Changed => {
    const on = shown(to, block);
    return { focus: { block: on, at: on === block ? at : "end" }, ids };
  };
  if (!next.length) {
    // Only taken away: the end of the block before it.
    const near = to[s - 1] ?? to[s];
    return near ? go(near.id, to[s - 1] ? "end" : "start") : { focus: null, ids };
  }
  if (!redo && before && offsetIn(next, before) >= 0) return go(before.block, before.at);
  const a = flat(old);
  const b = flat(next);
  const made = redo ? offsetIn(old, before) : -1;
  if (a === b) {
    const stay = [redo ? before : null, now].find((c) => c && ids.includes(c.block));
    return stay ? go(stay.block, stay.at) : go((next[0] as Block).id, "end");
  }
  // What follows the change is the same in both; how much it can be is known when the caret's place is.
  let most = old.some((x) => ids.includes(x.id)) ? Math.min(a.length, b.length) : 0;
  if (made >= 0) most = Math.min(most, a.length - made);
  else {
    let start = 0;
    while (start < most && a[start] === b[start]) start++;
    most -= start;
  }
  let end = 0;
  while (end < most && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  let off = b.length - end;
  for (const x of next) {
    if (off <= lineOf(x).length) return go(x.id, off);
    off -= lineOf(x).length + 1;
  }
  return go((next[next.length - 1] as Block).id, "end");
}
