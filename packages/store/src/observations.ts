/**
 * What Boni records by itself, in series (docs/datos.md §4.6 and §6.5, phase D5): rows that are only added, each with its
 * instant and the number its origin gave it, read by time and deleted by stretches of time.
 *
 * - `obs_series`: each series as data (its columns, what they are for, its origin, its label, who sees it, what is kept).
 * - `obs`: the open months' rows. `id` is the order they arrived in: a month is closed up to one, and what arrives later
 *   waits here for the next time (DT-24).
 * - `obs_months`: the closed ones, a Parquet file each, kept as every file of the store (`files.ts`: by its hash, on
 *   disk, copied and restored with the rest).
 * - `obs_cuts`: the stretches the owner deleted. Nobody reads what is inside one from then on; its rows go for good when
 *   it has been in the trash for its time, and taken back before, they are all there (DT-26). An applied one stays: what
 *   a device sends again of that stretch is not taken.
 *
 * This module never opens a Parquet file: the server's analysis process does (apps/server/src/observations/), and says
 * here what it made. Nothing of a series is in the operation log: a row is nobody's edit.
 *
 * And `places`, the ones the owner gave a name to (D-179): a list of the account, there without any series, which what is
 * worked out of one reads.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  INTEGRITY_ORDER,
  type Integrity,
  type Interface,
  interfacesOf,
  type Label,
  label,
  type Role,
  SENSITIVITY_ORDER,
  type Sensitivity,
} from "@boni/entities";
import { StoreError } from "./errors.ts";
import type { FileStore } from "./files.ts";
import type { AiLevel } from "./store.ts";

export type ObsColumnType = "number" | "text" | "bool";
export interface ObsColumn {
  id: string;
  name: string;
  type: ObsColumnType;
}
/** What a column may be for: a series' day is always its rows' instant (DT-27). */
export type ObsRole = Extract<Role, "lat" | "lon" | "accuracy" | "who">;
const ROLE_COLUMN: Record<ObsRole, ObsColumnType> = {
  lat: "number",
  lon: "number",
  accuracy: "number",
  who: "text",
};

/** A place the owner gave a name to: what is worked out of a series of places calls it so, and a situation may be there. */
export interface Place {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** He made it by itself, not of a stay, or said that it stays: it goes with no stretch. */
  own: boolean;
}

export interface SeriesDef {
  name: string;
  /** What code works out of its rows (`location`: stays and trips); null, nothing. */
  kind: string | null;
  /** Only added to: a row keeps its values by the column's position. */
  columns: ObsColumn[];
  roles: Partial<Record<ObsRole, string>>;
  /** The actor its rows come from (access.ts). */
  source: string;
  integrity: Integrity;
  sensitivity: Sensitivity;
  /** It is about other people: nothing of it leaves the personal space (DT-33). */
  thirdParty: boolean;
  /** How many whole months of rows are kept; past them only what was worked out of them is. Null: all, for ever. */
  keepMonths: number | null;
}

export interface Series extends SeriesDef {
  id: string;
  /** Off, no row is taken. */
  on: boolean;
  /** What the models see of it: `visible`, or nothing. */
  ai: AiLevel;
  created: number;
  updated: number;
}

export type ObsValue = number | string | boolean | null;
/** A row as its origin sends it: its instant (epoch ms), its number, and its values by column. */
export interface ObsInput {
  at: number;
  n: number;
  values: Record<string, ObsValue>;
}
/** A row as it is kept: its values by the columns' order. */
export interface ObsRow {
  at: number;
  n: number;
  vals: ObsValue[];
}

/** A closed month. */
export interface ClosedMonth {
  /** «2026-11», in UTC: where a row is does not depend on anyone's zone. */
  month: string;
  sha256: string;
  rows: number;
  first: number;
  last: number;
  bytes: number;
  /** The rows of `obs` up to this one are in the file. */
  upto: number;
  /** The purges it was made after (`purged`): a later one that touches it makes it again. */
  clean: number;
  /** Its rows expired: the file keeps what was worked out of them, as JSON. */
  summary: boolean;
}

/** A stretch deleted: `[from, to)`. */
export interface Cut {
  id: number;
  series: string;
  from: number;
  to: number;
  /** When, and by whom. */
  at: number;
  by: string;
  /** `trash`: it can be taken back; `undone`: it was; `gone`: its rows are no more. */
  state: "trash" | "undone" | "gone";
  /** How long it has been in the trash, in time seen to pass. */
  aged: number;
  /** He has said which of its places are forgotten with it, or it has been worked out since (`forgetUnseen`). */
  answered: boolean;
}

export interface Appended {
  added: number;
  same: number;
  cut: number;
  old: number;
}

export interface SeriesUsage {
  rows: number;
  bytes: number;
  first: number | null;
  last: number | null;
}

export interface ObsStorage {
  rows: number;
  bytes: number;
  files: number;
  fileBytes: number;
}

/** What changed of a series since it was last looked at (what is worked out of it goes by this). */
export interface ObsMark {
  /** The last row that arrived. */
  row: number;
  /** The last change of a cut, or of a month closed as a summary. */
  change: number;
}

