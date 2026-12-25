/**
 * What is worked out of the series, in a file of its own beside the store (docs/datos.md DT-29): the stays and trips of
 * each series of places. It is in no copy and is nobody's only copy: without it, or with one of another version of this
 * code, it is made again from the rows, and a test compares both.
 */
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { filesDirOf, type ObsMark, type ObsRow, type Series } from "@boni/store";
import { type Point, type Segment, Segmenter, type Span, without } from "./segments.ts";

/** Changed when segments.ts or this says something else of the same rows: what there was is made again. */
const VERSION = 1;

export const derivedPath = (storePath: string): string =>
  storePath === ":memory:" ? storePath : join(dirname(filesDirOf(storePath)), "derived.db");
export function removeDerived(storePath: string): void {
  if (storePath === ":memory:") return;
  for (const end of ["", "-wal", "-shm"])
    rmSync(`${derivedPath(storePath)}${end}`, { force: true });
}

/** The rows and what was summed up of a series, as `keeper.ts` gives them. */
export interface Source {
  series: Series;
  mark: ObsMark;
  /** From which instant on something may be different since a mark; null: nothing. */
  changedSince(was: ObsMark): number | null;
  cuts: readonly Span[];
  /** Up to where only a summary is left, and what it says. */
  summed: { to: number; segments: () => Segment[] };
  /** The rows after an instant, in order, a page at a time. */
  rows(after: number): AsyncIterable<ObsRow[]>;
}

const point = (s: Series): ((r: ObsRow) => Point | null) => {
  const at = (role: "lat" | "lon" | "accuracy") =>
    s.columns.findIndex((c) => c.id === s.roles[role]);
  const [lat, lon, accuracy] = [at("lat"), at("lon"), at("accuracy")];
  return (r) => {
    const [a, b, c] = [r.vals[lat], r.vals[lon], r.vals[accuracy]];
    if (typeof a !== "number" || typeof b !== "number") return null;
    return { at: r.at, lat: a, lon: b, accuracy: typeof c === "number" ? c : null };
  };
};

export class Derived {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = Derived.open(path);
  }

  private static open(path: string, again = false): DatabaseSync {
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(path);
      db.exec(
        "PRAGMA busy_timeout = 15000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL",
      );
      const { user_version: v } = db.prepare("PRAGMA user_version").get() as {
        user_version: number;
      };
      if (v !== VERSION)
        db.exec(`BEGIN; DROP TABLE IF EXISTS segments; DROP TABLE IF EXISTS marks;
          CREATE TABLE segments (series TEXT NOT NULL, from_at INTEGER NOT NULL, to_at INTEGER NOT NULL,
            kind TEXT NOT NULL, lat REAL, lon REAL, metres INTEGER NOT NULL, points INTEGER NOT NULL,
            seen INTEGER NOT NULL);
          CREATE INDEX segments_at ON segments(series, from_at);
          CREATE TABLE marks (series TEXT PRIMARY KEY, row INTEGER NOT NULL, change INTEGER NOT NULL);
          PRAGMA user_version = ${VERSION}; COMMIT;`);
      return db;
    } catch (e) {
      // One that does not open is worth nothing: it is made again.
      db?.close();
      if (again || path === ":memory:") throw e;
      for (const end of ["", "-wal", "-shm"]) rmSync(`${path}${end}`, { force: true });
      return Derived.open(path, true);
    }
  }

  private toSegment(r: Record<string, unknown>): Segment {
    return {
      kind: r.kind as Segment["kind"],
      from: Number(r.from_at),
      to: Number(r.to_at),
      lat: r.lat as number | null,
      lon: r.lon as number | null,
      metres: Number(r.metres),
      points: Number(r.points),
      seen: Number(r.seen),
    };
  }

  /** The segments that touch `[from, to)`, in order. */
  segments(series: string, from: number, to: number): Segment[] {
    return (
      this.db
        .prepare(
          "SELECT * FROM segments WHERE series = ? AND from_at < ? AND to_at > ? ORDER BY from_at, to_at",
        )
        .all(series, to, from) as Record<string, unknown>[]
    ).map((r) => this.toSegment(r));
  }

  /** Nothing of the series is kept: it is worked out again whole the next time. */
  forget(series: string): void {
    this.db.prepare("DELETE FROM marks WHERE series = ?").run(series);
  }

  /**
   * Brings a series up to date from the earliest instant that may have changed. Everything is worked out first and
   * written at once: who reads meanwhile sees what there was.
   */
  async refresh(src: Source): Promise<void> {
    const id = src.series.id;
    const was = this.db.prepare("SELECT row, change FROM marks WHERE series = ?").get(id) as
      | { row: number; change: number }
      | undefined;
    // A store put back from a copy is behind what this says it saw: all of it again.
    const behind = was && (src.mark.row < was.row || src.mark.change < was.change);
    const since =
      was && !behind
        ? src.changedSince({ row: Number(was.row), change: Number(was.change) })
        : Number.MIN_SAFE_INTEGER;
    if (since === null) {
      if (src.mark.row !== was?.row) this.mark(id, src.mark);
      return;
    }
    const start = src.summed.to;
    const from = this.db
      .prepare(
        `SELECT * FROM segments WHERE series = ? AND kind = 'stay' AND from_at >= ? AND seen < ?
           ORDER BY from_at DESC LIMIT 1`,
      )
      .get(id, start, since) as Record<string, unknown> | undefined;
    const stay = from ? this.toSegment(from) : null;
    const again = stay ? stay.to : start;
    const walk = new Segmenter(src.cuts, stay);
    const read = point(src.series);
    const out: Segment[] = [];
    // Those summed up change only with what is before the first row left.
    const summary = since < start || !was || behind;
    if (summary) out.push(...without(src.summed.segments(), src.cuts));
    for await (const page of src.rows(stay ? stay.to + 1 : start))
      for (const r of page) {
        const p = read(r);
        if (p) walk.push(p);
      }
    out.push(...walk.end());
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("DELETE FROM segments WHERE series = ? AND from_at >= ?")
        .run(id, summary ? Number.MIN_SAFE_INTEGER : again);
      const put = this.db.prepare("INSERT INTO segments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const s of out)
        put.run(id, s.from, s.to, s.kind, s.lat, s.lon, s.metres, s.points, s.seen);
      this.mark(id, src.mark);
      this.db.exec("COMMIT");
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private mark(series: string, m: ObsMark): void {
    this.db
      .prepare(
        `INSERT INTO marks (series, row, change) VALUES (?, ?, ?)
           ON CONFLICT (series) DO UPDATE SET row = excluded.row, change = excluded.change`,
      )
      .run(series, m.row, m.change);
  }

  close(): void {
    this.db.close();
  }
}
