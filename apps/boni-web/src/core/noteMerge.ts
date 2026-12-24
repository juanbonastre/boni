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
  textMark,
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

/** From here two texts are taken for one that was changed. */
const ALIKE = 0.3;
/** The score of the same words: more than any run of others that are only alike. */
const SAME = 1000;
const grown = (a: string, b: string) => b.startsWith(`${a}\n`) || b.endsWith(`\n${a}`);
/** How much of two blocks is the same, from 0 to 1. */
function likeness(x: Block, y: Block): number {
  const [a, b] = [textOf(x), textOf(y)];
  // Only lines more at its start or its end, however many.
  if (a && b && (grown(a, b) || grown(b, a))) return 1;
  return a === null || b === null ? (sameThing(x, y) ? 1 : 0) : alike(a, b);
}

/**
 * The id each block of `other` has in `known`, by its own: only those that are the same block there. `stays`: whether
 * a block found in another place (its id in `known` and in `other`) is still on the third side; one deleted there and
 * written here again is new.
 */
export function sameBlocks(
  known: readonly Block[],
  other: readonly Block[],
  stays: (known: string, other: string) => boolean = () => true,
): Map<string, string> {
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
      const near = likeness(known[fi + i] as Block, other[fj + j] as Block);
      return near >= ALIKE ? near : 0;
    }))
      take(fi + i, fj + j);
    if (i1 < n || j1 < m) take(s + i1, s + j1);
    [i0, j0] = [i1 + 1, j1 + 1];
  }
  // What is left, there once on each side: a block taken to another place (task 267: changed on the other side, it
  // stayed twice, once where it was and once where it went).
  const found = new Set(ids.values());
  const once = (list: readonly Block[], as: readonly string[]) => {
    const at = new Map<string, Block | null>();
    list.forEach((x, i) => {
      if (textOf(x) !== "") at.set(as[i] as string, at.has(as[i] as string) ? null : x);
    });
    return at;
  };
  const there = once(other, b);
  for (const [words, x] of once(known, a)) {
    const y = there.get(words);
    if (x && y && !found.has(x.id) && !ids.has(y.id) && stays(x.id, y.id)) ids.set(y.id, x.id);
  }
  return ids;
}

const blockMark = (b: Block) => textMark(says(b));

/**
 * What a save of `text` takes to the server (`BodyMade.own`): the marks of its blocks that `base` does not have, by
 * what each says, and with a «-» before them those of `base` that it no longer has. Asked at every save, so only what
 * lies between the first and the last paragraph that changed is read (A-15), from a line and up to a line that are
 * inside nothing (a toggle, an item); a change after a fence is left open there reads both whole.
 */
