/**
 * A note written in two places at once (task 245): its text here and the one the server has now, each against the text
 * both started from, joined by the rules of a page (core/pageMerge.ts): what one side changed is that side's, and a
 * paragraph changed on both stays twice, this window's first. A note is Markdown, whose blocks have no ids of their own
 * (`md<N>`, by their order): the same block of each text is found first by what it says, as `diff` matches lines, and
 * then, between two that are the same on both sides, by how much alike they are.
 */
import {
  blockKey,
  type MarkdownSource,
  type PageBlock,
  readMarkdown,
  writeMarkdown,
} from "@boni/views";
import { mergePages } from "./pageMerge.ts";

type Block = PageBlock;

const says = (b: Block) => blockKey({ ...b, id: "" });
const textOf = (b: Block): string | null =>
  "text" in b && typeof b.text === "string" ? b.text : null;
/** Two blocks without text (an image, a chart) that are one with other settings: every word they say is the same. */
const sameThing = (x: Block, y: Block): boolean => {
  const words = (b: Block) =>
    JSON.stringify(JSON.parse(says(b)), (_key, v) =>
      typeof v === "number" || typeof v === "boolean" ? undefined : v,
    );
  return x.type === y.type && words(x) === words(y);
};

/** Over this many pairs, only what is there once on each side is looked for (`anchors`). */
const PAIRS = 4_000_000;

/** What each list has once and both have, in the order both have it: the longest such run. */
function anchors(a: readonly string[], b: readonly string[]): [number, number][] {
  const once = (list: readonly string[]) => {
    const at = new Map<string, number>();
    list.forEach((x, i) => {
      at.set(x, at.has(x) ? -1 : i);
    });
    return at;
  };
  const there = once(b);
  const pairs = [...once(a)].flatMap(([x, i]): [number, number][] => {
    const j = there.get(x) ?? -1;
    return i >= 0 && j >= 0 ? [[i, j]] : [];
  });
  // The longest increasing run of their places in `b`: `ends[k]`, the pair that ends the best run of k + 1.
  const ends: number[] = [];
  const before = pairs.map(([, j], p) => {
    let [lo, hi] = [0, ends.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((pairs[ends[mid] as number] as [number, number])[1] < j) lo = mid + 1;
      else hi = mid;
    }
    ends[lo] = p;
    return lo ? (ends[lo - 1] as number) : -1;
  });
  const out: [number, number][] = [];
  for (let p = ends.at(-1) ?? -1; p >= 0; p = before[p] as number)
    out.push(pairs[p] as [number, number]);
  return out.reverse();
}

/** The pairs of the longest run of matches, in order, by a score of each pair (0: they do not match). */
function paired(n: number, m: number, score: (i: number, j: number) => number): [number, number][] {
  if (!n || !m || n * m > PAIRS) return [];
  const best = new Float64Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const s = score(i, j);
      best[at(i, j)] = Math.max(
        best[at(i + 1, j)] as number,
        best[at(i, j + 1)] as number,
        s > 0 ? s + (best[at(i + 1, j + 1)] as number) : 0,
      );
    }
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    const s = score(i, j);
    if (s > 0 && best[at(i, j)] === s + (best[at(i + 1, j + 1)] as number)) out.push([i++, j++]);
    else if (best[at(i, j)] === best[at(i + 1, j)]) i++;
    else j++;
  }
  return out;
}

