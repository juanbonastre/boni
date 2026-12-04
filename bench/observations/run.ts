/**
 * The observations benchmark's phases (task 178), one process each so each has its own peak memory: `write <option>`
 * stores the invented months, `query <option>` times the queries cold and warm, `append <option>` times appending
 * while a note is read from another SQLite, `summary` prints the tables. Options: `one` (one SQLite), `month` (a
 * SQLite per month), `parquet` (Parquet per month, zstd, read by DuckDB). `run.sh` runs them under the 512 MB cap.
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { setTimeout as sleep, setImmediate as yieldNow } from "node:timers/promises";
import { clock } from "@boni/pace";
import type { DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import {
  DAY,
  type Month,
  metres,
  month,
  monthBounds,
  PLACES,
  type Place,
  RARE_WORD,
} from "./data.ts";

const ROOT = process.env.BONI_BENCH_DIR ?? "bench/results/observations-data";
const OUT = process.env.BONI_BENCH_OUT ?? "bench/results/observations.jsonl";
const MONTHS = Number(process.env.BONI_BENCH_MONTHS ?? 60);
const KEYS = Array.from({ length: MONTHS }, (_, i) => monthBounds(i).key);
/** DuckDB's own cap, well under the process's 512 MB, as its docs advise (some operators reserve past the limit). */
const DUCK = { memory_limit: "200MB", threads: "4", temp_directory: join(ROOT, "duck-tmp") };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS location(t INTEGER PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL);
CREATE TABLE IF NOT EXISTS device(device INTEGER NOT NULL, t INTEGER NOT NULL, battery INTEGER NOT NULL,
  charging INTEGER NOT NULL, network INTEGER NOT NULL, PRIMARY KEY (device, t)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS message(id INTEGER PRIMARY KEY, t INTEGER NOT NULL, sender TEXT NOT NULL,
  conversation TEXT NOT NULL, text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS message_t ON message(t);`;

function record(row: Record<string, unknown>): void {
  appendFileSync(OUT, `${JSON.stringify(row)}\n`);
  console.log(JSON.stringify(row));
}

function du(path: string): number {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.blocks * 512;
  return readdirSync(path).reduce((sum, f) => sum + du(join(path, f)), 0);
}

/** The process's peak resident memory, and the cap's peak (page cache included), in MB. */
function memory(): { rssMB: number; cgroupMB: number | null } {
  const rssMB = Math.round(process.resourceUsage().maxRSS / 1024);
  try {
    const path = readFileSync("/proc/self/cgroup", "utf8").trim().split("::")[1];
    const peak = Number(readFileSync(`/sys/fs/cgroup${path}/memory.peak`, "utf8"));
    return { rssMB, cgroupMB: Math.round(peak / 1048576) };
  } catch {
    return { rssMB, cgroupMB: null };
  }
}

/** Drops the files' pages from the page cache, so the next read comes from the disk (posix_fadvise needs no root). */
function evict(dir: string): void {
  const code =
    "import os,sys\nfor d,_,fs in os.walk(sys.argv[1]):\n for f in fs:\n  fd=os.open(os.path.join(d,f),os.O_RDONLY)\n  os.fdatasync(fd)\n  os.posix_fadvise(fd,0,0,os.POSIX_FADV_DONTNEED)\n  os.close(fd)";
  const r = spawnSync("python3", ["-I", "-c", code, dir]);
  if (r.status !== 0) throw new Error(`evict failed: ${r.stderr}`);
}

function sqliteWrite(db: DatabaseSync, m: Month): void {
  const loc = db.prepare("INSERT INTO location(t, lat, lon) VALUES (?, ?, ?)");
  const dev = db.prepare(
    "INSERT INTO device(device, t, battery, charging, network) VALUES (?, ?, ?, ?, ?)",
  );
  const msg = db.prepare("INSERT INTO message(t, sender, conversation, text) VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  for (let i = 0; i < m.loc.n; i++)
    loc.run(m.loc.t[i] as number, m.loc.lat[i] as number, m.loc.lon[i] as number);
  const d = m.dev;
  for (let i = 0; i < d.n; i++)
    dev.run(
      d.device[i] as number,
      d.t[i] as number,
      d.battery[i] as number,
      d.charging[i] as number,
      d.network[i] as number,
    );
  const g = m.msg;
  for (let i = 0; i < g.n; i++)
    msg.run(
      g.t[i] as number,
      g.sender[i] as string,
      g.conversation[i] as string,
      g.text[i] as string,
    );
  db.exec("COMMIT");
}

function openSqlite(path: string, readOnly = false): DatabaseSync {
  const db = new DatabaseSync(path, { readOnly });
  if (!readOnly) db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; ${SCHEMA}`);
  return db;
}

