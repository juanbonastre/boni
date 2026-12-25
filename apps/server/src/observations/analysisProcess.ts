/**
 * The analysis process (docs/datos.md DT-25): DuckDB over the closed months' Parquet files, apart from the server, with a
 * memory limit of its own. `analysis.ts` starts it when a question comes and ends it when none does; it is told one
 * thing at a time and opens only what it is told to: files of closed months, and the account's database, to read.
 */
import { closeSync, fsyncSync, openSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { ObsColumn, ObsRow, ObsValue } from "@boni/store";
import { type DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";

/** A stretch, `[from, to)`. */
type Span = readonly [number, number];
export type AnalysisAsk =
  /** A month's rows, those of its file (`old`) and those still in the database up to `upto`, into a new file. */
  | {
      op: "close";
      db: string;
      series: string;
      from: number;
      to: number;
      upto: number;
      old: string | null;
      columns: ObsColumn[];
      /** What was deleted for good: it does not go into the new one. */
      gone: Span[];
      out: string;
    }
  /** A file's rows in order, at most `limit`, after one of them. */
  | {
      op: "rows";
      file: string;
      columns: ObsColumn[];
      from: number;
      to: number;
      after: readonly [number, number] | null;
      limit: number;
    }
  /** How many rows some files have in a stretch, without those of others. */
  | { op: "count"; files: string[]; from: number; to: number; not: Span[] };

export interface ClosedFile {
  rows: number;
  first: number;
  last: number;
  bytes: number;
}

const TYPE = { number: "DOUBLE", text: "VARCHAR", bool: "BOOLEAN" } as const;
const quoted = (s: string) => `'${s.replaceAll("'", "''")}'`;
/** A column of the file by the series' one: with a prefix, none of them is ever `at` or `n`. */
const named = (c: ObsColumn) => `"v_${c.id.replaceAll('"', "")}"`;
const outside = (spans: readonly Span[]) =>
  spans.map(([a, b]) => `AND NOT ("at" >= ${a} AND "at" < ${b})`).join(" ");
const integer = (n: number) => {
  if (!Number.isSafeInteger(n)) throw new Error("not an instant");
  return n;
};

let con: DuckDBConnection | null = null;
async function duck(): Promise<DuckDBConnection> {
  if (con) return con;
  const instance = await DuckDBInstance.create(":memory:", {
    memory_limit: `${Number(process.env.OBS_MEMORY_MB)}MB`,
    threads: "2",
    temp_directory: process.env.OBS_TMP as string,
    // It never fetches anything: what it reads and writes is built in.
    autoinstall_known_extensions: "false",
    autoload_known_extensions: "false",
  });
  con = await instance.connect();
  return con;
}
const one = async (c: DuckDBConnection, sql: string) =>
  (await c.runAndReadAll(sql)).getRows()[0] as unknown[];

/** The columns a file has, of those the series has now: one added later is not in the files of before. */
async function reading(c: DuckDBConnection, file: string, columns: ObsColumn[]): Promise<string> {
  const has = new Set(
    (await c.runAndReadAll(`SELECT name FROM parquet_schema(${quoted(file)})`))
      .getRows()
      .map((r) => `"${String(r[0])}"`),
  );
  const cols = columns.map((x) =>
    has.has(named(x)) ? named(x) : `NULL::${TYPE[x.type]} AS ${named(x)}`,
  );
  return `SELECT "at", n${cols.map((x) => `, ${x}`).join("")} FROM read_parquet(${quoted(file)})`;
}

async function close(a: Extract<AnalysisAsk, { op: "close" }>): Promise<ClosedFile | null> {
  const c = await duck();
  await c.run("DROP TABLE IF EXISTS fresh; DROP TABLE IF EXISTS whole");
  await c.run(
    `CREATE TABLE fresh ("at" BIGINT, n BIGINT${a.columns.map((x) => `, ${named(x)} ${TYPE[x.type]}`).join("")})`,
  );
  const db = new DatabaseSync(a.db, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 15000");
    const rows = db
      .prepare(
        `SELECT o.at AS at, o.n AS n, o.vals AS vals FROM obs o JOIN obs_series s ON s.n = o.s
           WHERE s.id = ? AND o.at >= ? AND o.at < ? AND o.id <= ?`,
      )
      .iterate(a.series, a.from, a.to, a.upto) as Iterable<{ at: number; n: number; vals: string }>;
    const put = await c.createAppender("fresh");
    for (const r of rows) {
      const vals = JSON.parse(r.vals) as ObsValue[];
      put.appendBigInt(BigInt(r.at));
      put.appendBigInt(BigInt(r.n));
      a.columns.forEach((x, i) => {
        const v = vals[i] ?? null;
        if (v === null) put.appendNull();
        else if (x.type === "number") put.appendDouble(v as number);
        else if (x.type === "bool") put.appendBoolean(v as boolean);
        else put.appendVarchar(v as string);
      });
      put.endRow();
    }
    put.closeSync();
  } finally {
    db.close();
  }
  // A row that is in both is one: that of the file, which was there first.
  const from = a.old
    ? `(SELECT *, 0 AS late FROM (${await reading(c, a.old, a.columns)}) UNION ALL SELECT *, 1 FROM fresh)`
    : "(SELECT *, 1 AS late FROM fresh)";
  await c.run(
    `CREATE TABLE whole AS SELECT * EXCLUDE (late) FROM (
       SELECT DISTINCT ON ("at", n) * FROM ${from} WHERE true ${outside(a.gone)} ORDER BY "at", n, late
     ) ORDER BY "at", n`,
  );
  const sum = (t: string) =>
    `SELECT count(*)::DOUBLE, min("at")::DOUBLE, max("at")::DOUBLE, bit_xor(hash(${['"at"', "n", ...a.columns.map(named)].join(", ")}))::VARCHAR FROM ${t}`;
  const want = await one(c, sum("whole"));
  if (!want[0]) return null;
  await c.run(
    `COPY (SELECT * FROM whole ORDER BY "at", n) TO ${quoted(a.out)} (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 50000)`,
  );
  // What it says it wrote is what is there (DT-24): the file read again counts and adds up the same.
  const is = await one(c, sum(`read_parquet(${quoted(a.out)})`));
  if (is.join() !== want.join()) throw new Error("the month's file is not its rows");
  await c.run("DROP TABLE fresh; DROP TABLE whole");
  const fd = openSync(a.out, "r");
  fsyncSync(fd);
  closeSync(fd);
  return {
    rows: want[0] as number,
    first: want[1] as number,
    last: want[2] as number,
    bytes: statSync(a.out).size,
  };
}

async function rows(a: Extract<AnalysisAsk, { op: "rows" }>): Promise<ObsRow[]> {
  const c = await duck();
  const after = a.after
    ? `AND ("at" > ${integer(a.after[0])} OR ("at" = ${a.after[0]} AND n > ${integer(a.after[1])}))`
    : "";
  const got = await c.runAndReadAll(
    `SELECT "at"::DOUBLE, n::DOUBLE, * EXCLUDE ("at", n) FROM (${await reading(c, a.file, a.columns)})
       WHERE "at" >= ${integer(a.from)} AND "at" < ${integer(a.to)} ${after} ORDER BY "at", n LIMIT ${integer(a.limit)}`,
  );
  return got.getRows().map((r) => ({
    at: r[0] as number,
    n: r[1] as number,
    vals: r.slice(2) as ObsValue[],
  }));
}

async function count(a: Extract<AnalysisAsk, { op: "count" }>): Promise<number> {
  if (!a.files.length) return 0;
  const r = await one(
    await duck(),
    `SELECT count(*)::DOUBLE FROM read_parquet([${a.files.map(quoted).join(", ")}], union_by_name = true)
       WHERE "at" >= ${integer(a.from)} AND "at" < ${integer(a.to)} ${outside(a.not)}`,
  );
  return r[0] as number;
}

process.on("message", async (m: { id: number; ask: AnalysisAsk }) => {
  try {
    const { ask } = m;
    const out = await (ask.op === "close"
      ? close(ask)
      : ask.op === "rows"
        ? rows(ask)
        : count(ask));
    process.send?.({ id: m.id, out });
  } catch (e) {
    // The kind of error alone: DuckDB's words quote the data.
    process.send?.({ id: m.id, failed: e instanceof Error ? e.name : "error" });
  }
});
// The server is gone, or wants no more.
process.on("disconnect", () => process.exit(0));
