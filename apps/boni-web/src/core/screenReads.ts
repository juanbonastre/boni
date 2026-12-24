/**
 * What is on the screen made of collections' rows (a page's figures, bars and charts, its blocks fed by an automation, a
 * list of what one counts) and what it was made of, so that what changes elsewhere asks again only for what it changes
 * (task 279). Every such answer says the store's version it was read at and the collections it read; the question the
 * open tables already ask every few seconds (`GET api/data/changes`, A-15) says which collections changed since, and
 * when. A server from before says neither, and nothing is asked.
 *
 * It asks at a pace the server can take: one part again at most every few seconds, a tenth of the time at most when an
 * answer takes long, and further apart each time it fails.
 */

/** What an answer was made of. */
export interface MadeOf {
  version: number;
  reads: readonly string[];
}

/** Something on the screen: its parts, by a name of its own, and how some of them are asked again. */
export interface OnScreen {
  parts(): ReadonlyMap<string, MadeOf>;
  /** Asks again for those parts, without a word on the screen; it fails when they did not come. */
  again(parts: string[]): Promise<void>;
}

/** What the server says changed since a version. */
export interface Heard {
  version: number;
  /** Too much, or a collection itself: everything is asked again. */
  full: boolean;
  /** The last change of each collection with one. */
  touched?: Readonly<Record<string, number>>;
}

/** One part is not asked again sooner than this after its last answer. */
const LEAST_MS = 4000;
/** Nor before as many times what that answer took: a slow server spends a tenth of its time on it. */
const REST = 10;
/** Whatever it took or failed, it is asked again within this. */
const MOST_MS = 60_000;

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

/** What an answer says it was made of; with `part`, that part of it. None from a server before task 279. */
export function madeIn(answer: unknown, part?: string): MadeOf | null {
  if (!isObj(answer) || !Number.isInteger(answer.version)) return null;
  const all = answer.reads;
  const reads = part === undefined ? all : isObj(all) ? all[part] : undefined;
  if (!Array.isArray(reads)) return null;
  return {
    version: answer.version as number,
    reads: reads.filter((x): x is string => typeof x === "string"),
  };
}

/**
 * What the parts asked again are made of now. One whose answer does not say it is no longer asked for: it would be told
 * to have changed for ever.
 */
export function remade(
  made: Map<string, MadeOf>,
  parts: readonly string[],
  got: ReadonlyMap<string, MadeOf>,
) {
  for (const id of parts) {
    const m = got.get(id);
    if (m) made.set(id, m);
    else made.delete(id);
  }
}

export class ScreenReads {
  private readonly shown = new Map<OnScreen, { busy: boolean; next: number; failed: number }>();
  /** The last change known of each collection, and up to which version that is known. */
  private readonly touched = new Map<string, number>();
  private upTo: number | null = null;
  /** The version of the last time everything had to be read again, and what was on the screen then. */
  private allAt = Number.NEGATIVE_INFINITY;
  private old = new WeakSet<MadeOf>();
  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  /** On the screen from now on; the answer is how it leaves it. */
  add(s: OnScreen): () => void {
    this.shown.set(s, { busy: false, next: 0, failed: 0 });
    return () => {
      this.shown.delete(s);
      if (this.shown.size) return;
      // Whatever is shown next may be another account's.
      this.touched.clear();
      this.upTo = null;
      this.allAt = Number.NEGATIVE_INFINITY;
      this.old = new WeakSet();
    };
  }

  private *made(): Iterable<MadeOf> {
    for (const s of this.shown.keys()) yield* s.parts().values();
  }

  /** The version to ask from; null with nothing on the screen that changes say anything of. */
  since(): number | null {
    let least: number | null = null;
    for (const m of this.made())
      if (m.reads.length) least = Math.min(least ?? m.version, m.version);
    return least === null ? null : Math.max(least, this.upTo ?? least);
  }

  heard(got: Heard) {
    this.upTo = got.version;
    if (got.full) {
      this.touched.clear();
      this.allAt = got.version;
      // Also those of a later version: a server gone back to a copy counts from an earlier one.
      for (const m of this.made()) this.old.add(m);
      return;
    }
    for (const [type, at] of Object.entries(got.touched ?? {}))
      this.touched.set(type, Math.max(this.touched.get(type) ?? 0, at));
  }

  private isOld(m: MadeOf): boolean {
    if (!m.reads.length) return false;
    if (this.old.has(m) || m.version < this.allAt) return true;
    return m.reads.some((type) => (this.touched.get(type) ?? 0) > m.version);
  }

  /** Asks again for what changed, each thing on the screen on its own and in its time. */
  ask() {
    const now = this.now();
    for (const [s, at] of this.shown) {
      if (at.busy || now < at.next) continue;
      const parts = [...s.parts()].flatMap(([part, m]) => (this.isOld(m) ? part : []));
      if (!parts.length) continue;
      at.busy = true;
      void s
        .again(parts)
        .then(
          () => {
            at.failed = 0;
            return Math.max(LEAST_MS, (this.now() - now) * REST);
          },
          () => LEAST_MS * 2 ** ++at.failed,
        )
        .then((wait) => {
          at.busy = false;
          at.next = this.now() + Math.min(wait, MOST_MS);
        });
    }
  }
}
