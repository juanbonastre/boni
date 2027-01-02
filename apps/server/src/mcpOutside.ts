/**
 * What a connected assistant writes that comes from outside (docs/nucleo.md §4.2, D-200). The assistant reads a mail in
 * clear and nobody sees what it does with it, so code says it from what Boni gave it, as the audit keeps it: what it
 * writes is from outside when it goes over a text that already was, when it carries a piece of one it was given, or when
 * it read one whole a moment ago and may be telling it in its own words.
 */
import { deepLabel, type Val } from "@boni/agent";
import { MS_DAY } from "@boni/calendar";
import { join, type Label } from "@boni/entities";
import { BODY, type UserStore } from "@boni/store";

/** How long after an assistant reads whole something that came from outside what it writes may be made of it. */
export const RETOLD_MS = 60 * 60_000;
/** How long a piece of what it was given is looked for in what it writes. */
export const COPIED_MS = 7 * MS_DAY;
/** So many words in a row are a piece of a text, and not a way of speaking. */
const RUN = 8;
/** A text shorter than that counts when it is there whole; with fewer words than these it says nothing by itself. */
const WHOLE = 4;
/** A property with so many words is a text as a note's is, and a list gives it whole. */
const LONG = 40;
/** What a label says of where it came from, at most: some of the texts, and not each one ever read. */
const SOURCES = 10;
/** How many proposals already decided are looked at, for the titles `inbox` told. */
const DECIDED = 300;

/**
 * How many words a new text has to have to be taken for one told in its own words: any, in a note's own text; enough to
 * say something, in a name or a page; and a piece's, in what is added to a text that is not from outside, where a whole
 * title in passing («Hecho: …») does not close the rest of it to the chat either.
 */
export const LEAST = { text: 1, name: WHOLE, added: RUN } as const;

/** An address, a path or an id: one word, unless it has as many in it as a piece of a text. */
const ONE = /:\/\/|@|^[\w.-]+(\/[\w.-]+){2,}$|^[a-z]+_[0-9a-z]{16,}$/i;
/** Scripts that leave no space between words: each letter counts as one. */
const UNSPACED = /(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])/u;

/** A text's words, without accents, capitals or what marks them (Markdown, quotes, signs that are not seen). */
export function wordsOf(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .split(/\s+/)
    .flatMap((w) => {
      const parts = w.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return parts.length > 1 && parts.length < RUN && ONE.test(w)
        ? [parts.join("/")]
        : parts.flatMap((x) => x.split(UNSPACED));
    });
}

