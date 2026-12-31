import { moveTo, outOfRow, type Where } from "./grid.ts";
import { type PageBlock, TEXT_BLOCKS } from "./page.ts";

/**
 * What hangs from a page's block: the ones nested under it by their depth, and what a closed toggle folds away. Moving
 * and deleting a block takes them along, in the editor and in the chat's `pages.move_block` and `pages.remove_block`,
 * which run this same code. Pure, as grid.ts.
 */

type Block = PageBlock;
type TextBlock = Extract<Block, { text: string }>;
const TEXT = new Set<string>(TEXT_BLOCKS);
export const isTextBlock = (b: Block | undefined): b is TextBlock => !!b && TEXT.has(b.type);
export const indentOf = (b: Block | undefined): number => (b && "indent" in b && b.indent) || 0;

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
export function deeper(b: Block, by: number): Block {
  if (!isTextBlock(b)) return b;
  const to = Math.max(0, Math.min(4, indentOf(b) + by));
  const { indent: _, ...rest } = b as TextBlock & { indent?: number };
  return (to ? { ...rest, indent: to } : rest) as Block;
}

/**
 * A block put above, below or beside another, as dropping it there does: beside one, or into a row's column, the block
 * itself (the same list when the row has no room); in the page's flow, with the ones nested under it. Null: it cannot go.
 */
export function putBy(
  blocks: readonly Block[],
  id: string,
  over: string,
  where: Where,
  hidden: ReadonlySet<string> = new Set(),
): Block[] | null {
  const target = blocks.find((b) => b.id === over);
  if (where === "left" || where === "right" || target?.at) return moveTo(blocks, id, over, where);
  return dropped(blocks, id, over, where, hidden)?.blocks ?? null;
}

/** A block, with the ones nested under it, to the page's first or last place. */
export function toEdge(blocks: readonly Block[], id: string, edge: "start" | "end"): Block[] {
  const i = blocks.findIndex((b) => b.id === id);
  const b = blocks[i];
  if (!b) return [...blocks];
  if (b.at) return outOfRow(blocks, id, edge);
  const group = withChildren(blocks, i);
  const rest = blocks.filter((x) => !group.includes(x));
  const out = indentOf(b) ? group.map((x) => deeper(x, -indentOf(b))) : group;
  return edge === "start" ? [...out, ...rest] : [...rest, ...out];
}