/** How much of two texts is the same at their start and end, from 0 to 1. */
function alike(a: string, b: string): number {
  const most = Math.min(a.length, b.length);
  let s = 0;
  while (s < most && a[s] === b[s]) s++;
  let e = 0;
  while (e < most - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return (s + e) / Math.max(a.length, b.length, 1);
}

/** The id each block of `other` has in `known`, by its own: only those that are the same block there. */
export function sameBlocks(known: readonly Block[], other: readonly Block[]): Map<string, string> {
  const ids = new Map<string, string>();
  const a = known.map(says);
  const b = other.map(says);
  const take = (i: number, j: number) => ids.set((other[j] as Block).id, (known[i] as Block).id);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) take(s, s++);
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) {
    take(a.length - 1 - e, b.length - 1 - e);
    e++;
  }
  const [n, m] = [a.length - s - e, b.length - s - e];
  const exact =
    n * m > PAIRS
      ? anchors(a.slice(s, s + n), b.slice(s, s + m))
      : paired(n, m, (i, j) => (a[s + i] === b[s + j] ? 1 : 0));
  let [i0, j0] = [0, 0];
  for (const [i1, j1] of [...exact, [n, m] as [number, number]]) {
    // Between two that are the same: those changed, by how much alike they are.
    const [fi, fj] = [s + i0, s + j0];
    for (const [i, j] of paired(i1 - i0, j1 - j0, (i, j) => {
      const [x, y] = [known[fi + i] as Block, other[fj + j] as Block];
      if (textOf(x) === null || textOf(y) === null) return sameThing(x, y) ? 1 : 0;
      const near = alike(textOf(x) ?? "", textOf(y) ?? "");
      return near >= 0.3 ? near : 0;
    }))
      take(fi + i, fj + j);
    if (i1 < n || j1 < m) take(s + i1, s + j1);
    [i0, j0] = [i1 + 1, j1 + 1];
  }
  return ids;
}

/** A text as blocks that have the ids of `known` where they are its blocks, and its source with them. */
function readAs(
  text: string,
  known: readonly Block[],
  newId: () => string,
): { blocks: Block[]; source: MarkdownSource } {
  const { blocks, source } = readMarkdown(text);
  const ids = sameBlocks(known, blocks);
  // One that says its own id (a block of Boni's, which others may name) keeps it; `md<N>` is only its place.
  const taken = new Set(known.map((b) => b.id));
  const own = blocks.map(
    (b): Block => ({
      ...b,
      id: ids.get(b.id) ?? (/^md\d+$/.test(b.id) || taken.has(b.id) ? newId() : b.id),
    }),
  );
  const spans = new Map(
    blocks.map((b, i) => {
      const span = source.spans.get(b.id) as { from: number; to: number; index: number };
      const now = own[i] as Block;
      return [now.id, { ...span, key: blockKey(now) }] as const;
    }),
  );
  return { blocks: own, source: { text, spans, ids: own.map((b) => b.id) } };
}

export interface NoteMerged {
  blocks: Block[];
  /** The server's text with each block's place in it: what the blocks are written over. */
  source: MarkdownSource;
  text: string;
  /** Whether it holds something this window did not have. */
  merged: boolean;
}

/** `mine`, this window's blocks (their ids stay), and `theirs`, the server's text, both changed from the text `base`. */
export function mergeNote(
  base: string,
  mine: readonly Block[],
  theirs: string,
  newId: () => string,
): NoteMerged {
  const from = readAs(base, mine, newId);
  // What both sides wrote the same is one block, whether or not it was in the text they started from.
  const known = [...from.blocks];
  const there = readAs(theirs, known, newId);
  const has = new Set(known.map((b) => b.id));
  const added = sameBlocks(
    mine.filter((b) => !has.has(b.id)),
    there.blocks.filter((b) => !has.has(b.id)),
  );
  const asMine = (id: string) => added.get(id) ?? id;
  const blocks = there.blocks.map((b): Block => ({ ...b, id: asMine(b.id) }));
  const source: MarkdownSource = {
    text: theirs,
    ids: blocks.map((b) => b.id),
    spans: new Map(
      blocks.map((b, i) => {
        const was = there.blocks[i] as Block;
        const span = there.source.spans.get(was.id) as { from: number; to: number; index: number };
        return [b.id, { ...span, key: blockKey(b) }] as const;
      }),
    ),
  };
  const side = (list: readonly Block[]) => ({
    title: "",
    icon: "",
    spec: { version: 1 as const, blocks: [...list] },
  });
  const r = mergePages(side(from.blocks), side(mine), side(blocks), newId);
  const out = r.page.spec.blocks;
  return { blocks: out, source, text: writeMarkdown(out, source), merged: r.merged };
}
