/**
 * The series of each account while the server runs (docs/datos.md §4.6, §6.5): their rows read across the open months
 * (SQLite, here) and the closed ones (Parquet, in the analysis process), what is worked out of them kept up to date,
 * and, once an hour, what is due: a month closed or joined with what came late, a stretch deleted for good after its 30
 * days, and what is past its time summed up. One thing at a time for each account.
 */
import { randomUUID } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MS_DAY } from "@boni/calendar";
import {
  type ClosedMonth,
  diskChunks,
  monthSpan,
  type ObsRow,
  type Place,
  type Series,
  type UserStore,
} from "@boni/store";
import { forgetStretch, placesInUse } from "../situations.ts";
import type { Analysis } from "./analysis.ts";
import { Derived, derivedPath, type Source } from "./derived.ts";
import {
  joined,
  metresBetween,
  type Segment,
  type Span,
  STAY_METRES,
  within,
  without,
} from "./segments.ts";

const HOUR = 3_600_000;
const DAY = MS_DAY;
/** A month is closed this long after its end: what a phone without network kept has come by then (DT-24). */
export const CLOSE_AFTER_MS = 3 * DAY;
/** How long a deleted stretch can be taken back (DT-26). */
export const TRASH_MS = 30 * DAY;
const PAGE = 5000;
/** Rows already in a file are taken out of the database so many at a time, the server free between them. */
const SHED = 2000;
/** What is not worked out by then is told as it was before; it goes on meanwhile. */
const WAIT_MS = 4000;
const PARQUET = "application/vnd.apache.parquet";

/** What it needs of the accounts' stores (agent.ts). */
export interface Accounts {
  hasStore(account: number): boolean;
  store(account: number): UserStore;
  storePath(account: number): string;
}
interface Options {
  stores: Accounts;
  analysis: Analysis;
  now?: () => number;
  log?: (line: string) => void;
  /** Instead of `WAIT_MS` (tests). */
  waitMs?: number;
}

const turn = () => new Promise<void>((r) => setImmediate(r));
const before = (a: ObsRow, b: ObsRow) => a.at - b.at || a.n - b.n;

/** Two orders of pages as one, a row that is in both once. */
async function* merged(
  a: AsyncIterator<ObsRow[]>,
  b: AsyncIterator<ObsRow[]>,
): AsyncGenerator<ObsRow[]> {
  const more = async (it: AsyncIterator<ObsRow[]>): Promise<ObsRow[] | null> => {
    const r = await it.next();
    return r.done ? null : r.value;
  };
  let [x, y] = [await more(a), await more(b)];
  let [i, j] = [0, 0];
  while (x || y) {
    // One of them alone goes as it comes: only a month with rows come late has two.
    if (!x || !y) {
      const [rest, at] = (x ? [x, i] : [y, j]) as [ObsRow[], number];
      yield at ? rest.slice(at) : rest;
      if (x) x = await more(a);
      else y = await more(b);
      i = j = 0;
      continue;
    }
    const out: ObsRow[] = [];
    while (i < x.length && j < y.length) {
      const d = before(x[i] as ObsRow, y[j] as ObsRow);
      out.push((d <= 0 ? x[i] : y[j]) as ObsRow);
      if (d <= 0) i++;
      if (d >= 0) j++;
    }
    if (out.length) yield out;
    if (i >= x.length) [x, i] = [await more(a), 0];
    if (j >= y.length) [y, j] = [await more(b), 0];
  }
}

export class Keeper {
  private readonly o: Options;
  private readonly lanes = new Map<number, Promise<unknown>>();
  private readonly derived = new Map<number, Derived>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private first: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(o: Options) {
    this.o = o;
  }

  private now(): number {
    return (this.o.now ?? Date.now)();
  }
  private log(line: string): void {
    this.o.log?.(line);
  }

