/**
 * Blocks selected as a whole, as Notion's (decided 2026-10-30): a selection that leaves a block takes whole blocks, and
 * what is done to them (copy, cut, delete, duplicate, move, indent, paste) made here on the page's list of blocks, by
 * code with no screen, so it is tested alone. The editor (PageView.tsx) draws it and turns keys into these.
 */
import { blockKey, blockWithoutWord, TEXT_BLOCKS } from "@boni/views";
import type { Page } from "./agent.ts";
import { compact, moveTo, newRowId } from "./grid.ts";
import { tableOf } from "./mdTable.ts";
import { withChildren } from "./textKeys.ts";

export type Block = Page["spec"]["blocks"][number];
type TextBlock = Extract<Block, { text: string }>;
const TEXT = new Set<string>(TEXT_BLOCKS);
export const isTextBlock = (b: Block | undefined): b is TextBlock => !!b && TEXT.has(b.type);
const indentOf = (b: Block): number => ("indent" in b && b.indent) || 0;

/** The ids from one block to another, both included, in the page's order (either may come first). */
export function rangeIds(blocks: readonly Block[], anchor: string, focus: string): string[] {
  const a = blocks.findIndex((b) => b.id === anchor);
  const f = blocks.findIndex((b) => b.id === focus);
  if (a < 0 || f < 0) return [];
  const [from, to] = a <= f ? [a, f] : [f, a];
  return blocks.slice(from, to + 1).map((b) => b.id);
}

/**
 * These blocks and what is folded away under the closed toggles among them: nobody sees it apart from its toggle, so
 * what is done to one is done to all of it (problem 385). In the page's order.
 */
export function withFolded(blocks: readonly Block[], ids: readonly string[]): string[] {
  const all = new Set(ids);
  blocks.forEach((b, i) => {
    if (all.has(b.id) && b.type === "toggle" && !b.open)
      for (const c of withChildren(blocks, i)) all.add(c.id);
  });
  return blocks.filter((b) => all.has(b.id)).map((b) => b.id);
}

/**
 * Blocks deleted put back into the page as it is now (`before` without them was `left`): each beside the nearest one
 * that was beside it, and what was written since stays (task 223). `newId`: the page was read again and numbers its
 * blocks anew (a row's text), so they are told by what they say, and those put back get an id of their own.
 */
export function withBlocksBack(
  now: readonly Block[],
  before: readonly Block[],
  left: readonly Block[],
  newId?: () => string,
): Block[] {
  const out = [...now];
  // Where each block of before is now, by its id there.
  const here = new Map<string, string>();
  if (!newId) for (const b of now) here.set(b.id, b.id);
  else {
    const says = (b: Block) => blockKey({ ...b, id: "" });
    let from = 0;
    for (const b of left) {
      const at = now.findIndex((x, k) => k >= from && says(x) === says(b));
      if (at < 0) continue;
      here.set(b.id, (now[at] as Block).id);
      from = at + 1;
    }
  }
  const placeOf = (i: number): number => {
    const find = (b: Block | undefined) =>
      b && here.has(b.id) ? out.findIndex((x) => x.id === here.get(b.id)) : -1;
    for (let d = 1; d < before.length; d++) {
      const above = find(before[i - d]);
      if (above >= 0) return above + 1;
      const below = find(before[i + d]);
      if (below >= 0) return below;
    }
    return Math.min(i, out.length);
  };
  before.forEach((b, i) => {
    if (left.some((x) => x.id === b.id) || here.has(b.id)) return;
    const put = newId ? { ...b, id: newId() } : b;
    out.splice(placeOf(i), 0, put);
    here.set(b.id, put.id);
  });
  return out;
}

/** The page without these blocks; a page is never left with none (one empty text). */
export function withoutBlocks(
  blocks: readonly Block[],
  ids: readonly string[],
  newId: () => string,
): Block[] {
  const gone = new Set(ids);
  const rest = blocks.filter((b) => !gone.has(b.id));
  return rest.length ? rest : [{ id: newId(), type: "text", text: "" }];
}

/**
 * Copies side by side on the page's grid as they were, in rows of their own: with the row they came from they would be
 * drawn there, under the block copied and not where they are put (problem 107).
 */