async function duck(): Promise<{ instance: DuckDBInstance; con: DuckDBConnection }> {
  mkdirSync(DUCK.temp_directory, { recursive: true });
  // Loaded only here, so the SQLite options' memory does not count DuckDB's library.
  const { DuckDBInstance } = await import("@duckdb/node-api");
  const instance = await DuckDBInstance.create(":memory:", DUCK);
  return { instance, con: await instance.connect() };
}

async function write(option: string): Promise<void> {
  const dir = join(ROOT, option);
  mkdirSync(dir, { recursive: true });
  let gen = 0;
  let store = 0;
  const one = option === "one" ? openSqlite(join(dir, "obs.db")) : null;
  const d = option === "parquet" ? await duck() : null;
  if (d) {
    for (const s of ["location", "device", "message"]) mkdirSync(join(dir, s), { recursive: true });
    await d.con.run(`CREATE TABLE location(t BIGINT, lat DOUBLE, lon DOUBLE);
      CREATE TABLE device(device UTINYINT, t BIGINT, battery UTINYINT, charging UTINYINT, network UTINYINT);
      CREATE TABLE message(t BIGINT, sender VARCHAR, conversation VARCHAR, text VARCHAR);`);
  }
  for (let i = 0; i < MONTHS; i++) {
    let s = clock();
    const m = month(i);
    gen += clock() - s;
    s = clock();
    if (one) sqliteWrite(one, m);
    else if (option === "month") {
      const db = openSqlite(join(dir, `${m.key}.db`));
      sqliteWrite(db, m);
      db.exec("PRAGMA journal_mode = DELETE"); // a closed month is one file, opened read-only from now on
      db.close();
    } else if (d) {
      const a = await d.con.createAppender("location");
      for (let k = 0; k < m.loc.n; k++) {
        a.appendBigInt(BigInt(m.loc.t[k] as number));
        a.appendDouble(m.loc.lat[k] as number);
        a.appendDouble(m.loc.lon[k] as number);
        a.endRow();
      }
      a.closeSync();
      const b = await d.con.createAppender("device");
      for (let k = 0; k < m.dev.n; k++) {
        b.appendUTinyInt(m.dev.device[k] as number);
        b.appendBigInt(BigInt(m.dev.t[k] as number));
        b.appendUTinyInt(m.dev.battery[k] as number);
        b.appendUTinyInt(m.dev.charging[k] as number);
        b.appendUTinyInt(m.dev.network[k] as number);
        b.endRow();
      }
      b.closeSync();
      const c = await d.con.createAppender("message");
      for (let k = 0; k < m.msg.n; k++) {
        c.appendBigInt(BigInt(m.msg.t[k] as number));
        c.appendVarchar(m.msg.sender[k] as string);
        c.appendVarchar(m.msg.conversation[k] as string);
        c.appendVarchar(m.msg.text[k] as string);
        c.endRow();
      }
      c.closeSync();
      for (const t of ["location", "device", "message"]) {
        await d.con.run(
          `COPY ${t} TO '${join(dir, t, `${m.key}.parquet`)}' (FORMAT parquet, COMPRESSION zstd)`,
        );
        await d.con.run(`DELETE FROM ${t}`);
      }
    }
    store += clock() - s;
  }
  one?.close();
  d?.con.closeSync();
  d?.instance.closeSync();
  record({
    phase: "write",
    option,
    months: MONTHS,
    genS: gen / 1000,
    writeS: store / 1000,
    diskMB: du(dir) / 1048576,
    ...memory(),
  });
}

