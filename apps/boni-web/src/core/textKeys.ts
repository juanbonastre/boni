/**
 * What the keys of a page's text do to its blocks (Notion's): Enter makes the next block (a list goes on, an empty
 * item ends it), Backspace at a block's start turns it to text, takes its nesting out or joins it to the one above,
 * Tab nests it, Markdown typed at a line's start turns it into a heading, a list or a to-do. Pure: the editor
 * (components/TextRun.tsx) says where the caret is and applies what comes back.
 */
import type { Page } from "./agent.ts";
import { isText, type TextBlock } from "./docModel.ts";

type Block = Page["spec"]["blocks"][number];
export type TextKind =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "numbered"
  | "todo"
  | "toggle"
  | "quote"
  | "callout"
  | "code";

/** Where the caret goes after a change: a block's start, its end or a place in its text. */
export type Focus = { block: string; at: "start" | "end" | number };
/** Blocks changed by a key, and where the caret goes. */
export interface KeyEdit {
  blocks: Block[];
  focus?: Focus;
}

export const kindOf = (b: TextBlock): TextKind =>
  b.type === "heading" ? (`h${b.level ?? 1}` as TextKind) : (b.type as TextKind);
export const indentOf = (b: Block | undefined): number => (b && "indent" in b && b.indent) || 0;
export const withIndent = (n: number) => (n > 0 ? { indent: Math.min(n, 4) as 1 | 2 | 3 | 4 } : {});

/**
 * That a block was a done to-do before it became another kind, so it comes back done (problem 333). A symbol: it goes
 * with every copy the editor makes of the block, and never into what is saved, whose shape is closed.
 */
const WAS_DONE = Symbol("was done");
type Traced = TextBlock & { [WAS_DONE]?: true };
const traced = (b: TextBlock, done?: true): TextBlock =>
  Object.assign({ ...b }, { [WAS_DONE]: done });

/** The same block (id, text and indent kept) as another kind of text. */
export function asKind(b: TextBlock, kind: TextKind, text = b.text): TextBlock {
  const made = ofKind(b, kind, text);
  const done = b.type === "todo" ? b.done : (b as Traced)[WAS_DONE];
  if (!done) return made;
  return made.type === "todo" ? { ...made, done } : traced(made, true);
}
function ofKind(b: TextBlock, kind: TextKind, text: string): TextBlock {
  // Its indent and its place on the grid stay.
  const ind = { ...withIndent(indentOf(b)), ...(b.at ? { at: b.at } : {}) };
  if (kind === "h1" || kind === "h2" || kind === "h3")
    return { id: b.id, type: "heading", text, level: Number(kind[1]) as 1 | 2 | 3, ...ind };
  if (kind === "toggle") return { id: b.id, type: "toggle", text, open: true, ...ind };
  if (kind === "callout")
    return {
      id: b.id,
      type: "callout",
      text,
      icon: b.type === "callout" && b.icon ? b.icon : "💡",
      ...ind,
    };
  return { id: b.id, type: kind, text, ...ind } as TextBlock;
}

export const emptyText = (id: string, indent = 0): TextBlock => ({
  id,
  type: "text",
  text: "",
  ...withIndent(indent),
});

/** The block with another nesting. */
function nested(b: TextBlock, to: number): TextBlock {
  const { indent: _, ...rest } = b as TextBlock & { indent?: number };
  return { ...rest, ...withIndent(to) } as TextBlock;
}

/** A block with the ones nested under it, in its own place (the page's flow, or its column of a row): moved,
 * duplicated and deleted together, as in Notion. */
export function withChildren(blocks: readonly Block[], i: number): Block[] {
  const base = indentOf(blocks[i]);
  const here = blocks[i]?.at;
  let j = i + 1;
  while (
    j < blocks.length &&
    indentOf(blocks[j]) > base &&
    blocks[j]?.at?.row === here?.row &&
    blocks[j]?.at?.col === here?.col
  )
    j++;
  return blocks.slice(i, j);
}

/** Markdown at the start of a line turns the block into another kind, as Notion does. */
export const SHORTCUTS: [string, TextKind | "divider"][] = [
  ["### ", "h3"],
  ["## ", "h2"],
  ["# ", "h1"],
  ["- ", "bullet"],
  ["* ", "bullet"],
  ["1. ", "numbered"],
  ["[] ", "todo"],
  ["[ ] ", "todo"],
  ["> ", "toggle"],
  ['" ', "quote"],
  ["```", "code"],
  ["---", "divider"],
];
/** A to-do's own Markdown: typed at the start of one, it goes, as it does from a line of text (problem 481). */
const TODO_MARKS = SHORTCUTS.flatMap(([prefix, to]) => (to === "todo" ? [prefix] : []));
/** Kinds whose Enter makes another of the same kind (a list goes on). */
const CONTINUES = new Set(["bullet", "numbered", "todo"]);
/** Kinds whose empty line ends with Enter (it becomes text), as Notion's lists. */
const ENDS = new Set(["bullet", "numbered", "todo", "toggle", "quote", "callout"]);

/**
 * A text block whose text was `was` and now starts with one of the shortcuts it did not start with before: what it
 * turns into (the shortcut taken from its text). Only a text block (and a to-do its own), only a shortcut just typed: a
 * paragraph kept as it was written that starts with «> » does not change kind because a word was typed at its end.
 */
