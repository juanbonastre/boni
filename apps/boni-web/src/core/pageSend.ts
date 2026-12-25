/**
 * How a page's kept write goes to the server (task 209): a page's saves one at a time, each made on the version the
 * last left, and what goes is the page's kept write as it is when its turn comes, never a copy taken while it waited
 * (a save queued behind one that merged would write the merge's input back over it). Pages do not wait for one
 * another: a save with no answer holds only its own page's.
 *
 * A kept write carries its base, the copy of the page it was made on, so one kept on the device and sent at the next
 * start merges like any other. Whatever else is learnt of the page is joined with it at once by block
 * (core/pageMerge.ts), shown and kept: the server's page in a refusal for being stale (`send`), the page read again
 * (`arrived`), what another window left on the device (`adopt`). So what is on the screen is always the newest copy
 * here with the kept write over it. A page past a limit is held, and one refused is kept with what comes after it:
 * both said on the page, by page.
 */
import { PAGE_LIMITS, type PageLimitPassed } from "@boni/views";
import type { Page } from "./agent.ts";
import { landed, mergePages, type PageSide, pageMark, side } from "./pageMerge.ts";
import {
  answered,
  baseOf,
  blankBase,
  creating,
  goneMarks,
  merged,
  type PageBase,
  type PagePatch,
  type PageWrite,
  pageOver,
  pageWrite,
  refusedPage,
  type UnsentWrite,
} from "./unsent.ts";

/** How many saves' marks a write keeps while their answers have not come (one is in flight at a time). */
const SENT_KEPT = 20;
/** How many times a save refused as stale is merged and sent again before it is said as refused. */
const STALE_TRIES = 3;

export interface PageSendDeps {
  /** The writes kept to send, read at each turn. */
  list(): readonly UnsentWrite[];
  /** The list as the sender leaves it (a save answered, a base moved on, a merge). */
  put(list: UnsentWrite[]): void;
  /** The server's copy of each page as this window last had it: what a page with no kept write is changed on. */
  bases: Map<string, Page>;
  update(id: string, body: PagePatch & { base?: number }): Promise<Page | null>;
  /** The page a refusal for being stale carries (null: it is not one, or holds what this version cannot read). */
  stale(e: unknown): Page | null;
  /** The status of a refusal (null: no answer, the server failed or the page is in the trash: the write stays as it is). */
  refused(e: unknown): number | null;
  /** What this window shows of page `id` when it is the open one (null otherwise). */
  open(id: string): PageSide | null;
  /** What of page `id` waits for its pause to be kept (null: nothing). */
  pending(id: string): PagePatch | null;
  /** The server refused a save and has not what is kept: on the device at once, whatever becomes of the app. */
  keep(): void;
  /** A page's kept write joined with what changed elsewhere: shown, and what waited for its pause is in it. */
  merged(id: string, page: PageSide, changed: boolean): void;
  /** The pages not saved, each with the limits it passes (none: refused). */
  held(held: Readonly<Record<string, readonly PageLimitPassed[]>>): void;
  newId(): string;
  now(): number;
}

export interface PageSender {
  /** A page's change into the kept writes, with the copy it is made on when the page has none kept yet. */
  add(w: UnsentWrite): void;
  /** Page `id`'s kept write, sent when its turn comes: the server's page, or null when nothing went. */
  send(id: string): Promise<Page | null>;
  /** The page as the server just gave it: the newest copy this window has, its kept write joined with it. */
  arrived(page: Page): Page;
  /** A page's write another window left on the device: this window's from now on, joined with what it has. */
  adopt(w: PageWrite): void;
  /** What of page `id` something else sent for this window (a phone's worker): `patch`, taken by the server. */
  sentFor(id: string, patch: PagePatch): void;
}