/** Every text inside a value, whatever it holds, the names of its parts too. */
function textsIn(v: unknown): string[] {
  if (typeof v === "string") {
    if (!/^\s*[[{]/.test(v)) return [v];
    try {
      const inside = JSON.parse(v) as unknown;
      return typeof inside === "object" ? textsIn(inside) : [v];
    } catch {
      return [v];
    }
  }
  if (Array.isArray(v)) return v.flatMap(textsIn);
  return v && typeof v === "object"
    ? Object.entries(v).flatMap(([k, x]) => [k, ...textsIn(x)])
    : [];
}

/** A number for some words in a row (53 bits: two that are not the same practically never meet), so that a week of mail fits. */
function hash(words: readonly string[], from: number, to: number): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = from; i < to; i++) {
    const w = words[i] as string;
    for (let k = 0; k <= w.length; k++) {
      const c = k < w.length ? w.charCodeAt(k) : 32;
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}
const runsOf = (words: readonly string[], n: number): number[] =>
  Array.from({ length: Math.max(0, words.length - n + 1) }, (_, i) => hash(words, i, i + n));

/** A text as it is looked for: in pieces of `n` words. */
interface Pieces {
  n: number;
  runs: Float64Array;
}
interface Known {
  version: number;
  words: number;
  pieces: Pieces[];
}
const piecesOf = (value: unknown): Omit<Known, "version"> => {
  const texts = textsIn(value).map(wordsOf);
  return {
    words: texts.reduce((n, w) => n + w.length, 0),
    pieces: texts
      .filter((w) => w.length >= WHOLE)
      .map((w) => {
        const n = Math.min(w.length, RUN);
        return { n, runs: Float64Array.from(runsOf(w, n)) };
      }),
  };
};

/** What each value given is made of, by record and field, kept while it does not change: a week of reading is not read at each write. */
const kept = new WeakMap<UserStore, { of: Map<string, Known>; size: number }>();
/** How many pieces are kept for one account, at most: 32 MB of them. */
const MOST_KEPT = 4_000_000;

const sizeOf = (k: Known) => k.pieces.reduce((n, p) => n + p.runs.length, 1);

function knownOf(store: UserStore, id: string, field: string): Known | null {
  const cache = kept.get(store) ?? { of: new Map<string, Known>(), size: 0 };
  kept.set(store, cache);
  const e = store.get(id, { body: false })?.entity;
  if (!e) return null;
  const key = `${id}|${field}`;
  const had = cache.of.get(key);
  if (had?.version === e.version) return had;
  const drop = (k: string, was: Known) => {
    cache.of.delete(k);
    cache.size -= sizeOf(was);
  };
  if (had) drop(key, had);
  const value = field === BODY ? store.get(id)?.entity.body : e.values[field];
  const is = { version: e.version, ...piecesOf(value) };
  cache.size += sizeOf(is);
  // The oldest go first, and one that does not fit by itself is not kept.
  for (const [k, was] of cache.of) {
    if (cache.size <= MOST_KEPT) break;
    drop(k, was);
  }
  if (cache.size <= MOST_KEPT) cache.of.set(key, is);
  else cache.size -= sizeOf(is);
  return is;
}

const byModel = (l: Label) => l.sources.some((s) => s.kind === "model");
/** Whether a record is itself from outside (a mail), and not one a model made of it: its title says so, whoever added to its text. */
function cameIn(store: UserStore, id: string): boolean {
  const s = store.get(id, { body: false });
  const title = s && s.labels[store.schema().types[s.entity.type]?.titleField ?? ""];
  return !!title && title.integrity === "external" && !byModel(title);
}

/** The texts from outside in the proposals that wait or were decided since: `inbox` tells their titles. */
function inProposals(store: UserStore, since: number): { value: string; label: Label }[] {
  const out: { value: string; label: Label }[] = [];
  const go = (v: Val) => {
    if (v.t === "list") v.items.forEach(go);
    else if (v.t === "rec") Object.values(v.fields).forEach(go);
    else if (typeof v.value === "string" && deepLabel(v).integrity === "external")
      out.push({ value: v.value, label: v.label });
  };
  const { journal } = store;
  for (const p of [
    ...journal.proposals("pending"),
    ...journal.decidedOf("entities.create", since, DECIDED),
  ]) {
    const values = (p.args as { values?: Record<string, Val> }).values ?? {};
    for (const v of Object.values(values)) if (v && typeof v === "object" && "t" in v) go(v);
  }
  return out;
}

export interface Outside {
  /** `l`, as the label of `value` written now: from outside when it is made with something that is (`LEAST`). */
  of(l: Label, value: unknown, least?: number): Label;
  /** The label of what is written over `was`, the text or the page that was there: made of both. */
  over(l: Label, was: Label | undefined): Label;
}

const outsideLabel = (l: Label, from: readonly Label[]): Label => {
  const { within: _, ...joined } = join(l, ...from);
  if (joined.sources.length <= SOURCES) return joined;
  const own = new Set(l.sources.map((s) => `${s.kind}:${s.id}`));
  const others = joined.sources.filter((s) => !own.has(`${s.kind}:${s.id}`));
  return { ...joined, sources: [...l.sources, ...others].slice(0, SOURCES) };
};

/** What this assistant was given from outside, read once and only when something is written. */
export function outsideOf(store: UserStore, by: string, now: number): Outside {
  let known: { copied: { label: Label; pieces: Pieces[] }[]; told: Label[] } | null = null;
  const given = () => {
    if (known) return known;
    const since = now - COPIED_MS;
    const copied: { label: Label; pieces: Pieces[] }[] = [];
    const told: Label[] = [];
    for (const r of store.audit.outsideGiven(by, since)) {
      const is = knownOf(store, r.entity, r.field);
      if (!is) continue;
      if (is.pieces.length) copied.push({ label: r.label, pieces: is.pieces });
      // One a model made of it already (a task taken from a mail, another assistant's note) is at second hand: what
      // copies it is from outside, but not all that is written after reading it, or soon everything would be.
      if (
        r.at >= now - RETOLD_MS &&
        (r.field === BODY || is.words >= LONG) &&
        (!byModel(r.label) || cameIn(store, r.entity))
      )
        told.push(r.label);
    }
    if (store.audit.countActions({ from: since, to: now + 1, byPrefix: by, tool: "mcp.inbox" }))
      for (const p of inProposals(store, since))
        copied.push({ label: p.label, pieces: piecesOf(p.value).pieces });
    known = { copied, told };
    return known;
  };
  const over = (l: Label, was: Label | undefined) =>
    was?.integrity === "external" ? outsideLabel(l, [was]) : l;
  return {
    over,
    of(l, value, least = LEAST.text) {
      const texts = textsIn(value)
        .map(wordsOf)
        .filter((w) => w.length >= least);
      if (!texts.length) return l;
      const { copied, told } = given();
      const bySize = new Map<number, Set<number>>();
      const has = (n: number) => {
        const s = bySize.get(n) ?? new Set(texts.flatMap((w) => runsOf(w, n)));
        bySize.set(n, s);
        return s;
      };
      const from = copied
        .filter((g) => g.pieces.some((p) => p.n >= least && p.runs.some((r) => has(p.n).has(r))))
        .map((g) => g.label);
      return from.length || told.length ? outsideLabel(l, [...from, ...told]) : l;
    },
  };
}