export interface ObservationStore {
  series(): Series[];
  one(id: string): Series | null;
  /** Makes a series; one that is there is turned on as it was, from this origin, and gets the columns it lacks. */
  open(id: string, def: SeriesDef, ai?: AiLevel): Series;
  set(id: string, patch: Partial<Pick<Series, "name" | "on" | "ai" | "keepMonths">>): Series;
  /** The places with a name, but those that wait in the trash with a stretch. */
  places(): Place[];
  /** Whether there is one with that id, in the trash or not. */
  hasPlace(id: string): boolean;
  /** Gives a place its name: one that is there by that id has another from now on, and stays where it was. */
  putPlace(p: Place): Place;
  dropPlaces(ids: readonly string[]): void;
  /**
   * The rule of a stretch deleted by an app that does not ask (`answered`), once it is gone for good: of the places named
   * from a stay, `seen` says which still have one, and the others go. Waits while a stretch is in the trash.
   */
  forgetUnseen(id: string, seen: (p: Place) => boolean): void;
  interfaces(s: Series): Interface[];
  /** Its rows' label (DT-23): what is made of them carries it. */
  labelOf(s: Series): Label;
  /**
   * Rows from their origin, all of them or none. `added`; `same`, there already (a sending repeated); not taken, `cut`,
   * of a stretch the owner had deleted, and `old`, of before what the series keeps.
   */
  append(id: string, rows: readonly ObsInput[]): Appended;
  /**
   * Until what it returns is called, no month closes, changes or goes, so who reads it all in parts (an export) finds each
   * row once: what tries to is told no, and does it later.
   */
  hold(): () => void;
  /**
   * The rows not in a file yet in `[from, to)`, oldest first, without those of a cut; at most `limit`. `after`: only
   * those that come after this one in that order (the last of the page before).
   */
  rows(
    id: string,
    q: { from: number; to: number; limit: number; after?: { at: number; n: number } },
  ): ObsRow[];
  /** The closed months that touch `[from, to)`, oldest first. */
  months(id: string, from?: number, to?: number): ClosedMonth[];
  /** The months to close, or to close again, that ended before `endedBefore`: rows of theirs are here. Oldest first. */
  due(endedBefore: number): { series: string; month: string; upto: number }[];
  /**
   * A month's new file is in the store (`files`) with the rows up to `upto` and without the applied cuts': from here on
   * it is read from there. False, changing nothing, when the month's file is no longer `over`, or when it is to be only a
   * summary and rows of it are still here.
   */
  close(id: string, m: ClosedMonth, over: string | null): boolean;
  /** A month nothing is left of. */
  drop(id: string, month: string, over: string): boolean;
  /** Takes out rows that are already in a file, at most `limit`: how many went. */
  shed(limit: number): number;
  /**
   * Deletes a stretch: into the trash, and with it the places he says. `keep`, those he was asked of and did not say: from
   * now on they are his own, whatever stays are left there. Without them, he was not asked.
   */
  cut(
    id: string,
    from: number,
    to: number,
    by: string,
    places?: { forget: readonly string[]; keep: readonly string[] },
  ): Cut;
  uncut(cut: number): Cut;
  /** The cuts of a series, or all of them, the newest first; `undone` ones left out. */
  cuts(id?: string): Cut[];
  /** Time went by: at most `most`, whatever the clock says. */
  age(now: number, most: number): void;
  /**
   * Its rows here go now, and it can no longer be taken back. Those in files are the caller's: every month that
   * `monthsOfCut` gives is written again without them, and then `applied`.
   */
  purge(cut: number): Cut;
  /** How many purges there have been: a month's file made after them all says so (`clean`). */
  purged(): number;
  /** The months whose file still has rows of a purged cut. */
  toRewrite(): { series: string; month: ClosedMonth }[];
  /** The months whose rows a series no longer keeps, whole ones only. */
  expired(): { series: string; month: ClosedMonth }[];
  usage(id: string): SeriesUsage;
  /** How many rows in the open months are in `[from, to)`. */
  countOpen(id: string, from: number, to: number): number;
  mark(id: string): ObsMark;
  /** From which instant on something may be different since `was`; null: nothing is. */
  changedSince(id: string, was: ObsMark): number | null;
  /** What they take: rows here and their files, which are not the owner's attachments. */
  storage(): ObsStorage;
}

/** A series as what a permission is given on (access.ts), beside the collections' ids. */
export const seriesScope = (id: string): string => `series:${id}`;
export const seriesOf = (scope: string): string | null =>
  scope.startsWith("series:") ? scope.slice(7) : null;

/** Months, in UTC, as text: «2026-11». */
export const monthOf = (at: number): string => new Date(at).toISOString().slice(0, 7);
/** `[from, to)` of a month. */
export function monthSpan(month: string): { from: number; to: number } {
  const start = (x: string) => Date.parse(`${x}-01T00:00:00Z`);
  return { from: start(month), to: start(monthPlus(month, 1)) };
}
/** The month that starts `n` months after another. */
export function monthPlus(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const all = y * 12 + m - 1 + n;
  return `${String(Math.floor(all / 12)).padStart(4, "0")}-${String((all % 12) + 1).padStart(2, "0")}`;
}