/** One option's queries; each returns a short answer, so the three options can be checked against each other. */
interface Queries {
  close(): Promise<void>;
  day(from: number, to: number, key: string): Promise<string>;
  instant(t: number, key: string): Promise<string>;
  near(p: Place, keys: string[]): Promise<string>;
  perMonth(keys: string[]): Promise<string>;
  word(from: number, to: number, keys: string[]): Promise<string>;
}

const BOX = 200 / 111_320;
function nearSql(p: Place, div: string, from: string): string {
  const k = 111_320 ** 2;
  const kx = k * Math.cos((p.lat * Math.PI) / 180) ** 2;
  return `SELECT DISTINCT t ${div} 86400000 AS d FROM ${from} WHERE lat BETWEEN ${p.lat - BOX} AND ${p.lat + BOX}
    AND lon BETWEEN ${p.lon - 2 * BOX} AND ${p.lon + 2 * BOX}
    AND (lat - ${p.lat}) * (lat - ${p.lat}) * ${k} + (lon - ${p.lon}) * (lon - ${p.lon}) * ${kx} < 40000`;
}

/** The SQLite queries over one database (or one month's file). */
function sqliteDay(db: DatabaseSync, from: number, to: number): number[] {
  const loc = db.prepare("SELECT t, lat, lon FROM location WHERE t >= ? AND t < ?").all(from, to);
  const dev = db
    .prepare("SELECT * FROM device WHERE device IN (0, 1, 2) AND t >= ? AND t < ?")
    .all(from, to);
  const msg = db.prepare("SELECT * FROM message WHERE t >= ? AND t < ?").all(from, to);
  return [loc.length, dev.length, msg.length];
}

function sqliteInstant(db: DatabaseSync, t: number): number {
  const before = db.prepare("SELECT t FROM location WHERE t <= ? ORDER BY t DESC LIMIT 1").get(t);
  const after = db.prepare("SELECT t FROM location WHERE t > ? ORDER BY t LIMIT 1").get(t);
  const b = before ? Number(before.t) : -Infinity;
  const a = after ? Number(after.t) : Infinity;
  return t - b <= a - t ? b : a;
}

function sqliteCounts(db: DatabaseSync, from: number, to: number): number[] {
  const one = (sql: string) => Number((db.prepare(sql).get(from, to) as { n: number }).n);
  return [
    one("SELECT count(*) AS n FROM location WHERE t >= ? AND t < ?"),
    one("SELECT count(*) AS n FROM device WHERE device IN (0, 1, 2) AND t >= ? AND t < ?"),
    one("SELECT count(*) AS n FROM message WHERE t >= ? AND t < ?"),
  ];
}

function sqliteWord(db: DatabaseSync, from: number, to: number): number {
  const row = db
    .prepare("SELECT count(*) AS n FROM message WHERE t >= ? AND t < ? AND instr(text, ?) > 0")
    .get(from, to, RARE_WORD);
  return Number((row as { n: number }).n);
}

const sum = (rows: number[][]) =>
  rows.reduce((a, r) => a.map((x, i) => x + (r[i] as number)), [0, 0, 0]);

function oneQueries(): Queries {
  let db: DatabaseSync | null = null;
  const get = () => {
    db ??= openSqlite(join(ROOT, "one", "obs.db"), true);
    return db;
  };
  return {
    close: async () => {
      db?.close();
      db = null;
    },
    day: async (from, to) => sqliteDay(get(), from, to).join("/"),
    instant: async (t) => String(sqliteInstant(get(), t)),
    near: async (p) =>
      String(
        get()
          .prepare(nearSql(p, "/", "location"))
          .all().length,
      ),
    perMonth: async (keys) =>
      sum(
        keys.map((k) => {
          const b = monthBounds(KEYS.indexOf(k));
          return sqliteCounts(get(), b.start, b.end);
        }),
      ).join("/"),
    word: async (from, to) => String(sqliteWord(get(), from, to)),
  };
}