export function pageSender(d: PageSendDeps): PageSender {
  /** Each page's saves, one after another. */
  const queues = new Map<string, Promise<unknown>>();
  /** The marks of what was sent for this window of a page with no kept write: its next one takes them. */
  const loose = new Map<string, string[]>();
  let held: Record<string, readonly PageLimitPassed[]> = {};
  /** Each page the server answered is too large, and its kept write then (`at`): not sent again until it changes. */
  const large = new Map<string, number>();
  const hold = (id: string, over: readonly PageLimitPassed[]) => {
    held = { ...held, [id]: over };
    d.held(held);
  };
  const release = (id: string) => {
    if (!(id in held)) return;
    const { [id]: _gone, ...rest } = held;
    held = rest;
    d.held(held);
  };
  const entry = (id: string) =>
    d.list().find((x): x is PageWrite => x.kind === "page" && x.id === id);
  const change = (id: string, f: (w: PageWrite) => PageWrite) =>
    d.put(d.list().map((x) => (x.kind === "page" && x.id === id ? f(x) : x)));
  const marked = (marks: readonly string[] = [], more: readonly string[] = []) =>
    [...marks.filter((m) => !more.includes(m)), ...more].slice(-SENT_KEPT);

  /**
   * Whether page `id` is past a limit (the server would refuse it: it waits, kept, for a change within them), said on
   * the page as soon as it is typed and until nothing is over, with or without a connection.
   */
  function limited(id: string): boolean {
    const w = entry(id);
    const over = w ? pageOver(w) : [];
    if (over.length) hold(id, over);
    // Too large, it stays said until a save of it goes in: only the server weighs it.
    else if (held[id]?.length && !large.has(id)) release(id);
    return over.length > 0 || (w !== undefined && large.get(id) === w.at);
  }

  /**
   * What this window has of page `id` (made on `base`) joined with `theirs`, both changed from `from`: its kept write
   * from now on, made on `onto`, and shown. It goes also when `onto` holds it all already (its answer was
   * lost): on the desktop only an answer takes it off the device. In the trash (task 211), it still is.
   */
  function join(
    id: string,
    base: PageSide,
    from: PageSide,
    theirs: PageSide,
    onto: PageBase,
    sent: string[],
  ) {
    // A page not open is what its kept write and what waits for its pause make of it (a rename from the list).
    const here = d.open(id) ?? { ...side(base), ...entry(id)?.patch, ...d.pending(id) };
    const r = mergePages(from, here, theirs, d.newId);
    const patch = { title: r.page.title.trim(), icon: r.page.icon, spec: r.page.spec };
    // Newer than any save of it in flight, whose answer says nothing of what was joined.
    const gone = goneMarks(entry(id));
    d.put(merged(d.list(), { ...pageWrite(id, patch, d.now()), base: onto, sent, ...gone }));
    d.merged(id, r.page, r.merged);
    limited(id);
  }

  /** The server's page `now` is the copy here, and page `id`'s kept write is made on it. */
  function rebase(id: string, now: Page) {
    d.bases.set(id, now);
    const w = entry(id);
    if (!w?.base) return;
    join(id, w.base, landed(w.base, now, w.sent ?? []), now, baseOf(now), []);
  }

  async function sendNow(id: string): Promise<Page | null> {
    for (let tries = 0; ; tries++) {
      const w = entry(id);
      // Answered already (a save before it took all it held).
      if (!w) return d.bases.get(id) ?? null;
      if (limited(id)) return null;
      const { base } = w;
      const mark = pageMark(w.patch, base?.spec);
      if (base) change(id, (x) => ({ ...x, sent: marked(x.sent, [mark]) }));
      const at = d.now();
      try {
        const page = await d.update(id, base ? { ...w.patch, base: base.version } : w.patch);
        if (page && (d.bases.get(id)?.version ?? 0) <= (page.version ?? 0)) d.bases.set(id, page);
        // Out of the list, unless it changed since it left: then the rest is made on this answer (or on a newer copy
        // that came meanwhile).
        d.put(
          answered(d.list(), w.path, at).map((x) => {
            if (x.kind !== "page" || x.id !== id || !page) return x;
            if ((x.base?.version ?? 0) > (page.version ?? 0)) return x;
            const { sent: _s, ...rest } = x;
            return { ...rest, base: baseOf(page) };
          }),
        );
        large.delete(id);
        if (!limited(id)) release(id);
        return page;
      } catch (e) {
        const now = d.stale(e);
        if (now && base && tries < STALE_TRIES) {
          // Unless a newer copy came while it was in flight and it is made on that one already.
          if (entry(id)?.base?.version === base.version) rebase(id, now);
          d.keep();
          continue;
        }
        const status = d.refused(e);
        if (status !== null) {
          if (refusedPage(status) === "gone") {
            d.put(answered(d.list(), w.path, at));
            release(id);
          } else {
            // Refused as it is: kept, so it goes with the next change (its name or icon too), said not saved.
            change(id, (x) => ({ ...x, sent: (x.sent ?? []).filter((m) => m !== mark) }));
            if (status === 413) {
              large.set(id, w.at);
              hold(id, [{ limit: "size", max: PAGE_LIMITS.size, length: 0 }]);
            } else hold(id, []);
          }
        }
        throw e;
      }
    }
  }

  /**
   * What a page's first kept write is made on: the copy here; none, a page made here is made empty by the server. A
   * page whose copy was never here has version 0, which no page has: its text is joined with the server's, never
   * written over it (a name or an icon alone needs none, it replaces only itself).
   */
  function startOf(w: PageWrite): PageBase | undefined {
    const known = d.bases.get(w.id);
    if (known) return baseOf(known);
    if (creating(d.list(), w.id)) return blankBase(1);
    return w.patch.spec ? blankBase(0) : undefined;
  }

  return {
    add(w) {
      if (w.kind !== "page") return d.put(merged(d.list(), w));
      const had = entry(w.id);
      const base = had?.base ? undefined : startOf(w);
      const sent = loose.get(w.id);
      loose.delete(w.id);
      d.put(merged(d.list(), { ...w, ...(base ? { base } : {}), ...(sent ? { sent } : {}) }));
      limited(w.id);
    },
    send(id) {
      const run = (queues.get(id) ?? Promise.resolve()).then(() => sendNow(id));
      const done = run.catch(() => undefined);
      queues.set(id, done);
      void done.then(() => queues.get(id) === done && queues.delete(id));
      return run;
    },
    arrived(page) {
      const { id } = page;
      const known = d.bases.get(id);
      const base = entry(id)?.base;
      // A newer copy is here (a save answered while this one came, a kept write made on it): that one stays.
      const had = base && base.version > (known?.version ?? 0) ? { ...page, ...base } : known;
      if (had && (had.version ?? 0) > (page.version ?? 0)) {
        d.bases.set(id, had);
        return had;
      }
      if (base && base.version !== baseOf(page).version) rebase(id, page);
      else d.bases.set(id, page);
      // What was sent for this window is in it: nothing left to tell apart.
      if (known && known.version !== page.version) loose.delete(id);
      return page;
    },
    adopt(w) {
      const mine = entry(w.id);
      const open = d.open(w.id);
      const known = d.bases.get(w.id);
      const here = mine?.base ?? (known && baseOf(known));
      if ((!mine && !open) || !here) {
        d.put(merged(d.list(), w));
        limited(w.id);
        return;
      }
      const there = w.base ?? here;
      // Both come from the older copy: the newer one is it with what others changed.
      const [old, onto] = there.version < here.version ? [there, here] : [here, there];
      const sent = marked(mine?.sent, w.sent);
      join(w.id, here, old, { ...side(there), ...w.patch }, onto, sent);
    },
    sentFor(id, patch) {
      large.delete(id);
      const mark = pageMark(patch, (entry(id)?.base ?? d.bases.get(id))?.spec);
      if (entry(id)) return change(id, (x) => ({ ...x, sent: marked(x.sent, [mark]) }));
      loose.set(id, marked(loose.get(id), [mark]));
      release(id);
    },
  };
}