export function blocksSent(base: string, text: string): string[] {
  const most = Math.min(base.length, text.length);
  let s = 0;
  while (s < most && base[s] === text[s]) s++;
  let e = 0;
  while (e < most - s && base[base.length - 1 - e] === text[text.length - 1 - e]) e++;
  let start = s - 1;
  do start = start > 0 ? text.lastIndexOf("\n\n", start - 1) : -1;
  while (start > 0 && !/\S/.test(text[start + 2] ?? ""));
  start = Math.max(start, 0);
  let end = text.length - e - 1;
  do end = text.indexOf("\n\n", end + 1);
  while (end >= 0 && !/\S/.test(text[end + 2] ?? ""));
  const after = end < 0 ? 0 : text.length - end;
  const fences = (x: string) => x.split("\n").filter((l) => /^\s*(?:```|~~~)/.test(l)).length;
  const whole =
    fences(text.slice(0, start)) % 2 || fences(text.slice(start, text.length - after)) % 2;
  const marks = (x: string) =>
    readMarkdown(whole ? x : x.slice(start, x.length - after)).blocks.map(blockMark);
  const [had, has] = [marks(base), marks(text)];
  const [first, last] = [new Set(had), new Set(has)];
  return [
    ...has.filter((x) => !first.has(x)),
    ...had.filter((x) => !last.has(x)).map((x) => `-${x}`),
  ];
}

/**
 * What both sides wrote anew and is one block (a save of this window that arrived with no answer), by the id `there`
 * gives it: the same words in the same place, or, of those `sent` from here, the one it was changed into. Only alike,
 * or somewhere else in the note, they are two (task 248: a line of a list took the depth of another written far from
 * it, and that one came to its side).
 */
function sameAdded(
  mine: readonly Block[],
  there: readonly Block[],
  sent: (b: Block) => Block | null,
): Map<string, string> {
  const here = new Set(mine.map((b) => b.id));
  const shared = new Set(there.flatMap((b) => (here.has(b.id) ? [b.id] : [])));
  /** Each side's new blocks by the block of both they follow. */
  const runs = (list: readonly Block[]) => {
    const by = new Map<string, Block[]>();
    let after = "";
    for (const b of list)
      if (shared.has(b.id)) after = b.id;
      else by.set(after, [...(by.get(after) ?? []), b]);
    return by;
  };
  const theirs = runs(there);
  const ids = new Map<string, string>();
  for (const [after, own] of runs(mine)) {
    const others = theirs.get(after) ?? [];
    const from = others.map(sent);
    const [a, b] = [own.map(says), others.map((x, j) => says(from[j] ?? x))];
    /** The same words before any that are only alike. */
    const score = (i: number, j: number) => {
      if (a[i] === b[j]) return SAME;
      const was = from[j];
      const near = was ? likeness(own[i] as Block, was) : 0;
      return near >= ALIKE ? near : 0;
    };
    for (const [i, j] of a.length * b.length > PAIRS
      ? anchors(a, b)
      : paired(a.length, b.length, score))
      ids.set((others[j] as Block).id, (own[i] as Block).id);
  }
  return ids;
}

/** The most lines looked at of what was added after a paragraph sent from here. */
const LINES_AFTER = 50;
/**
 * A block of theirs as a save from here took it there (`known`: whether one was sent), or null: also with lines the
 * assistant added after it since, which are of the same paragraph (task 267).
 */
function asSent(b: Block, known: (b: Block) => boolean): Block | null {
  if (known(b)) return b;
  let text = textOf(b) ?? "";
  for (let n = 0; n < LINES_AFTER && text.includes("\n"); n++) {
    text = text.slice(0, text.lastIndexOf("\n"));
    const before = { ...b, text } as Block;
    if (known(before)) return before;
  }
  return null;
}

/**
 * The text both sides started from with what this window's saves took to the server since, as `there` has it (`sent`,
 * the blocks they had; `cut`, those of the start they no longer did): an answer that was lost, or that had not come
 * yet, made its own words look written elsewhere, and a paragraph gone on with here stayed twice, or was lost when its
 * deletion was undone (task 248). Whether such a save arrived is not known, and another device may have written the
 * same words: so nothing `there` has is taken out by this, only what this window has now goes over what it had.
 */
function withSent(
  base: readonly Block[],
  mine: readonly Block[],
  there: readonly Block[],
  sent: (b: Block) => Block | null,
  cut: (b: Block) => boolean,
): Block[] {
  const here = new Map(mine.map((b) => [b.id, b]));
  const now = new Map(there.map((b) => [b.id, b]));
  const has = new Set(base.map((b) => b.id));
  const out = base.flatMap((b) => {
    const [m, s] = [here.get(b.id), now.get(b.id)];
    // Deleted from here, and there again here (Undo).
    if (!s) return m && cut(b) ? [] : [b];
    const got = sent(s);
    // Lines after what was sent that were there from the start are not added since: that save did not get there.
    const more = got !== s && `${textOf(s)}\n`.startsWith(`${textOf(b)}\n`);
    const ours = more ? null : got;
    if (!m || textOf(s) === textOf(b)) return [m && says(m) !== says(b) && ours ? ours : b];
    if (ours) return [ours];
    // The words of the start, brought back here (Undo), and others there in their place: both stay.
    return cut(b) && !textOf(s)?.includes(textOf(b) ?? "") ? [] : [b];
  });
  there.forEach((b, i) => {
    const ours = here.has(b.id) && !has.has(b.id) && sent(b);
    if (!ours) return;
    let at = 0;
    for (let j = i - 1; j >= 0 && !at; j--)
      at = out.findIndex((x) => x.id === (there[j] as Block).id) + 1;
    out.splice(at, 0, ours);
  });
  return out;
}

/** A text as blocks that have the ids of `known` where they are its blocks, and its source with them. */
function readAs(
  text: string,
  known: readonly Block[],
  newId: () => string,
  stays: (known: string, read: string) => boolean,
): { blocks: Block[]; source: MarkdownSource } {
  const { blocks, source } = readMarkdown(text);
  const ids = sameBlocks(known, blocks, stays);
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

/**
 * `mine`, this window's blocks (their ids stay), and `theirs`, the server's text, both changed from the text `base`;
 * `own`, the marks of the blocks this window has sent since and `theirs` may have from it (`blocksSent`).
 */
export function mergeNote(
  base: string,
  mine: readonly Block[],
  theirs: string,
  newId: () => string,
  own: readonly string[] = [],
): NoteMerged {
  const kept = sameBlocks(readMarkdown(theirs).blocks, readMarkdown(base).blocks);
  const here = new Set(mine.map((b) => b.id));
  const from = readAs(base, mine, newId, (_, b) => kept.has(b));
  const there = readAs(theirs, from.blocks, newId, (id) => here.has(id));
  const marks = new Set(own);
  const sent = (b: Block) => (marks.size ? asSent(b, (x) => marks.has(blockMark(x))) : null);
  const cut = (b: Block) => marks.size > 0 && marks.has(`-${blockMark(b)}`);
  // What both sides wrote the same is one block, whether or not it was in the text they started from.
  const added = sameAdded(mine, there.blocks, sent);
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
  const r = mergePages(
    side(withSent(from.blocks, mine, blocks, sent, cut)),
    side(mine),
    side(blocks),
    newId,
  );
  const out = r.page.spec.blocks;
  return { blocks: out, source, text: writeMarkdown(out, source), merged: r.merged };
}