function ownRows(made: readonly Block[], page: readonly Block[]): Block[] {
  const rows = new Map<string, string>();
  const used: Block[] = [...page, ...made];
  return compact(made).map((b) => {
    if (!b.at) return b;
    const row = rows.get(b.at.row) ?? newRowId(used);
    rows.set(b.at.row, row);
    const placed = { ...b, at: { ...b.at, row } } as Block;
    used.push(placed);
    return placed;
  });
}

/** Copies of these blocks right after the last of them, each with an id of its own (and without the word to start by itself). */
export function duplicated(
  blocks: readonly Block[],
  ids: readonly string[],
  newId: () => string,
): { blocks: Block[]; ids: string[] } {
  const chosen = new Set(ids);
  const from = blocks.filter((b) => chosen.has(b.id));
  const made = from.map((b) => ({ ...blockWithoutWord(b), id: newId() }) as Block);
  // Copies of one column's blocks stay in it, under them; of more than that, together after the last.
  const column = from[0]?.at;
  const inColumn = column && from.every((b) => b.at?.row === column.row && b.at.col === column.col);
  const copies = inColumn ? made : ownRows(made, blocks);
  const last = Math.max(...blocks.map((b, i) => (chosen.has(b.id) ? i : -1)));
  if (last < 0) return { blocks: [...blocks], ids: [] };
  const out = [...blocks];
  out.splice(last + 1, 0, ...copies);
  return { blocks: out, ids: copies.map((b) => b.id) };
}

/**
 * These blocks (one run of them) one place up or down, past the block next to them, a closed toggle with all it folds
 * (`hidden`); null when they cannot go.
 */