  start(accounts: () => number[]): void {
    const all = async () => {
      for (const a of accounts())
        if (!this.closed && this.o.stores.hasStore(a))
          await this.tidy(a).catch((e) =>
            this.log(`series ${a}: left for later (${e instanceof Error ? e.name : "error"})`),
          );
    };
    this.first = setTimeout(all, 60_000);
    this.timer = setInterval(all, HOUR);
    this.first.unref();
    this.timer.unref();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.first);
    clearInterval(this.timer);
    this.o.analysis.close();
    for (const d of this.derived.values()) d.close();
    this.derived.clear();
  }

  /** One thing at a time for an account: nothing is read of a month while its file changes. */
  private lane<T>(account: number, fn: () => Promise<T>): Promise<T> {
    const was = this.lanes.get(account) ?? Promise.resolve();
    const mine = was.then(fn, fn);
    const over = mine.catch(() => {});
    this.lanes.set(account, over);
    void over.then(() => {
      if (this.lanes.get(account) === over) this.lanes.delete(account);
    });
    return mine;
  }

  private worked(account: number): Derived {
    let d = this.derived.get(account);
    if (!d) {
      d = new Derived(derivedPath(this.o.stores.storePath(account)));
      this.derived.set(account, d);
    }
    return d;
  }

  /** A closed month's file as a path the analysis process can open: on disk it is; inside SQLite, taken out for it. */
  private async withFile<T>(
    store: UserStore,
    sha256: string,
    fn: (path: string) => Promise<T>,
  ): Promise<T> {
    const at = join(store.files.dir, sha256.slice(0, 2), sha256);
    if (existsSync(at)) return fn(at);
    const out = join(this.o.analysis.tmp, `${randomUUID()}.parquet`);
    try {
      let none = true;
      for (const c of store.files.chunks(sha256)) {
        writeFileSync(out, c, { flag: "a", mode: 0o600 });
        none = false;
      }
      if (none) throw new Error("a month's file is missing");
      return await fn(out);
    } finally {
      rmSync(out, { force: true });
    }
  }

  private async *closedRows(store: UserStore, s: Series, from: number, to: number) {
    const cuts = store.observations.cuts(s.id);
    for (const m of store.observations.months(s.id, from, to)) {
      if (m.summary) continue;
      for (let after: [number, number] | null = null; ; ) {
        const page: ObsRow[] = await this.withFile(store, m.sha256, (file) =>
          this.o.analysis.ask({
            op: "rows",
            file,
            columns: s.columns,
            from,
            to,
            after,
            limit: PAGE,
          }),
        );
        const last = page.at(-1);
        const left = cuts.length
          ? page.filter((r) => !cuts.some((c) => r.at >= c.from && r.at < c.to))
          : page;
        if (left.length) yield left;
        if (!last || page.length < PAGE) break;
        after = [last.at, last.n];
      }
    }
  }

  private async *openRows(store: UserStore, s: Series, from: number, to: number) {
    for (let after: ObsRow | undefined; ; ) {
      const page: ObsRow[] = store.observations.rows(s.id, { from, to, limit: PAGE, after });
      if (page.length) yield page;
      if (page.length < PAGE) return;
      after = page.at(-1);
      await turn();
    }
  }

  /** A series' rows in `[from, to)`, oldest first, a page at a time; without what was deleted. Inside the lane. */
  private async *pages(store: UserStore, s: Series, from: number, to: number) {
    // Nothing a sweep would remove goes while it is being read.
    const release = store.files.hold();
    try {
      yield* merged(this.closedRows(store, s, from, to), this.openRows(store, s, from, to));
    } finally {
      release();
    }
  }

  private summed(store: UserStore, s: Series): Source["summed"] {
    const months = store.observations.months(s.id).filter((m) => m.summary);
    const last = months.at(-1);
    return {
      to: last ? monthSpan(last.month).to : 0,
      segments: () => months.flatMap((m) => readSummary(store, m)),
    };
  }

  /** What is worked out of a series brought up to date. Inside the lane. */
  private async refresh(account: number, s: Series): Promise<void> {
    const store = this.o.stores.store(account);
    const obs = store.observations;
    await this.worked(account).refresh({
      series: s,
      mark: obs.mark(s.id),
      changedSince: (was) => obs.changedSince(s.id, was),
      cuts: obs.cuts(s.id),
      summed: this.summed(store, s),
      rows: (from) => this.pages(store, s, from, Number.MAX_SAFE_INTEGER),
    });
  }

  /**
   * The stays and trips of a series that touch `[from, to)`, whole ones. `late`: they are still being worked out, or
   * could not be, and these are those of before.
   */
  async segments(
    account: number,
    s: Series,
    from: number,
    to: number,
  ): Promise<{ segments: Segment[]; late: boolean }> {
    let late = false;
    if (s.kind) {
      const done = this.lane(account, () => this.refresh(account, s)).then(
        () => true,
        (e) => {
          this.log(`series ${account}: not worked out (${e instanceof Error ? e.name : "error"})`);
          return false;
        },
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      const waited = new Promise<boolean>((r) => {
        timer = setTimeout(() => r(false), this.o.waitMs ?? WAIT_MS);
      });
      late = !(await Promise.race([done, waited]));
      clearTimeout(timer);
    }
    // What was deleted meanwhile is not told, however late the rest is; and one a side of it cuts is joined first.
    const { cuts: gone } = this.o.stores.store(account).observations;
    const cuts = gone(s.id);
    const around = this.worked(account).segments(s.id, from - DAY, to + DAY);
    return {
      segments: joined(without(around, cuts)).filter((x) => x.from < to && x.to > from),
      late,
    };
  }

  /** The places he named that have a stay in `[from, to)`: what he is asked of as he deletes it (D-99). */
  async placesIn(account: number, s: Series, from: number, to: number): Promise<Place[]> {
    const { segments } = await this.segments(account, s, from, to);
    const at = segments.flatMap((x) =>
      x.lat === null || x.lon === null ? [] : [{ lat: x.lat, lon: x.lon }],
    );
    const places = this.o.stores.store(account).observations.places();
    return places.filter((p) => at.some((x) => nearest(places, x) === p));
  }

  /** How many rows a series has in `[from, to)`, and stays and trips where only they are left: what deleting it would take. */
  count(account: number, s: Series, from: number, to: number): Promise<number> {
    return this.lane(account, async () => {
      const store = this.o.stores.store(account);
      const obs = store.observations;
      let n = obs.countOpen(s.id, from, to);
      const cuts = obs.cuts(s.id);
      const not = cuts.map((c) => [c.from, c.to] as const);
      for (const m of obs.months(s.id, from, to)) {
        if (m.summary) {
          n += within(without(readSummary(store, m), cuts), { from, to }).length;
          continue;
        }
        // A month that is whole inside says it by itself.
        if (m.first >= from && m.last < to && !cuts.some((c) => c.from <= m.last && c.to > m.first))
          n += m.rows;
        else
          n += await this.withFile(store, m.sha256, (file) =>
            this.o.analysis.ask({ op: "count", files: [file], from, to, not }),
          );
      }
      return n;
    });
  }

  /** The first rows of a series in a stretch, for who may read them. */
  rows(account: number, s: Series, from: number, to: number, limit: number): Promise<ObsRow[]> {
    return this.lane(account, async () => {
      const out: ObsRow[] = [];
      for await (const page of this.pages(this.o.stores.store(account), s, from, to)) {
        out.push(...page.slice(0, limit - out.length));
        if (out.length >= limit) break;
      }
      return out;
    });
  }

  /** A deleted stretch goes for good now, not after its 30 days. */
  async purge(account: number, cut: number, by: string): Promise<void> {
    this.gone(account, cut, by);
    // From here on nobody reads it. A month's file that cannot be made again now is by the hour's turn.
    await this.tidy(account).catch((e) =>
      this.log(`series ${account}: left for later (${e instanceof Error ? e.name : "error"})`),
    );
  }
  private gone(account: number, cut: number, by: string): void {
    const store = this.o.stores.store(account);
    const c = store.observations.purge(cut);
    // What began by being in a place then says it too.
    forgetStretch(store, c, (run) => store.journal.forgetWhatStarted(run));
    store.audit.record({
      at: this.now(),
      by,
      tool: "observations.purge",
      target: { series: c.series, from: c.from, to: c.to },
      decision: "allow",
    });
  }

  /**
   * What is due for an account now. What fails is left as it was, for the next time, and holds up nothing else: the first
   * error is thrown at the end.
   */
  tidy(account: number): Promise<void> {
    return this.lane(account, async () => {
      const store = this.o.stores.store(account);
      const obs = store.observations;
      if (!obs.series().length) return;
      const failed: unknown[] = [];
      const each = (fn: () => Promise<void>) => fn().catch((e) => void failed.push(e));
      obs.age(this.now(), DAY);
      for (const c of obs.cuts())
        if (c.state === "trash" && c.aged >= TRASH_MS) this.gone(account, c.id, "system");
      const again = obs.toRewrite();
      for (const { series, month } of again)
        await each(async () => {
          if (month.summary) await this.sumUp(store, series, month);
          else await this.write(account, store, series, month.month, month.upto);
        });
      for (const d of obs.due(this.now() - CLOSE_AFTER_MS))
        await each(async () => {
          if (await this.write(account, store, d.series, d.month, d.upto))
            this.log(`series ${account}: ${d.series}, ${d.month} closed`);
        });
      const old = obs.expired();
      for (const id of new Set(old.map((x) => x.series)))
        await each(() =>
          this.expire(
            account,
            store,
            old.filter((x) => x.series === id),
          ),
        );
      while (obs.shed(SHED)) await turn();
      // The files with a deleted stretch in them go now, not with the day's sweep; and what was worked out of it too.
      if (again.length) store.files.sweep(this.now());
      for (const s of obs.series())
        if (s.kind && obs.cuts(s.id).some((c) => c.state === "gone"))
          await each(async () => {
            await this.refresh(account, s);
            this.forgetPlaces(account, s.id);
          });
      if (failed.length) throw failed[0];
    });
  }

  /**
   * D-99. With a stretch deleted by an app that did not ask him which places go with it, the name he gave a place from a
   * stay goes with the last stay there that was deleted for good: nothing shows it any more, and it would go on saying that
   * he was there. One that a situation of his uses stays: it says where that begins.
   */
  private forgetPlaces(account: number, series: string): void {
    const obs = this.o.stores.store(account).observations;
    if (!obs.one(series)) return;
    const used = placesInUse(this.o.stores.store(account));
    const stays = this.worked(account)
      .segments(series, 0, Number.MAX_SAFE_INTEGER)
      .flatMap((x) => (x.lat === null || x.lon === null ? [] : [{ lat: x.lat, lon: x.lon }]));
    // Twice as far as one is called by its name: the middle of a stay moves a little with what comes late.
    obs.forgetUnseen(
      series,
      (p) => used.has(p.id) || stays.some((x) => metresBetween(p, x) <= 2 * STAY_METRES),
    );
  }

  /** A month's file made of the one it has and of its rows here, without what was deleted for good. */
  private async write(
    account: number,
    store: UserStore,
    series: string,
    month: string,
    upto: number,
  ): Promise<boolean> {
    const obs = store.observations;
    const s = obs.one(series);
    if (!s) return false;
    const span = monthSpan(month);
    const was = obs.months(series).find((m) => m.month === month);
    const clean = obs.purged();
    const gone = obs
      .cuts(series)
      .filter((c) => c.state === "gone")
      .map((c) => [c.from, c.to] as const);
    const out = join(this.o.analysis.tmp, `${randomUUID()}.parquet`);
    try {
      const make = (old: string | null) =>
        this.o.analysis.ask({
          op: "close",
          db: this.o.stores.storePath(account),
          series,
          ...span,
          upto,
          old,
          columns: s.columns,
          gone,
          out,
        });
      const made = was ? await this.withFile(store, was.sha256, make) : await make(null);
      if (!made) {
        return was ? obs.drop(series, month, was.sha256) : false;
      }
      const w = store.fileWriter(PARQUET);
      try {
        for (const c of diskChunks(out)) {
          w.write(c);
          await turn();
        }
      } catch (e) {
        w.abort();
        throw e;
      }
      const sha256 = w.finish();
      const closed: ClosedMonth = { ...made, month, sha256, upto, clean, summary: false };
      return obs.close(series, closed, was?.sha256 ?? null);
    } finally {
      rmSync(out, { force: true });
    }
  }

  /** A summed up month without what was deleted for good. */
  private async sumUp(store: UserStore, series: string, m: ClosedMonth): Promise<void> {
    const obs = store.observations;
    const gone = obs.cuts(series).filter((c) => c.state === "gone");
    this.keepSummary(store, series, m, without(readSummary(store, m), gone), obs.purged());
  }
  private keepSummary(
    store: UserStore,
    series: string,
    m: ClosedMonth,
    segments: Segment[],
    clean: number,
  ): boolean {
    const obs = store.observations;
    // With nothing worked out of it, it is still said that the month was: rows of it are not taken again.
    const span = monthSpan(m.month);
    const data = Buffer.from(JSON.stringify({ series, month: m.month, segments }));
    return obs.close(
      series,
      {
        ...m,
        sha256: store.putFile(data, "application/json"),
        rows: segments.length,
        first: span.from,
        last: span.to - 1,
        bytes: data.byteLength,
        clean,
        summary: true,
      },
      m.sha256,
    );
  }

  /** The rows a series no longer keeps: what was worked out of them stays, and it is said (DT-26). */
  private async expire(
    account: number,
    store: UserStore,
    old: { series: string; month: ClosedMonth }[],
  ): Promise<void> {
    const obs = store.observations;
    const waits = new Set<string>();
    for (const { series, month } of old) {
      const s = obs.one(series);
      if (!s || waits.has(series)) continue;
      const span: Span = monthSpan(month.month);
      // A stretch he can still take back is taken back whole; and months go in order.
      if (
        obs.cuts(series).some((c) => c.state === "trash" && c.from < span.to && c.to > span.from)
      ) {
        waits.add(series);
        continue;
      }
      if (s.kind) await this.refresh(account, s);
      const clean = obs.purged();
      const segments = s.kind
        ? within(this.worked(account).segments(series, span.from, span.to), span)
        : [];
      if (!this.keepSummary(store, series, month, segments, clean)) {
        waits.add(series);
        continue;
      }
      store.audit.record({
        at: this.now(),
        by: "system",
        tool: "observations.expire",
        target: { series, from: span.from, to: span.to },
        decision: "allow",
        rule: `keep ${s.keepMonths} months`,
        result: { rows: month.rows, segments: segments.length },
      });
    }
  }
}

/** The named place a point is in, the nearest one. */
export function nearest<P extends { lat: number; lon: number }>(
  places: readonly P[],
  at: { lat: number; lon: number },
): P | null {
  let best: P | null = null;
  let far = STAY_METRES;
  for (const p of places) {
    const d = metresBetween(p, at);
    if (d <= far) [best, far] = [p, d];
  }
  return best;
}

/** What is left of a month whose rows expired. */
export function readSummary(store: UserStore, m: ClosedMonth): Segment[] {
  const f = store.getFile(m.sha256);
  if (!f) throw new Error("a month's file is missing");
  return (JSON.parse(Buffer.from(f.data).toString("utf8")) as { segments: Segment[] }).segments;
}
