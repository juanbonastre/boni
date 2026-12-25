/**
 * Keeping this device's copy up to date (docs/datos.md §11.4): what changed since the last time, then what is still to
 * be brought, a collection at a time. One window does it at a time; what makes it ask is the store's business.
 */
import {
  type Answer,
  type Asked,
  begun,
  type CopyState,
  cleared,
  keepAnswer,
  keepSize,
  leaveOut,
  namesOf,
  noteOrder,
} from "./keep.ts";
import type { Tables } from "./tables.ts";

/** The most a device keeps (DT-42): what was measured, rounded. */
export const MOST = { records: 20_000, bytes: 50_000_000 };
/** What a collection that did not fit takes is asked again after this long. */
const SIZE_FOR = 12 * 3_600_000;

/** How the last pass ended. `old`: a server before this. `full`: no room on the device. `out`: it may keep nothing. */
export type Ended = "done" | "offline" | "old" | "full" | "failed" | "out" | "stopped";

export type Told =
  | { status: number; body: unknown }
  /** It did not reach the server. */
  | null;

export interface SyncOver {
  tables: Tables;
  ask(query: string): Promise<Told>;
  /** What he chose on this device, read again before each pass: another window may have changed it. */
  chosen?(): Promise<void>;
  /** Whether this device keeps a copy now: signed in, a personal device, not switched off. Asked at every step. */
  may(): boolean;
  /** The collections he took out on this device. */
  out(type: string): boolean;
  now(): number;
  /** One window at a time. */
  alone<T>(fn: () => Promise<T>): Promise<T>;
  /** After each part: what there is, and how many collections of those to keep are whole. */
  told(s: CopyState, part: { done: number; total: number }): void;
  most?: typeof MOST;
}

const query = (s: CopyState, whole: string | null) => {
  const p = new URLSearchParams();
  if (s.since !== null) {
    p.set("since", String(s.since));
    p.set("mark", s.mark);
    p.set("look", s.look);
    p.set("types", Object.keys(s.types).join(","));
    if (whole !== null) p.set("whole", whole);
    const after = whole !== null && s.types[whole]?.after;
    if (after) p.set("after", after);
  }
  return `api/data/copy?${p}`;
};

const isAnswer = (b: unknown): b is Answer =>
  typeof b === "object" &&
  b !== null &&
  typeof (b as Answer).version === "number" &&
  typeof (b as Answer).scope === "object" &&
  Array.isArray((b as Answer).rows) &&
  Array.isArray((b as Answer).gone);

const noRoom = (e: unknown) =>
  e instanceof Error || (typeof DOMException !== "undefined" && e instanceof DOMException)
    ? e.name === "QuotaExceededError"
    : false;

/**
 * Which collections to keep, in order: his pages, then the last ones he opened, then the rest by name; those that do
 * not fit in what is left of the most stay out, and one of a size not known yet is asked for.
 */
export function toKeep(
  s: CopyState,
  o: { out(type: string): boolean; name(type: string): string; now: number; most?: typeof MOST },
): { keep: string[]; over: string[] } {
  const most = o.most ?? MOST;
  const order = Object.keys(s.scope)
    .filter((t) => t === "page" || !o.out(t))
    .sort(
      (a, b) =>
        Number(b === "page") - Number(a === "page") ||
        (s.order[b] ?? 0) - (s.order[a] ?? 0) ||
        o.name(a).localeCompare(o.name(b)),
    );
  let records = 0;
  let bytes = 0;
  const keep: string[] = [];
  const over: string[] = [];
  for (const t of order) {
    const known = s.sizes[t];
    const have = s.types[t];
    const size = have?.whole
      ? have
      : known && (have || o.now - known.at < SIZE_FOR)
        ? known
        : { records: 0, bytes: 0 };
    // His pages are always kept (§11.3): without them nothing of the tree opens.
    if (
      t !== "page" &&
      (records + size.records > most.records || bytes + size.bytes > most.bytes)
    ) {
      over.push(t);
      continue;
    }
    records += size.records;
    bytes += size.bytes;
    keep.push(t);
  }
  return { keep, over };
}

export class Sync {
  private readonly o: SyncOver;
  private running: Promise<Ended> | null = null;
  private again = false;
  /** His last openings give the order anew: at this window's first pass, and never on the way (`CopyState.order`). */
  private anew = true;

  constructor(o: SyncOver) {
    this.o = o;
  }