export function moved(
  blocks: readonly Block[],
  ids: readonly string[],
  dir: -1 | 1,
  hidden: ReadonlySet<string> = new Set(),
): Block[] | null {
  const chosen = new Set(ids);
  const at = blocks.map((b, i) => (chosen.has(b.id) ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return null;
  const first = at[0] as number;
  const last = at[at.length - 1] as number;
  // Blocks placed on a page's grid keep their place there: only the page's flow moves by keys.
  if (blocks.slice(first, last + 1).some((b) => b.at)) return null;
  const other = dir < 0 ? first - 1 : last + 1;
  const passed = blocks[other];
  if (!passed || passed.at) return null;
  const run = blocks.slice(first, last + 1);
  const out = blocks.filter((_, i) => i < first || i > last);
  let to = dir < 0 ? first - 1 : first + 1;
  while (hidden.has(out[to]?.id ?? "")) to += dir;
  out.splice(to, 0, ...run);
  return out;
}

/**
 * A block (with the ones nested under it) dropped above or below another in the page's flow, as deep as that one: into
 * a toggle or a list among what is nested there, whatever its own depth was (problem 159). Below one with others
 * under it, after them. A block that nests nowhere (an image, a number) goes after the whole list it was dropped in.
 * `line`: the block at whose edge it lands, and how deep, to draw it there while it is dragged. Null when it cannot go.
 */
export function dropped(
  blocks: readonly Block[],
  id: string,
  over: string,
  where: "above" | "below",
  hidden: ReadonlySet<string> = new Set(),
): { blocks: Block[]; line: { over: string; where: "above" | "below"; indent: number } } | null {
  const was = blocks.find((b) => b.id === id);
  if (!was || id === over) return null;
  // One in a row of columns leaves it first, alone.
  const list = was.at ? moveTo(blocks, id, over, where) : [...blocks];
  const from = list.findIndex((b) => b.id === id);
  const group = was.at ? [list[from] as Block] : withChildren(list, from);
  if (group.some((b) => b.id === over)) return null;
  const rest = list.filter((b) => !group.includes(b));
  let i = rest.findIndex((b) => b.id === over);
  const target = rest[i];
  if (!target) return null;
  let side = where;
  if (!isTextBlock(was) && indentOf(target) > 0) {
    while (i > 0 && indentOf(rest[i] as Block) > 0) i--;
    side = "below";
  }
  const indent = indentOf(rest[i] as Block);
  const at = side === "below" ? i + withChildren(rest, i).length : i;
  let edge = side === "below" ? at - 1 : i;
  while (edge > i && hidden.has((rest[edge] as Block).id)) edge--;
  const line = { over: (rest[edge] as Block).id, where: side, indent };
  const by = indent - indentOf(was);
  rest.splice(at, 0, ...(by ? group.map((b) => deeper(b, by)) : group));
  return { blocks: rest, line };
}

/** A text block this many levels deeper (or shallower), within the four there are. */
function deeper(b: Block, by: number): Block {
  if (!isTextBlock(b)) return b;
  const to = Math.max(0, Math.min(4, indentOf(b) + by));
  const { indent: _, ...rest } = b as TextBlock & { indent?: number };
  return (to ? { ...rest, indent: to } : rest) as Block;
}

/**
 * Each of these text blocks one level deeper (at most one under the block above it) or shallower; what a closed toggle
 * among them folds goes as far as it, so it stays inside.
 */
export function indented(blocks: readonly Block[], ids: readonly string[], by: 1 | -1): Block[] {
  const chosen = new Set(ids);
  const inside = new Map<string, string>();
  blocks.forEach((b, i) => {
    if (chosen.has(b.id) && !inside.has(b.id) && b.type === "toggle" && !b.open)
      for (const c of withChildren(blocks, i).slice(1)) inside.set(c.id, b.id);
  });
  const went = new Map<string, number>();
  const out: Block[] = [];
  for (const b of blocks) {
    const toggle = inside.get(b.id);
    if (toggle !== undefined) {
      out.push(deeper(b, went.get(toggle) ?? 0));
      continue;
    }
    if (!chosen.has(b.id) || !isTextBlock(b)) {
      out.push(b);
      continue;
    }
    const above = out[out.length - 1];
    const deepest = above ? Math.min(4, indentOf(above) + 1) : 0;
    const to = by > 0 ? Math.min(indentOf(b) + 1, deepest) : Math.max(0, indentOf(b) - 1);
    went.set(b.id, to - indentOf(b));
    out.push(deeper(b, to - indentOf(b)));
  }
  return out;
}

/**
 * Blocks come in with ids of their own, as deep as the block they land on (at most four) and where it is: in its
 * column when it is in one (`at`), else in the page's flow, on rows of their own.
 */
export function fresh(
  incoming: readonly Block[],
  newId: () => string,
  base: number,
  at: Block["at"],
  page: readonly Block[],
): Block[] {
  const made = incoming.map((b) => {
    const copy = { ...b, id: newId() } as Block;
    if (!isTextBlock(copy) || !base) return copy;
    return { ...copy, indent: Math.min(4, indentOf(copy) + base) } as Block;
  });
  return at ? made.map((b) => inPlace(b, at)) : ownRows(made, page);
}

/** A block in a column of a row, its own height kept. */
const inPlace = (b: Block, { row, col, w }: NonNullable<Block["at"]>): Block =>
  ({ ...b, at: { row, col, w, ...(b.at?.h ? { h: b.at.h } : {}) } }) as Block;

const ITEMS: ReadonlySet<string> = new Set(["bullet", "numbered", "todo"]);
/**
 * Blocks pasted into a text block where its text is selected (`start`..`end`): the text before joins the first one
 * when that is plain text, the text after joins the last; an empty plain block becomes the first one, and an empty
 * item the first of a list. A table keeps its lines to itself (task 238). What hangs from the block stays right under
 * it (a closed toggle's stays hidden), and the rest of what is pasted goes after that; pasted in the middle of an item,
 * its nested ones go with its end, as with Enter. Where the caret ends: at the end of what was pasted.
 */
export function pastedInto(
  blocks: readonly Block[],
  at: { id: string; start: number; end: number },
  incoming: readonly Block[],
  newId: () => string,
): { blocks: Block[]; focus: { block: string; at: number } } | null {
  const i = blocks.findIndex((b) => b.id === at.id);
  const here = blocks[i];
  if (!isTextBlock(here) || !incoming.length) return null;
  const head = here.text.slice(0, at.start);
  const tail = here.text.slice(at.end);
  const made = fresh(incoming, newId, indentOf(here), here.at, blocks);
  const out: Block[] = [];
  const first = made[0] as Block;
  const table = (b: Block) => b.type === "text" && !!tableOf(b.text);
  if (!head && (here.type === "text" || (ITEMS.has(here.type) && ITEMS.has(first.type))))
    out.push({ ...first, id: here.id } as Block);
  else if (first.type === "text" && isTextBlock(first) && !table(first))
    out.push({ ...here, text: head + first.text });
  else out.push({ ...here, text: head }, first);
  const closed = here.type === "toggle" && !here.open;
  const keeps = closed || (!tail && (here.type === "toggle" || ITEMS.has(here.type)));
  const under = keeps ? withChildren(blocks, i).slice(1) : [];
  out.push(...made.slice(1));
  out.splice(1, 0, ...under);
  // What is pasted deeper than a closed toggle would come in out of sight: it opens, as with Enter.
  const next = out[1 + under.length];
  if (closed && next && indentOf(next) > indentOf(here))
    out[0] = { ...out[0], open: true } as Block;
  const last = out[out.length - 1] as Block;
  let focus: { block: string; at: number };
  if (isTextBlock(last) && last.type !== "code" && !table(last)) {
    focus = { block: last.id, at: last.text.length };
    out[out.length - 1] = { ...last, text: last.text + tail } as Block;
  } else {
    const after: Block = {
      id: newId(),
      type: "text",
      text: tail,
      ...(here.at ? { at: here.at } : {}),
    };
    out.push(after);
    focus = { block: after.id, at: 0 };
  }
  return {
    blocks: [...blocks.slice(0, i), ...out, ...blocks.slice(i + 1 + under.length)],
    focus,
  };
}

/** How many numbered items lead to the block at `i`: the number an item there would show, less one. */
export function countedAbove(blocks: readonly Block[], i: number): number {
  const base = indentOf(blocks[i] as Block);
  let n = 0;
  for (let k = i - 1; k >= 0; k--) {
    const b = blocks[k] as Block;
    if (indentOf(b) > base) continue;
    if (b.type !== "numbered" || indentOf(b) < base) break;
    n++;
  }
  return n;
}

/** Blocks pasted in place of selected ones (a cut and paste, or a paste over a selection). */
export function replacedBy(
  blocks: readonly Block[],
  ids: readonly string[],
  incoming: readonly Block[],
  newId: () => string,
): Block[] {
  const chosen = new Set(ids);
  const first = blocks.findIndex((b) => chosen.has(b.id));
  if (first < 0) return [...blocks];
  const rest = blocks.filter((b) => !chosen.has(b.id));
  // In the column of the first, while something of its row stays.
  const at = blocks[first]?.at;
  const made = fresh(
    incoming,
    newId,
    0,
    rest.some((b) => b.at?.row === at?.row) ? at : undefined,
    rest,
  );
  rest.splice(first, 0, ...made);
  return rest.length ? rest : [{ id: newId(), type: "text", text: "" }];
}

/**
 * Lines pasted from outside: a list of them copied from a file, a chat or a web page is a block a line (problem 70),
 * where the Markdown reader makes one paragraph of the lines with no blank one between. A table's lines (with
 * its bars outside or not) and a callout's («> [!…]») stay together, or they would stop being one.
 */
export function linesApart(blocks: readonly Block[], newId: () => string): Block[] {
  return blocks.flatMap((b) => {
    if (b.type !== "text" || !b.text.includes("\n")) return [b];
    const lines = b.text.split("\n");
    if (/^\s*>\s*\[!/.test(b.text) || lines.every((l) => l.trimStart().startsWith("|"))) return [b];
    // A table with or without its outer bars, whole; the lines before it, apart (problem 272).
    const table = tableOf(b.text);
    const above = table ? (table.before ? table.before.split("\n") : []) : lines;
    const own = above.filter((l) => l.trim()).map((l) => l.trimEnd());
    if (table) own.push(lines.slice(above.length).join("\n"));
    return own.map((text, i) => ({ ...b, id: i ? newId() : b.id, text }));
  });
}