/** Its migration. It may run again on a database that has it: a test rewinds the version. */
export const OBSERVATIONS_MIGRATION = `CREATE TABLE IF NOT EXISTS obs_series (
     n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, def TEXT NOT NULL, running INTEGER NOT NULL, ai TEXT NOT NULL,
     created INTEGER NOT NULL, updated INTEGER NOT NULL
   );
   CREATE TABLE IF NOT EXISTS obs (
     id INTEGER PRIMARY KEY AUTOINCREMENT, s INTEGER NOT NULL, at INTEGER NOT NULL, n INTEGER NOT NULL, vals TEXT NOT NULL
   );
   CREATE UNIQUE INDEX IF NOT EXISTS obs_at ON obs(s, at, n);
   CREATE TABLE IF NOT EXISTS obs_months (
     s INTEGER NOT NULL, month TEXT NOT NULL, sha256 TEXT NOT NULL, rows INTEGER NOT NULL, first INTEGER NOT NULL,
     last INTEGER NOT NULL, bytes INTEGER NOT NULL, upto INTEGER NOT NULL, clean INTEGER NOT NULL, summary INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (s, month)
   ) WITHOUT ROWID;
   CREATE TABLE IF NOT EXISTS obs_cuts (
     id INTEGER PRIMARY KEY AUTOINCREMENT, s INTEGER NOT NULL, from_at INTEGER NOT NULL, to_at INTEGER NOT NULL,
     at INTEGER NOT NULL, by TEXT NOT NULL, state TEXT NOT NULL, aged INTEGER NOT NULL DEFAULT 0,
     gone INTEGER
   );
   CREATE TABLE IF NOT EXISTS obs_changes (
     n INTEGER PRIMARY KEY AUTOINCREMENT, s INTEGER NOT NULL, since INTEGER NOT NULL
   );
   CREATE TABLE IF NOT EXISTS obs_looked (one INTEGER PRIMARY KEY CHECK (one = 1), at INTEGER NOT NULL, seen INTEGER NOT NULL);`;

/**
 * The places out of each series and into a list of the account (D-179, task 425). `cut`: it waits in the trash with that
 * stretch. `said`: it was written in the series' `def` too, where a server of before reads them (`mirror`).
 */