export function shortcutTyped(
  blocks: readonly Block[],
  index: number,
  was: string,
  newId: () => string,
): KeyEdit | null {
  const block = blocks[index];
  if (block?.type === "todo") {
    const mark = TODO_MARKS.find((m) => block.text.startsWith(m) && !was.startsWith(m));
    if (!mark) return null;
    const out = [...blocks];
    out[index] = { ...block, text: block.text.slice(mark.length) };
    return { blocks: out, focus: { block: block.id, at: 0 } };
  }
  if (!block || block.type !== "text") return null;
  for (const [prefix, to] of SHORTCUTS) {
    if (!block.text.startsWith(prefix) || was.startsWith(prefix)) continue;
    const out = [...blocks];
    if (to === "divider") {
      const after = emptyText(newId(), indentOf(block));
      out.splice(index, 1, { id: block.id, type: "divider" }, after);
      return { blocks: out, focus: { block: after.id, at: "start" } };
    }
    // «[ ] » says it is not done, whatever the line was before.
    out[index] = asKind(traced(block), to, block.text.slice(prefix.length));
    return { blocks: out, focus: { block: block.id, at: 0 } };
  }
  return null;
}

/** Enter in a text block with the caret at `at` (Ctrl+Enter in code): the block goes on in the next one. */
export function enterIn(
  blocks: readonly Block[],
  index: number,
  at: number,
  newId: () => string,
): KeyEdit | null {
  const block = blocks[index];
  if (!block || !isText(block)) return null;
  const indent = indentOf(block);
  const out = [...blocks];
  // Enter on an empty list item first comes out of its nesting, then ends the list, as in Notion.
  if (!block.text && ENDS.has(block.type)) {
    out[index] = indent > 0 ? nested(block, indent - 1) : asKind(block, "text");
    return { blocks: out, focus: { block: block.id, at: "start" } };
  }
  const tail = block.type === "code" ? "" : block.text.slice(at);
  const head = block.type === "code" ? block.text : block.text.slice(0, at);
  // A toggle's next line goes inside it; a list goes on; anything else is followed by text.
  const made: TextBlock =
    block.type === "toggle"
      ? { ...emptyText(newId(), Math.min(4, indent + 1)), text: tail }
      : CONTINUES.has(block.type)
        ? {
            ...asKind({ ...traced(block), id: newId() }, kindOf(block), tail),
            ...(block.type === "todo" ? { done: false } : {}),
          }
        : { ...emptyText(newId(), indent), text: tail };
  // A closed toggle opens to take the new line.
  const kept = {
    ...block,
    text: head,
    ...(block.type === "toggle" && !block.open ? { open: true } : {}),
  } as TextBlock;
  out.splice(index, 1, kept, made);
  return { blocks: out, focus: { block: made.id, at: "start" } };
}

/**
 * Backspace with the caret at a text block's start: it turns to text, then comes out of its nesting, then joins the
 * text block above (the caret where the two meet); an empty one after a block that is not text goes away. Null with text
 * after such a block: that one is chosen (TextRun.tsx), so the next Backspace takes it (problem 380).
 */
export function backspaceAtStart(
  blocks: readonly Block[],
  index: number,
  prev: Block | undefined,
): KeyEdit | null {
  const block = blocks[index];
  if (!block || !isText(block)) return null;
  const out = [...blocks];
  if (block.type !== "text") {
    out[index] = asKind(block, "text");
    return { blocks: out, focus: { block: block.id, at: "start" } };
  }
  const indent = indentOf(block);
  if (indent > 0) {
    out[index] = nested(block, indent - 1);
    return { blocks: out, focus: { block: block.id, at: "start" } };
  }
  if (prev && isText(prev)) {
    const joined = { ...prev, text: prev.text + block.text } as TextBlock;
    return {
      blocks: blocks.flatMap((b) => (b.id === block.id ? [] : b.id === prev.id ? [joined] : [b])),
      focus: { block: prev.id, at: prev.text.length },
    };
  }
  if (prev && !block.text) return { blocks: blocks.filter((b) => b.id !== block.id) };
  return null;
}

/** What Tab puts before a line of code. */
const CODE_INDENT = "  ";
/**
 * Tab in a block of code (problem 106): the lines `from`..`to` touch go in, or out with Shift+Tab; a selection that
 * ends at a line's start does not touch it, and among several lines the empty ones stay empty. What changes in the
 * text, first to last: `cut` letters at `at` give way to `put`.
 */
export function codeTab(text: string, from: number, to: number, out: boolean) {
  const edits: { at: number; cut: number; put: string }[] = [];
  const first = from ? text.lastIndexOf("\n", from - 1) + 1 : 0;
  const last = to > from && text[to - 1] === "\n" ? to - 1 : to;
  for (let at = first; ; ) {
    const end = text.indexOf("\n", at);
    const line = text.slice(at, end < 0 ? undefined : end);
    const cut = out ? (/^(\t| {1,2})/.exec(line)?.[0].length ?? 0) : 0;
    if (cut) edits.push({ at, cut, put: "" });
    else if (!out && (line || last === from)) edits.push({ at, cut: 0, put: CODE_INDENT });
    if (end < 0 || end >= last) return edits;
    at = end + 1;
  }
}

/** Tab nests a block under the one above (at most one level deeper), Shift+Tab takes it back out. */
export function tabIn(
  blocks: readonly Block[],
  index: number,
  prev: Block | undefined,
  out: boolean,
): Block[] | null {
  const block = blocks[index];
  if (!block || !isText(block)) return null;
  const indent = indentOf(block);
  const deeper = Math.min(4, indentOf(prev) + 1, indent + 1);
  const to = out ? Math.max(0, indent - 1) : prev ? deeper : indent;
  if (to === indent) return null;
  const next = [...blocks];
  next[index] = nested(block, to);
  return next;
}