function monthQueries(): Queries {
  const open = new Map<string, DatabaseSync>();
  const get = (key: string) => {
    let db = open.get(key);
    if (!db) {
      db = openSqlite(join(ROOT, "month", `${key}.db`), true);
      open.set(key, db);
    }
    return db;
  };
  return {
    close: async () => {
      for (const db of open.values()) db.close();
      open.clear();
    },
    day: async (from, to, key) => sqliteDay(get(key), from, to).join("/"),
    instant: async (t, key) => String(sqliteInstant(get(key), t)),
    near: async (p, keys) => {
      const days = new Set<number>();
      const sql = nearSql(p, "/", "location");
      for (const k of keys) for (const r of get(k).prepare(sql).all()) days.add(Number(r.d));
      return String(days.size);
    },
    perMonth: async (keys) =>
      sum(keys.map((k) => sqliteCounts(get(k), -Infinity, Infinity))).join("/"),
    word: async (from, to, keys) =>
      String(keys.reduce((n, k) => n + sqliteWord(get(k), from, to), 0)),
  };
}

function parquetQueries(): Queries {
  let d: { instance: DuckDBInstance; con: DuckDBConnection } | null = null;
  const dir = join(ROOT, "parquet");
  const rows = async (sql: string) => {
    d ??= await duck();
    return (await d.con.runAndReadAll(sql)).getRows();
  };
  const files = (stream: string, keys: string[]) =>
    `read_parquet([${keys.map((k) => `'${join(dir, stream, `${k}.parquet`)}'`).join(", ")}])`;
  return {
    close: async () => {
      d?.con.closeSync();
      d?.instance.closeSync();
      d = null;
    },
    day: async (from, to, key) => {
      const w = `WHERE t >= ${from} AND t < ${to}`;
      const loc = await rows(`SELECT t, lat, lon FROM ${files("location", [key])} ${w}`);
      const dev = await rows(`SELECT * FROM ${files("device", [key])} ${w}`);
      const msg = await rows(`SELECT * FROM ${files("message", [key])} ${w}`);
      return [loc.length, dev.length, msg.length].join("/");
    },
    instant: async (t, key) => {
      const r =
        await rows(`SELECT t FROM ${files("location", [key])} WHERE t BETWEEN ${t - 3_600_000} AND ${t + 3_600_000}
        ORDER BY abs(t - ${t}), t LIMIT 1`);
      return String(Number(r[0]?.[0]));
    },
    near: async (p, keys) => String((await rows(nearSql(p, "//", files("location", keys)))).length),
    perMonth: async (keys) => {
      const out: number[] = [];
      for (const s of ["location", "device", "message"]) {
        const r = await rows(`SELECT count(*) FROM ${files(s, keys)}`);
        out.push(Number(r[0]?.[0]));
      }
      return out.join("/");
    },
    word: async (from, to, keys) => {
      const r = await rows(
        `SELECT count(*) FROM ${files("message", keys)} WHERE t >= ${from} AND t < ${to} AND contains(text, '${RARE_WORD}')`,
      );
      return String(Number(r[0]?.[0]));
    },
  };
}