export function placesMigration(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS places (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, own INTEGER NOT NULL DEFAULT 0,
    cut INTEGER, said INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL
  )`);
  const has = db.prepare("SELECT 1 FROM pragma_table_info('obs_cuts') WHERE name = 'answered'");
  if (!has.get()) db.exec("ALTER TABLE obs_cuts ADD COLUMN answered INTEGER NOT NULL DEFAULT 0");
}

/**
 * Where the files' hashes are said again: the sweep of files keeps what a setting names (files.ts), and so does the one
 * of a server from before this, which knows nothing of these tables.
 */
const FILES_SETTING = "observations/files";

export const MAX_OBS_ROWS = 5000;
/** How far ahead of the server's clock a device's may be. */
const AHEAD_MS = 10 * 60_000;
const MAX_COLUMNS = 40;
const MAX_VALUE = 20_000;
export const MAX_PLACES = 500;
const ID = /^[a-z][a-z0-9-]{0,39}$/;

const bad = (why: string) => new StoreError("invalid", why);
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim() !== "" && v.length <= max;
export const onEarth = (lat: unknown, lon: unknown): boolean =>
  typeof lat === "number" && typeof lon === "number" && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

function checkPlace(p: Partial<Place>): asserts p is Place {
  if (!text(p?.id, 60) || !text(p.name, 120) || !onEarth(p.lat, p.lon))
    throw bad("a place has an id, a name and where it is");
}
const checkKeep = (n: unknown): void => {
  if (n !== null && !(Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 1200))
    throw bad("months kept: a whole number, or null for all");
};

function checkDef(d: SeriesDef): void {
  if (!text(d.name, 120) || !text(d.source, 200)) throw bad("a series has a name and an origin");
  if (d.kind !== null && !text(d.kind, 40)) throw bad("bad kind");
  if (!Array.isArray(d.columns) || !d.columns.length || d.columns.length > MAX_COLUMNS)
    throw bad(`a series has 1 to ${MAX_COLUMNS} columns`);
  for (const c of d.columns)
    if (!ID.test(c.id) || !text(c.name, 120) || !["number", "text", "bool"].includes(c.type))
      throw bad(`bad column ${String(c?.id)}`);
  if (new Set(d.columns.map((c) => c.id)).size !== d.columns.length)
    throw bad("two columns with one id");
  for (const [role, id] of Object.entries(d.roles)) {
    const want = ROLE_COLUMN[role as ObsRole];
    if (!want || d.columns.find((c) => c.id === id)?.type !== want)
      throw bad(`"${role}" takes a column of ${want ?? "nothing"}`);
  }
  if (!d.roles.lat !== !d.roles.lon) throw bad("a latitude goes with a longitude");
  if (!INTEGRITY_ORDER.includes(d.integrity) || !SENSITIVITY_ORDER.includes(d.sensitivity))
    throw bad("bad label");
  checkKeep(d.keepMonths);
}

export function openObservations(
  db: DatabaseSync,
  o: {
    now: () => number;
    tx: <T>(fn: () => T) => T;
    files: FileStore;
    /** Opened only to read: what it finds is left as it is. */
    readOnly?: boolean;
  },
): ObservationStore {
  const { now, tx, files } = o;
  interface Kept extends Series {
    n: number;
  }
  const toSeries = (r: Record<string, unknown>): Kept => ({
    ...defOf(JSON.parse(r.def as string) as SeriesDef),
    id: r.id as string,
    n: Number(r.n),
    on: Number(r.running) === 1,
    ai: r.ai as AiLevel,
    created: Number(r.created),
    updated: Number(r.updated),
  });
  const find = (id: string): Kept | null => {
    const r = db.prepare("SELECT * FROM obs_series WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return r ? toSeries(r) : null;
  };
  const need = (id: string): Kept => {
    const s = find(id);
    if (!s) throw new StoreError("not-found", `no series ${id}`);
    return s;
  };
  const shown = ({ n: _, ...s }: Kept): Series => s;
  const defOf = (s: SeriesDef): SeriesDef => ({
    name: s.name,
    kind: s.kind,
    columns: s.columns,
    roles: s.roles,
    source: s.source,
    integrity: s.integrity,
    sensitivity: s.sensitivity,
    thirdParty: s.thirdParty,
    keepMonths: s.keepMonths,
  });
  const keep = (s: Series): Series => {
    checkDef(s);
    db.prepare("UPDATE obs_series SET def = ?, running = ?, ai = ?, updated = ? WHERE id = ?").run(
      JSON.stringify({ ...defOf(s), places: saidPlaces() }),
      s.on ? 1 : 0,
      s.ai,
      now(),
      s.id,
    );
    return shown(need(s.id));
  };
  type PlaceRow = Place & { cut: number | null; said: boolean };
  const placeRows = (): PlaceRow[] =>
    (db.prepare("SELECT * FROM places ORDER BY n, id").all() as Record<string, unknown>[]).map(
      (r) => ({
        id: r.id as string,
        name: r.name as string,
        lat: Number(r.lat),
        lon: Number(r.lon),
        own: Number(r.own) === 1,
        cut: r.cut === null ? null : Number(r.cut),
        said: Number(r.said) === 1,
      }),
    );
  const placeOf = ({ cut: _, said: __, ...p }: PlaceRow): Place => p;
  /** The places as a server of before keeps them, in each series. */
  const saidPlaces = () =>
    placeRows().flatMap(({ id, name, lat, lon, cut }) =>
      cut === null ? [{ id, name, lat, lon }] : [],
    );
  /** The places written in every series too, for that server to find them if this one goes back to it. */
  const mirror = () => {
    const all = JSON.stringify(saidPlaces());
    const { changes } = db
      .prepare("UPDATE obs_series SET def = json_set(def, '$.places', json(?))")
      .run(all);
    if (changes) db.exec("UPDATE places SET said = 1 WHERE cut IS NULL");
  };
  const putRow = (p: Place) =>
    db
      .prepare(
        `INSERT INTO places (id, name, lat, lon, own, n) VALUES (?, ?, ?, ?, ?, (SELECT coalesce(max(n), 0) + 1 FROM places))
           ON CONFLICT (id) DO UPDATE SET name = excluded.name, cut = NULL`,
      )
      .run(p.id, p.name.trim(), p.lat, p.lon, p.own ? 1 : 0);
  /**
   * What the series say that the list does not: all of it the first time, and later what a server of before changed while
   * it was back. A place that was said there and no longer is, it forgot, by his hand or, once a stretch is gone for good,
   * by its own rule, which his own places are not of: they stay then. So does one that it never knew of.
   */
  const takeBack = () => {
    // Taken back there, or gone for good there, the stretch that one waited with in the trash.
    const then = (state: Cut["state"]) =>
      `cut IN (SELECT id FROM obs_cuts WHERE state = '${state}')`;
    if (db.prepare(`SELECT 1 FROM places WHERE ${then("undone")} OR ${then("gone")}`).get())
      tx(() => {
        db.exec(`UPDATE places SET cut = NULL, said = 0 WHERE ${then("undone")}`);
        db.exec(`DELETE FROM places WHERE ${then("gone")}`);
      });
    const said = (db.prepare("SELECT def FROM obs_series").all() as { def: string }[]).map(
      (r) => (JSON.parse(r.def) as { places?: Place[] }).places ?? [],
    );
    if (!said.length) return;
    const now = JSON.stringify(saidPlaces());
    if (said.every((p) => JSON.stringify(p) === now)) return;
    tx(() => {
      const there = new Map(said.flat().map((p) => [p.id, p]));
      const here = new Map(placeRows().map((p) => [p.id, p]));
      const byRule = !!db.prepare("SELECT 1 FROM obs_cuts WHERE state = 'gone'").get();
      for (const p of there.values())
        if (here.get(p.id)?.name !== p.name || here.get(p.id)?.cut != null)
          // An id of before was where it is: named elsewhere, it would go on saying so once the place is forgotten.
          putRow({ ...p, id: here.has(p.id) ? p.id : `p_${randomUUID()}`, own: false });
      for (const p of here.values())
        if (p.said && !(p.own && byRule) && p.cut === null && !there.has(p.id))
          db.prepare("DELETE FROM places WHERE id = ?").run(p.id);
      mirror();
    });
  };
  const value = (c: ObsColumn, v: ObsValue | undefined): ObsValue => {
    if (v === undefined || v === null) return null;
    const fits =
      c.type === "number"
        ? typeof v === "number" && Number.isFinite(v)
        : c.type === "bool"
          ? typeof v === "boolean"
          : typeof v === "string" && v.length <= MAX_VALUE;
    if (!fits) throw bad(`"${c.id}" does not take that value`);
    return v;
  };
  const toCut = (r: Record<string, unknown>): Cut => ({
    id: Number(r.id),
    series: r.series as string,
    from: Number(r.from_at),
    to: Number(r.to_at),
    at: Number(r.at),
    by: r.by as string,
    state: r.state as Cut["state"],
    aged: Number(r.aged),
    answered: Number(r.answered) === 1,
  });
  const CUTS = "SELECT c.*, s.id AS series FROM obs_cuts c JOIN obs_series s ON s.n = c.s";
  const cutOf = (id: number): Cut => {
    const r = db.prepare(`${CUTS} WHERE c.id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!r) throw new StoreError("not-found", `no deleted stretch ${id}`);
    return toCut(r);
  };
  const changed = (n: number, since: number) =>
    db.prepare("INSERT INTO obs_changes (s, since) VALUES (?, ?)").run(n, since);
  /**
   * The clock what is deleted for good goes by: it follows the machine's a little at a time (`age`), so one look with the
   * machine's clock ahead takes no month away.
   */
  const slowly = (): number => {
    const r = db.prepare("SELECT seen FROM obs_looked WHERE one = 1").get() as
      | { seen: number }
      | undefined;
    return Math.min(now(), Number(r?.seen ?? now()));
  };
  /** The month before which a series keeps no rows. */
  const keptFrom = (s: Series): string | null =>
    s.keepMonths === null ? null : monthPlus(monthOf(slowly()), -s.keepMonths);
  /** Who reads all of it for long now (`hold`). */
  const holds = new Set<object>();
  /** Rows and about what they take, by the last ones': every row's text is never read for it. */
  const PER_ROW = 40;
  const weigh = (rows: number, s?: number): number => {
    const some = db
      .prepare(
        `SELECT avg(length(vals)) AS n FROM (SELECT vals FROM obs ${s === undefined ? "" : "WHERE s = ?"} ORDER BY ${s === undefined ? "id" : "at"} DESC LIMIT 100)`,
      )
      .get(...(s === undefined ? [] : [s])) as { n: number | null };
    return Math.round(rows * (Number(some.n ?? 0) + PER_ROW));
  };
  /** Only rows no file has: those a closed month took wait to be taken out (`shed`). */
  const OPEN = `NOT EXISTS (SELECT 1 FROM obs_months m WHERE m.s = o.s AND o.id <= m.upto
      AND m.month = strftime('%Y-%m', o.at / 1000, 'unixepoch'))`;
  const UNCUT = `NOT EXISTS (SELECT 1 FROM obs_cuts c WHERE c.s = o.s AND c.state <> 'undone'
      AND o.at >= c.from_at AND o.at < c.to_at)`;
  const toMonth = (r: Record<string, unknown>): ClosedMonth => ({
    month: r.month as string,
    sha256: r.sha256 as string,
    rows: Number(r.rows),
    first: Number(r.first),
    last: Number(r.last),
    bytes: Number(r.bytes),
    upto: Number(r.upto),
    clean: Number(r.clean),
    summary: Number(r.summary) === 1,
  });
  const monthRow = (n: number, month: string): ClosedMonth | null => {
    const r = db.prepare("SELECT * FROM obs_months WHERE s = ? AND month = ?").get(n, month) as
      | Record<string, unknown>
      | undefined;
    return r ? toMonth(r) : null;
  };
  /** The files named again, and the one that is no longer any month's left for the next sweep, not for 30 days. */
  const cite = (gone: string | null) => {
    const all = (
      db.prepare("SELECT DISTINCT sha256 FROM obs_months ORDER BY sha256").all() as {
        sha256: string;
      }[]
    ).map((r) => r.sha256);
    db.prepare(
      "INSERT INTO settings (key, value, updated) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated = excluded.updated",
    ).run(FILES_SETTING, JSON.stringify(all), now());
    if (gone && !all.includes(gone)) files.letGo(gone);
  };

  const api: ObservationStore = {
    hold() {
      const one = {};
      holds.add(one);
      return () => void holds.delete(one);
    },
    series: () =>
      (db.prepare("SELECT * FROM obs_series ORDER BY n").all() as Record<string, unknown>[])
        .map(toSeries)
        .map(shown),
    one(id) {
      const s = find(id);
      return s && shown(s);
    },
    open: (id, def, ai = "restricted") =>
      tx(() => {
        if (!ID.test(id)) throw bad("bad series id");
        checkDef(def);
        const was = find(id);
        if (was) {
          const more = def.columns.filter((c) => !was.columns.some((x) => x.id === c.id));
          return keep({
            ...shown(was),
            columns: [...was.columns, ...more],
            source: def.source,
            on: true,
          });
        }
        db.prepare(
          "INSERT INTO obs_series (id, def, running, ai, created, updated) VALUES (?, ?, 1, ?, ?, ?)",
        ).run(id, JSON.stringify(defOf(def)), ai, now(), now());
        mirror();
        return shown(need(id));
      }),
    set: (id, patch) =>
      tx(() => {
        const s = shown(need(id));
        if (patch.ai !== undefined && patch.ai !== "visible" && patch.ai !== "restricted")
          throw bad("a series is seen by the models or it is not");
        return keep({
          ...s,
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.on !== undefined ? { on: patch.on } : {}),
          ...(patch.ai !== undefined ? { ai: patch.ai } : {}),
          ...(patch.keepMonths !== undefined ? { keepMonths: patch.keepMonths } : {}),
        });
      }),
    places: () => placeRows().flatMap((p) => (p.cut === null ? [placeOf(p)] : [])),
    hasPlace: (id) => !!db.prepare("SELECT 1 FROM places WHERE id = ?").get(id),
    putPlace: (p) =>
      tx(() => {
        checkPlace(p);
        if (!api.hasPlace(p.id) && placeRows().length >= MAX_PLACES) throw bad("too many places");
        putRow(p);
        mirror();
        return api.places().find((x) => x.id === p.id) as Place;
      }),
    dropPlaces: (ids) =>
      tx(() => {
        for (const id of ids) db.prepare("DELETE FROM places WHERE id = ?").run(id);
        mirror();
      }),
    forgetUnseen: (id, seen) =>
      tx(() => {
        const s = need(id);
        const cuts = api.cuts(id);
        if (cuts.some((c) => c.state === "trash") || cuts.every((c) => c.answered)) return;
        api.dropPlaces(
          placeRows().flatMap((p) => (p.own || p.cut !== null || seen(p) ? [] : [p.id])),
        );
        db.prepare("UPDATE obs_cuts SET answered = 1 WHERE s = ? AND state = 'gone'").run(s.n);
      }),
    interfaces: (s) => interfacesOf({ start: "at", ...s.roles }),
    labelOf: (s) => label(s.integrity, s.sensitivity, [{ kind: "series", id: s.id }], s.thirdParty),
    append: (id, rows) =>
      tx(() => {
        const s = need(id);
        if (!s.on) throw new StoreError("locked", `the series ${id} is off`);
        if (rows.length > MAX_OBS_ROWS)
          throw new StoreError("too-big", `at most ${MAX_OBS_ROWS} rows at a time`);
        const cuts = db
          .prepare("SELECT from_at, to_at FROM obs_cuts WHERE s = ? AND state = 'gone'")
          .all(s.n) as { from_at: number; to_at: number }[];
        const put = db.prepare(
          "INSERT INTO obs (s, at, n, vals) VALUES (?, ?, ?, ?) ON CONFLICT (s, at, n) DO NOTHING",
        );
        const from = keptFrom(s);
        // Nothing goes before a month that is only a summary: what was worked out up to it is all there is.
        const { month: summed } = db
          .prepare("SELECT max(month) AS month FROM obs_months WHERE s = ? AND summary = 1")
          .get(s.n) as { month: string | null };
        const out: Appended = { added: 0, same: 0, cut: 0, old: 0 };
        const latest = now() + AHEAD_MS;
        for (const r of rows) {
          if (!Number.isSafeInteger(r.at) || r.at < 0)
            throw bad("a row has the instant it was seen at, in ms");
          if (r.at > latest) throw new StoreError("early", "a row of an instant still to come");
          if (!Number.isSafeInteger(r.n) || r.n < 0) throw bad("a row has its number");
          for (const k of Object.keys(r.values))
            if (!s.columns.some((c) => c.id === k)) throw bad(`no column "${k}"`);
          const vals = s.columns.map((c) => value(c, r.values[c.id]));
          const { lat, lon } = s.roles;
          const month = monthOf(r.at);
          if (lat && lon && !onEarth(r.values[lat], r.values[lon])) throw bad("not a place");
          if (cuts.some((c) => r.at >= Number(c.from_at) && r.at < Number(c.to_at))) out.cut++;
          else if ((from !== null && month < from) || (summed !== null && month <= summed))
            out.old++;
          else if (put.run(s.n, r.at, r.n, JSON.stringify(vals)).changes) out.added++;
          else out.same++;
        }
        return out;
      }),
    rows(id, { from, to, limit, after }) {
      const s = need(id);
      return (
        db
          .prepare(
            `SELECT o.at, o.n, o.vals FROM obs o INDEXED BY obs_at WHERE o.s = ? AND o.at >= ? AND o.at < ?
               ${after ? "AND (o.at, o.n) > (?, ?)" : ""} AND ${OPEN} AND ${UNCUT} ORDER BY o.at, o.n LIMIT ?`,
          )
          .all(
            s.n,
            after ? Math.max(from, after.at) : from,
            to,
            ...(after ? [after.at, after.n] : []),
            limit,
          ) as { at: number; n: number; vals: string }[]
      ).map((r) => ({
        at: Number(r.at),
        n: Number(r.n),
        vals: JSON.parse(r.vals) as ObsValue[],
      }));
    },
    months(id, from = Number.MIN_SAFE_INTEGER, to = Number.MAX_SAFE_INTEGER) {
      return (
        db
          .prepare(
            "SELECT * FROM obs_months WHERE s = ? AND last >= ? AND first < ? ORDER BY month",
          )
          .all(need(id).n, from, to) as Record<string, unknown>[]
      ).map(toMonth);
    },
    due(endedBefore) {
      // One look at the index for each month there is, never at every row.
      const out: { series: string; month: string; upto: number }[] = [];
      const next = db.prepare("SELECT min(at) AS at FROM obs WHERE s = ? AND at >= ?");
      const last = db.prepare(
        `SELECT max(o.id) AS id FROM obs o WHERE o.s = ? AND o.at >= ? AND o.at < ? AND ${OPEN}`,
      );
      for (const r of db.prepare("SELECT n, id FROM obs_series ORDER BY n").all() as {
        n: number;
        id: string;
      }[])
        for (let from = Number.MIN_SAFE_INTEGER; ; ) {
          const at = (next.get(r.n, from) as { at: number | null }).at;
          if (at === null) break;
          const month = monthOf(Number(at));
          const span = monthSpan(month);
          if (span.to > endedBefore) break;
          const upto = (last.get(r.n, span.from, span.to) as { id: number | null }).id;
          if (upto !== null) out.push({ series: r.id, month, upto: Number(upto) });
          from = span.to;
        }
      return out;
    },
    close: (id, m, over) =>
      tx(() => {
        const s = need(id);
        const was = monthRow(s.n, m.month);
        if (holds.size || (was?.sha256 ?? null) !== over) return false;
        const span = monthSpan(m.month);
        // What its rows here said is about to be read from the file: what is worked out of them looks again from there.
        const first = db
          .prepare(
            `SELECT min(o.at) AS at FROM obs o WHERE o.s = ? AND o.at >= ? AND o.at < ? AND ${OPEN}`,
          )
          .get(s.n, span.from, span.to) as { at: number | null };
        if (m.summary && first.at !== null) return false;
        if (!files.info(m.sha256)) throw new StoreError("not-found", `no file ${m.sha256}`);
        db.prepare(
          `INSERT INTO obs_months (s, month, sha256, rows, first, last, bytes, upto, clean, summary)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (s, month) DO UPDATE SET sha256 = excluded.sha256,
             rows = excluded.rows, first = excluded.first, last = excluded.last, bytes = excluded.bytes,
             upto = excluded.upto, clean = excluded.clean, summary = excluded.summary`,
        ).run(
          s.n,
          m.month,
          m.sha256,
          m.rows,
          m.first,
          m.last,
          m.bytes,
          Math.max(m.upto, was?.upto ?? 0),
          m.clean,
          m.summary ? 1 : 0,
        );
        const since = m.summary ? span.from : first.at;
        if (since !== null) changed(s.n, Number(since));
        cite(was?.sha256 ?? null);
        return true;
      }),
    drop: (id, month, over) =>
      tx(() => {
        const s = need(id);
        const was = monthRow(s.n, month);
        if (holds.size || was?.sha256 !== over) return false;
        // Its rows here that the file had go first: with no month left to say so, they would come back.
        const { from, to } = monthSpan(month);
        db.prepare("DELETE FROM obs WHERE s = ? AND at >= ? AND at < ? AND id <= ?").run(
          s.n,
          from,
          to,
          was.upto,
        );
        db.prepare("DELETE FROM obs_months WHERE s = ? AND month = ?").run(s.n, month);
        changed(s.n, from);
        cite(over);
        return true;
      }),
    shed: (limit) =>
      tx(() => {
        let gone = 0;
        if (holds.size) return gone;
        for (const r of db.prepare("SELECT s, month, upto FROM obs_months").all() as {
          s: number;
          month: string;
          upto: number;
        }[]) {
          if (gone >= limit) break;
          const { from, to } = monthSpan(r.month);
          gone += Number(
            db
              .prepare(
                "DELETE FROM obs WHERE id IN (SELECT id FROM obs WHERE s = ? AND at >= ? AND at < ? AND id <= ? LIMIT ?)",
              )
              .run(r.s, from, to, r.upto, limit - gone).changes,
          );
        }
        return gone;
      }),
    cut: (id, from, to, by, places) =>
      tx(() => {
        const s = need(id);
        if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from >= to)
          throw bad("a stretch goes from an instant to a later one");
        // Up to what there is now at most: what is recorded from here on is not what he deleted.
        const last = db
          .prepare(
            `SELECT max(at) AS at FROM (SELECT max(at) AS at FROM obs WHERE s = ?1
               UNION ALL SELECT max(last) FROM obs_months WHERE s = ?1 AND summary = 0)`,
          )
          .get(s.n) as { at: number | null };
        const soFar = Math.max(now(), Number(last.at ?? 0) + 1);
        const r = db
          .prepare(
            "INSERT INTO obs_cuts (s, from_at, to_at, at, by, state, answered) VALUES (?, ?, ?, ?, ?, 'trash', ?)",
          )
          .run(s.n, from, Math.max(from + 1, Math.min(to, soFar)), now(), by, places ? 1 : 0);
        changed(s.n, from);
        const cut = Number(r.lastInsertRowid);
        for (const p of places?.keep ?? [])
          if (!places?.forget.includes(p))
            db.prepare("UPDATE places SET own = 1 WHERE id = ?").run(p);
        for (const p of places?.forget ?? [])
          db.prepare("UPDATE places SET cut = ? WHERE id = ? AND cut IS NULL").run(cut, p);
        if (places?.forget.length) mirror();
        return cutOf(cut);
      }),
    uncut: (cut) =>
      tx(() => {
        const c = cutOf(cut);
        if (c.state === "gone") throw new StoreError("undo", "its rows are gone for good");
        if (c.state === "trash") {
          db.prepare("UPDATE obs_cuts SET state = 'undone' WHERE id = ?").run(cut);
          db.prepare("UPDATE places SET cut = NULL WHERE cut = ?").run(cut);
          mirror();
          changed(need(c.series).n, c.from);
        }
        return cutOf(cut);
      }),
    cuts: (id) =>
      (
        db
          .prepare(
            `${CUTS} WHERE c.state <> 'undone' ${id === undefined ? "" : "AND s.id = ?"} ORDER BY c.id DESC`,
          )
          .all(...(id === undefined ? [] : [id])) as Record<string, unknown>[]
      ).map(toCut),
    age: (t, most) =>
      tx(() => {
        const was = db.prepare("SELECT at, seen FROM obs_looked WHERE one = 1").get() as
          | { at: number; seen: number }
          | undefined;
        const went = was ? Math.min(Math.max(t - Number(was.at), 0), most) : 0;
        // One deleted since the last look has not been there for all of it.
        if (went)
          db.prepare(
            "UPDATE obs_cuts SET aged = aged + min(?1, max(?2 - at, 0)) WHERE state = 'trash'",
          ).run(went, t);
        db.prepare(
          "INSERT INTO obs_looked (one, at, seen) VALUES (1, ?1, ?2) ON CONFLICT (one) DO UPDATE SET at = excluded.at, seen = excluded.seen",
        ).run(t, was ? Math.min(t, Number(was.seen) + most) : t);
      }),
    purge: (cut) =>
      tx(() => {
        const c = cutOf(cut);
        if (c.state === "undone") throw new StoreError("not-found", "it was taken back");
        if (c.state === "trash")
          db.prepare("UPDATE obs_cuts SET state = 'gone', gone = ? WHERE id = ?").run(
            api.purged() + 1,
            cut,
          );
        db.prepare("DELETE FROM places WHERE cut = ?").run(cut);
        db.prepare("DELETE FROM obs WHERE s = ? AND at >= ? AND at < ?").run(
          need(c.series).n,
          c.from,
          c.to,
        );
        return cutOf(cut);
      }),
    purged: () =>
      Number(
        (db.prepare("SELECT coalesce(max(gone), 0) AS n FROM obs_cuts").get() as { n: number }).n,
      ),
    toRewrite: () =>
      (
        db
          .prepare(
            `SELECT s.id AS series, m.* FROM obs_months m JOIN obs_series s ON s.n = m.s
               WHERE EXISTS (SELECT 1 FROM obs_cuts c WHERE c.s = m.s AND c.gone > m.clean
                 AND m.last >= c.from_at AND m.first < c.to_at) ORDER BY m.s, m.month`,
          )
          .all() as Record<string, unknown>[]
      ).map((r) => ({ series: r.series as string, month: toMonth(r) })),
    expired: () =>
      api.series().flatMap((s) => {
        const from = keptFrom(s);
        if (from === null) return [];
        return api
          .months(s.id)
          .filter((m) => m.month < from && !m.summary)
          .map((month) => ({ series: s.id, month }));
      }),
    usage(id) {
      const s = need(id);
      const here = db
        .prepare(
          `SELECT count(*) AS rows, min(o.at) AS first, max(o.at) AS last
             FROM obs o WHERE o.s = ? AND ${OPEN} AND ${UNCUT}`,
        )
        .get(s.n) as Record<string, number | null>;
      const there = db
        .prepare(
          `SELECT coalesce(sum(CASE WHEN summary = 0 THEN rows END), 0) AS rows, coalesce(sum(bytes), 0) AS bytes, min(first) AS first,
             max(last) AS last FROM obs_months WHERE s = ?`,
        )
        .get(s.n) as Record<string, number | null>;
      const ends = (k: "first" | "last", f: (...n: number[]) => number) => {
        const both = [here[k], there[k]].flatMap((v) => (v === null || v === undefined ? [] : [v]));
        return both.length ? f(...both.map(Number)) : null;
      };
      return {
        rows: Number(here.rows) + Number(there.rows),
        bytes: weigh(Number(here.rows), s.n) + Number(there.bytes),
        first: ends("first", Math.min),
        last: ends("last", Math.max),
      };
    },
    countOpen: (id, from, to) =>
      Number(
        (
          db
            .prepare(
              `SELECT count(*) AS n FROM obs o WHERE o.s = ? AND o.at >= ? AND o.at < ? AND ${OPEN} AND ${UNCUT}`,
            )
            .get(need(id).n, from, to) as { n: number }
        ).n,
      ),
    mark(id) {
      const s = need(id);
      const row = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'obs'").get() as
        | { seq: number }
        | undefined;
      const change = db.prepare("SELECT max(n) AS n FROM obs_changes WHERE s = ?").get(s.n) as {
        n: number | null;
      };
      return { row: Number(row?.seq ?? 0), change: Number(change.n ?? 0) };
    },
    changedSince(id, was) {
      const s = need(id);
      const at = [
        db.prepare("SELECT min(at) AS at FROM obs WHERE id > ? AND s = ?").get(was.row, s.n),
        db
          .prepare("SELECT min(since) AS at FROM obs_changes WHERE s = ? AND n > ?")
          .get(s.n, was.change),
      ].flatMap((r) => {
        const v = (r as { at: number | null }).at;
        return v === null ? [] : [Number(v)];
      });
      return at.length ? Math.min(...at) : null;
    },
    storage() {
      const here = db.prepare(`SELECT count(*) AS n FROM obs o WHERE ${OPEN}`).get() as {
        n: number;
      };
      const there = db
        .prepare(
          `SELECT coalesce(sum(CASE WHEN summary = 0 THEN rows END), 0) AS rows, count(*) AS n,
             coalesce(sum(bytes), 0) AS bytes FROM obs_months`,
        )
        .get() as { rows: number; n: number; bytes: number };
      return {
        rows: Number(here.n) + Number(there.rows),
        bytes: weigh(Number(here.n)),
        files: Number(there.n),
        fileBytes: Number(there.bytes),
      };
    },
  };
  if (!o.readOnly) takeBack();
  return api;
}