  /** Brings the copy up to date. Asked while it runs, it runs once more after. */
  run(): Promise<Ended> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const p = (async () => {
      let ended: Ended;
      do {
        this.again = false;
        ended = await this.o.alone(() => this.pass()).catch((e) => (noRoom(e) ? "full" : "failed"));
      } while (this.again && (ended === "done" || ended === "stopped"));
      return ended;
    })().finally(() => {
      this.running = null;
    });
    this.running = p;
    return p;
  }

  /** The order is his last openings again: he took one out, or put one back. */
  reorder() {
    this.anew = true;
  }

  private async pass(): Promise<Ended> {
    const { o } = this;
    if (!o.may()) return "stopped";
    let s = await begun(o.tables);
    // After it is begun: switched off in another window from here on, what this one began is no more.
    await o.chosen?.();
    if (!o.may()) {
      if (s.since === null) await cleared(o.tables);
      return "stopped";
    }
    if (this.anew) {
      const now = await noteOrder(o.tables, s.epoch);
      if (!now) return "stopped";
      s = now;
      this.anew = false;
    }
    // Always by their names: by something else when they did not come this time, the order would be another.
    const names = new Map((await namesOf(o.tables)).map((t) => [t.id, t.name]));
    /** One question and its answer put away; `fits`, what may stay of a collection's first part. */
    const step = async (
      whole: string | null,
      fits?: (size: { records: number; bytes: number }) => boolean,
    ): Promise<Ended | "next" | "more" | "over"> => {
      if (!o.may()) return "stopped";
      const after = (whole !== null && s.types[whole]?.after) || null;
      const asked: Asked = { epoch: s.epoch, since: s.since, whole, after };
      const told = await o.ask(query(s, whole));
      if (!o.may()) return "stopped";
      if (!told) return "offline";
      // A server without this route says so when the account has no calendar: it is of before, not a session that is over.
      const old =
        told.status === 404 || (told.body as { error?: unknown } | null)?.error === "no-calendar";
      if (old) return "old";
      if (told.status === 401 || told.status === 403) {
        // The session is over, or this is no longer a personal device: nothing stays (§11.4).
        // Not emptied this time, its files are taken away all the same (`wipe`).
        await cleared(o.tables).catch(() => undefined);
        return "out";
      }
      if (told.status !== 200 || !isAnswer(told.body)) return "failed";
      const a = told.body;
      if (whole !== null && a.size && a.scope[whole] && !a.reset && !(fits?.(a.size) ?? true)) {
        const kept = await keepSize(o.tables, s.epoch, whole, { ...a.size, at: o.now() });
        if (!kept) return "stopped";
        s = kept;
        return "over";
      }
      const now = await keepAnswer(o.tables, asked, a, o.now());
      if (!now) return "stopped";
      s = now;
      for (const t of a.names?.types ?? []) names.set(t.id, t.name);
      return a.next === null ? "next" : "more";
    };
    const follow = async () => {
      let r = await step(null);
      while (r === "more") r = await step(null);
      return r;
    };
    /** A step that ends the pass, or null to go on. */
    const ends = (r: Awaited<ReturnType<typeof step>>): Ended | null =>
      r === "next" || r === "more" || r === "over" ? null : r;

    let stop = ends(await follow());
    if (stop) return stop;
    const most = o.most ?? MOST;
    const tried = new Set<string>();
    for (;;) {
      const { keep, over } = toKeep(s, {
        out: o.out,
        name: (t) => names.get(t) ?? t,
        now: o.now(),
        most,
      });
      const leave = Object.keys(s.types).filter((t) => !keep.includes(t));
      if (leave.length) {
        const now = await leaveOut(o.tables, s.epoch, leave, o.now());
        if (!now) return "stopped";
        s = now;
      }
      const left = keep.filter((t) => !s.types[t]?.whole && !tried.has(t));
      o.told(s, { done: keep.length - left.length, total: keep.length });
      const next = left[0];
      if (next === undefined) break;
      const others = keep.filter((t) => t !== next && s.types[t]);
      const used = (k: "records" | "bytes") =>
        others.reduce((n, t) => n + (s.types[t]?.[k] ?? 0), 0);
      let r = await step(
        next,
        (size) =>
          next === "page" ||
          (used("records") + size.records <= most.records &&
            used("bytes") + size.bytes <= most.bytes),
      );
      while (r === "more" && s.types[next]) r = await step(next);
      stop = ends(r);
      if (stop) return stop;
      if (r === "over" || over.includes(next)) tried.add(next);
      // What the server began again (`reset`), or no longer lets it have, is seen in the next round; what changed
      // while it came is asked for now and not at the end, so a long first time does not fall behind.
      stop = ends(await follow());
      if (stop) return stop;
    }
    return "done";
  }
}