/** Reads a 5 KB note from another SQLite every 5 ms; each read's delay is from when it was due to when it was read. */
function noteReader(): { delays: number[]; stop: () => void } {
  const path = join(ROOT, "notes.db");
  const fresh = !existsSync(path);
  const db = new DatabaseSync(path);
  if (fresh) {
    db.exec(
      "PRAGMA journal_mode = WAL; CREATE TABLE note(id INTEGER PRIMARY KEY, body TEXT NOT NULL); BEGIN",
    );
    const ins = db.prepare("INSERT INTO note(id, body) VALUES (?, ?)");
    for (let i = 0; i < 1000; i++) ins.run(i, `nota ${i} `.repeat(1000).slice(0, 5000));
    db.exec("COMMIT");
  }
  const read: StatementSync = db.prepare("SELECT body FROM note WHERE id = ?");
  const delays: number[] = [];
  let stopped = false;
  let due = clock() + 5;
  let i = 0;
  const tick = () => {
    if (stopped) return;
    const body = read.get(i++ % 1000)?.body as string;
    if (body.length !== 5000) throw new Error("note");
    delays.push(Math.max(0, clock() - due));
    due = Math.max(due + 5, clock());
    setTimeout(tick, Math.max(0, due - clock()));
  };
  setTimeout(tick, 5);
  return {
    delays,
    stop: () => {
      stopped = true;
      db.close();
    },
  };
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] as number) : 0;
};
const r1 = (x: number) => Math.round(x * 10) / 10;

async function query(option: string): Promise<void> {
  const q =
    option === "one" ? oneQueries() : option === "month" ? monthQueries() : parquetQueries();
  const yearIndex = Math.min(MONTHS - 1, 36);
  const yearStartIndex = yearIndex - (yearIndex % 12);
  const yearKeys = KEYS.slice(yearStartIndex, yearStartIndex + 12);
  const yFrom = monthBounds(yearStartIndex).start;
  const yTo = monthBounds(yearStartIndex + yearKeys.length - 1).end;
  const dayIndex = Math.min(MONTHS - 1, 29);
  const dayKey = KEYS[dayIndex] as string;
  const day = monthBounds(dayIndex).start + 13 * DAY;
  const instant = day + 13 * 3_600_000 + 37 * 60_000 + 21_000;
  const place = PLACES[5] as Place;
  const list: [string, () => Promise<string>][] = [
    ["day", () => q.day(day, day + DAY, dayKey)],
    ["instant", () => q.instant(instant, dayKey)],
    ["near", () => q.near(place, KEYS)],
    ["perMonth", () => q.perMonth(KEYS)],
    ["word", () => q.word(yFrom, yTo, yearKeys)],
  ];
  const reader = noteReader();
  await sleep(200);
  for (const [name, run] of list) {
    await q.close();
    evict(join(ROOT, option));
    await sleep(20); // the read that was due while the cache was dropped is not the query's
    let mark = reader.delays.length;
    let s = clock();
    const answer = await run();
    const cold = clock() - s;
    await sleep(20);
    const coldNote = Math.max(0, ...reader.delays.slice(mark));
    const warm: number[] = [];
    mark = reader.delays.length;
    for (let k = 0; k < 3; k++) {
      s = clock();
      await run();
      warm.push(clock() - s);
    }
    await sleep(20);
    const warmNote = Math.max(0, ...reader.delays.slice(mark));
    record({
      phase: "query",
      option,
      query: name,
      answer,
      coldMs: r1(cold),
      warmMs: r1(pct(warm, 50)),
      coldNoteMs: r1(coldNote),
      warmNoteMs: r1(warmNote),
    });
  }
  await q.close();
  reader.stop();
  record({ phase: "query-memory", option, ...memory() });
  // A check of the answers: the place's visits counted from the generator itself, with no store.
  if (option === "one") {
    const days = new Set<number>();
    for (let i = 0; i < MONTHS; i++) {
      const m = month(i);
      for (let k = 0; k < m.loc.n; k++)
        if (metres(m.loc.lat[k] as number, m.loc.lon[k] as number, place) < 200)
          days.add(Math.floor((m.loc.t[k] as number) / DAY));
    }
    record({ phase: "truth", query: "near", answer: String(days.size) });
  }
}

async function append(option: string): Promise<void> {
  const db =
    option === "one"
      ? openSqlite(join(ROOT, "one", "obs.db"))
      : openSqlite(join(ROOT, "month", `${monthBounds(MONTHS).key}.db`));
  const m = month(MONTHS);
  const span = m.end - m.start;
  const ins = db.prepare("INSERT INTO location(t, lat, lon) VALUES (?, ?, ?)");
  let i = 0;
  const point = () => {
    const k = i % m.loc.n;
    ins.run(
      (m.loc.t[k] as number) + Math.floor(i / m.loc.n) * span,
      m.loc.lat[k] as number,
      m.loc.lon[k] as number,
    );
    i++;
  };
  const reader = noteReader();
  const phase = async (name: string, ms: number, step: () => void) => {
    const mark = reader.delays.length;
    const from = i;
    const s = clock();
    while (clock() - s < ms) {
      step();
      await yieldNow();
    }
    const secs = (clock() - s) / 1000;
    await sleep(20);
    const d = reader.delays.slice(mark);
    record({
      phase: "append",
      option,
      mode: name,
      rowsPerS: Math.round((i - from) / secs),
      noteP50Ms: r1(pct(d, 50)),
      noteP99Ms: r1(pct(d, 99)),
      noteMaxMs: r1(Math.max(0, ...d)),
    });
  };
  await phase("idle", 2_000, () => {});
  await phase("one-per-commit", 5_000, point);
  await phase("1000-per-commit", 10_000, () => {
    db.exec("BEGIN");
    for (let k = 0; k < 1000; k++) point();
    db.exec("COMMIT");
  });
  reader.stop();
  db.close();
  record({ phase: "append-memory", option, ...memory() });
}

function summary(): void {
  const rows = readFileSync(OUT, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, string & number>);
  const of = (phase: string, option: string, extra: Record<string, string> = {}) =>
    rows.find(
      (r) =>
        r.phase === phase &&
        r.option === option &&
        Object.entries(extra).every(([k, v]) => r[k] === v),
    );
  const options = ["one", "month", "parquet"];
  console.log(`\n| | ${options.join(" | ")} |\n|---|---|---|---|`);
  const line = (label: string, f: (o: string) => string) =>
    console.log(`| ${label} | ${options.map(f).join(" | ")} |`);
  line("disk (MB)", (o) => String(Math.round(of("write", o)?.diskMB ?? 0)));
  line(
    "write (s, plus generating)",
    (o) => `${Math.round(of("write", o)?.writeS ?? 0)} (+${Math.round(of("write", o)?.genS ?? 0)})`,
  );
  line(
    "peak memory writing (MB, process / cap)",
    (o) => `${of("write", o)?.rssMB} / ${of("write", o)?.cgroupMB}`,
  );
  line(
    "peak memory querying (MB, process / cap)",
    (o) => `${of("query-memory", o)?.rssMB} / ${of("query-memory", o)?.cgroupMB}`,
  );
  for (const q of ["day", "instant", "near", "perMonth", "word"]) {
    line(`${q}: cold / warm ms (note delayed ms)`, (o) => {
      const r = of("query", o, { query: q });
      return r ? `${r.coldMs} / ${r.warmMs} (${r.coldNoteMs})` : "-";
    });
    const answers = new Set(options.map((o) => of("query", o, { query: q })?.answer));
    console.log(`<!-- ${q} answers: ${[...answers].join(", ")} -->`);
  }
  console.log(
    `<!-- near, from the generator: ${rows.find((r) => r.phase === "truth")?.answer} -->`,
  );
  console.log("\n| append | mode | rows/s | note p50 / p99 / max ms |\n|---|---|---|---|");
  for (const r of rows.filter((x) => x.phase === "append"))
    console.log(
      `| ${r.option} | ${r.mode} | ${r.rowsPerS} | ${r.noteP50Ms} / ${r.noteP99Ms} / ${r.noteMaxMs} |`,
    );
}

const [phase, option = ""] = process.argv.slice(2);
mkdirSync(ROOT, { recursive: true });
if (phase === "write") await write(option);
else if (phase === "query") await query(option);
else if (phase === "append") await append(option);
else if (phase === "summary") summary();
else throw new Error("usage: run.ts write|query|append <one|month|parquet> | summary");
