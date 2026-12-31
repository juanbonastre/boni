import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fakePlanner } from "@boni/agent";
import { label, type TypeDef } from "@boni/entities";
import { clock, cpu, settle, TIMED, under } from "@boni/pace";
import { gistSql, openUserStore, type UserStore } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { storeCollections } from "./automations/collections.ts";
import { type Db, openDb } from "./db.ts";
import { diagnose } from "./diagnose.ts";
import { Feeds } from "./feeds.ts";
import { flowMap } from "./flowMap.ts";
import { type App, makeApp, serve } from "./http.ts";
import { inboxContext } from "./inboxCard.ts";
import { LoginGuard } from "./limits.ts";
import { TargetMemo } from "./mailTargets.ts";
import { seedTemplates } from "./pages.ts";
import { calendarDef, seed, type TypeSpec } from "./seed.test-util.ts";
import { systemCollections } from "./systemCollections.ts";
import { SYS_CALLS, SYS_RUNS } from "./systemIds.ts";
import { StoreMoney } from "./v1/storeMoney.ts";

/**
 * What «Todas las páginas» asks on every open, with the owner's volume, invented. The storage figures
 * (`GET /api/data/audit/storage`, task 107, A-28): on his server they were the history, the audit and the models' calls
 * summed whole, and that held the event loop 40 s; now they are kept, counted a slice at a time with the loop free
 * between slices. The activity of the last thirty days (`GET /api/data/audit/summary`, task 108, A-29): it read thirty
 * days of the audit twice and a year of runs whole; now it is counted from the kept activity per quarter. What the
 * app asks on opening, on a page and in «Mis datos» (task 168, A-47): no statement reads a table that grows with use
 * whole, and Boni's own records read only what was recorded since (on his server the runs' fingerprint alone read
 * the runs whole, plans included, on every request: 84 % of 17.9 s).
 */
const PASSWORD = "una contraseña larga de ejemplo";
/**
 * A run's plan, in characters: past two overflow pages, as his plans are (on his server 1,129 runs' plans read whole
 * took 17.6 s), and just past them, so the part of the row kept in its page is small.
 */
const PLAN = 8600;
/** What this process has read from files so far (Linux): what a slow disk would be asked, whatever this one's speed. */
const readBytes = () =>
  existsSync("/proc/self/io")
    ? Number(/rchar: (\d+)/.exec(readFileSync("/proc/self/io", "utf8"))?.[1] ?? Number.NaN)
    : Number.NaN;
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";
let t = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-storage-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  http = serve(app, "tailnet");
  // fetch keeps the connection of one request for the next; on a busy machine the setup between two of them can last
  // past Node's 5 s, the server closes it as fetch sends on it, and the request fails with ECONNRESET (task 113:
  // every run with the CPUs held). The server's own idle limit is not what these tests measure.
  http.keepAliveTimeout = 120_000;
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ana", password: PASSWORD, device: "portatil-ejemplo" }),
  });
  t = ((await r.json()) as { token: string }).token;
  host.store(1); // opened, so migrated
  fill(join(dir, "users", "1.db"));
}, 120_000);

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** The instant the volume ends at (not on a quarter of an hour, so the thirty days asked cut one at each end). */
const NOW = 1_790_000_123_456;
const DAY = 86_400_000;
const YEAR = 365 * DAY;

/**
 * A store shaped like his and of his size (a year, ending at `NOW`): 3,000 records in ten collections, a fifth with a
 * long text; 80,000 changes; 15,000 reads of twenty records each (300,000 rows of the audit), one in ten a model's
 * reading; 2,000 model calls; 12,000 runs (a quarter of them the owner's, the rest Boni's own) and 3,000 proposals, a third
 * of them accepted; all of it spread evenly over the year. Written in SQL,
 * since writing it a row at a time through the store would take the test's minute. The texts are short (a change of
 * 600 bytes, a call of 4 KB): the sums read a text's length from its row, never the text, so longer ones cost the old
 * route nothing more and only slowed the tests that run beside this one (a 450 MB store, 2026-11-13).
 */
function fill(path: string) {
  const sql = new DatabaseSync(path);
  // After what the store wrote of its own on opening it.
  const a0 = Number(
    (sql.prepare("SELECT coalesce(max(seq), 0) AS n FROM actions").get() as { n: number }).n,
  );
  sql.exec(`BEGIN;
    WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 2999)
    INSERT INTO entities (id, type, vals, body, created, updated, version)
      SELECT printf('e_01m7vol%06d', i), 't_' || (i % 10),
        json_object('f_titulo', 'Nota de ejemplo ' || i, 'f_x', printf('%.300c', 'x')),
        CASE WHEN i % 5 = 0 THEN printf('%.4000c', 'y') END, 1, 1, 1 FROM n;
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 80000)
    INSERT INTO ops (at, actor, device, by, kind, target, hash)
      SELECT ${NOW - YEAR} + i * ${Math.floor(YEAR / 80_000)}, 'user', 'portatil', 'user:portatil', 'update',
        printf('e_01m7vol%06d', (i * 7919) % 3000), 'h' FROM n;
    INSERT INTO changes (seq, version, digest, hash)
      SELECT seq, 2, 'd', 'h' FROM ops WHERE target LIKE 'e_01m7vol%';
    INSERT INTO facts (record, field, change, kind, value)
      SELECT target, 'f_x', seq, 1, json_quote(printf('%.300c', 'a')) FROM ops WHERE target LIKE 'e_01m7vol%';
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 15000)
    INSERT INTO actions (seq, at, by, run, tool, target, decision, hash)
      SELECT ${a0} + i, ${NOW - YEAR} + i * ${Math.floor(YEAR / 15_000)}, 'model:reader:fake', 'r' || i,
        CASE WHEN i % 10 = 0 THEN 'model.reader' ELSE 'mcp.query' END, '{}', 'allow', 'h' FROM n;
    WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 299999)
    INSERT INTO access (action, entity, type, version, fields, shapes, body, files)
      SELECT ${a0} + i / 20 + 1, printf('e_01m7vol%06d', (i * 37) % 3000), 't_' || ((i * 37) % 3000 % 10), 1,
        '["f_titulo","f_x"]', '[]', NULL, '[]' FROM n;
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
    INSERT INTO model_calls (run, role, provider, model, prompt_hash, request, response, usage, at)
      SELECT 'r' || i, 'reader', 'fake', 'm-ejemplo', 'h', printf('%.3000c', 'q'), printf('%.1000c', 'r'), '{}',
        ${NOW - YEAR} + i * ${Math.floor(YEAR / 2000)} FROM n;
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 12000)
    INSERT INTO runs (id, origin, status, plan, started, finished)
      SELECT 'run_' || i, CASE WHEN i % 4 = 0 THEN 'chat' ELSE 'background' END, 'done',
        json_object('steps', json_array(json_object('tool', 'entities.query', 'args', printf('%.${PLAN}c', 'p')))),
        ${NOW - YEAR} + i * ${Math.floor(YEAR / 12_000)}, ${NOW - YEAR} + i * ${Math.floor(YEAR / 12_000)} + 1000 FROM n;
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000)
    INSERT INTO proposals (id, run, tool, args, status, created)
      SELECT 'p_' || i, 'run_' || i, 'entities.create', json_object('x', printf('%.500c', 'a')),
        CASE WHEN i % 3 = 0 THEN 'accepted' ELSE 'pending' END, ${NOW - YEAR} + i * ${Math.floor(YEAR / 3000)} FROM n;
    UPDATE runs SET gist = ${gistSql("plan")};
    COMMIT;`);
  sql.close();
}

/** The figures as the route summed them before (task 43): every table whole, in one go. */
function whole(path: string) {
  const sql = new DatabaseSync(path, { readOnly: true });
  try {
    const c0 = cpu();
    const t0 = clock();
    const history = sql
      .prepare(
        `SELECT x.type AS type, sum(h.b) AS b FROM (
           SELECT target AS id, coalesce(octet_length(before), 0) + coalesce(octet_length(after), 0) AS b FROM ops
           UNION ALL
           SELECT record, coalesce(octet_length(value), 0) + octet_length(record) + octet_length(field) FROM facts
         ) h JOIN entities x ON x.id = h.id GROUP BY x.type`,
      )
      .all();
    const mc = sql
      .prepare(
        "SELECT count(*) AS n, sum(octet_length(request) + octet_length(response)) AS b FROM model_calls",
      )
      .get() as { n: number; b: number };
    const au = sql
      .prepare(
        `SELECT (SELECT count(*) FROM actions) AS a, (SELECT count(*) FROM access) AS x,
           (SELECT sum(octet_length(by) + octet_length(tool) + coalesce(octet_length(target), 0) + 64) FROM actions)
           + (SELECT sum(octet_length(entity) + octet_length(fields) + octet_length(shapes) + 48) FROM access) AS b`,
      )
      .get() as { a: number; x: number; b: number };
    return {
      ms: clock() - t0,
      cpu: cpu() - c0,
      figures: {
        history: Object.fromEntries(history.map((r) => [r.type, Number(r.b)])),
        modelCalls: { rows: Number(mc.n), bytes: Number(mc.b) },
        audit: { actions: Number(au.a), access: Number(au.x), bytes: Number(au.b) },
      },
    };
  } finally {
    sql.close();
  }
}

type Figures = {
  types: { type: string; history: number }[];
  modelCalls: unknown;
  audit: unknown;
};

/**
 * The route asked, with the longest the event loop went without a turn while it answered, on the clock (`held`) and
 * in this thread's CPU time (`cpuHeld`, what the bounds use), the CPU time the whole answer took (`cpuMs`), and how
 * many times the loop was held 10 ms or more on the clock (the slices it was counted in; a busy machine only makes
 * that count larger).
 */
async function asked<T = Figures>(
  path = "/api/data/audit/storage",
): Promise<{ ms: number; held: number; cpuMs: number; cpuHeld: number; long: number; body: T }> {
  // What the setup left is collected first, outside the CPU time measured (task 182, T-11).
  settle();
  let held = 0;
  let cpuHeld = 0;
  let long = 0;
  let last = clock();
  let lastCpu = cpu();
  let on = true;
  const tick = () => {
    const now = clock();
    const nowCpu = cpu();
    held = Math.max(held, now - last);
    cpuHeld = Math.max(cpuHeld, nowCpu - lastCpu);
    if (now - last >= 10) long++;
    last = now;
    lastCpu = nowCpu;
    if (on) setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
  const t0 = clock();
  const c0 = cpu();
  const r = await fetch(`${base}${path}`, {
    headers: { authorization: `Bearer ${t}` },
  });
  const body = (await r.json()) as T;
  const ms = clock() - t0;
  const cpuMs = cpu() - c0;
  on = false;
  expect(r.status).toBe(200);
  return { ms, held, cpuMs, cpuHeld, long, body };
}

/** «Qué ve la IA», asked with a model on, as the route answers only then; no model is called. */
async function visibility() {
  host.providersFor = () => ({ planner: fakePlanner([]), reader: fakePlanner([]) });
  try {
    return await asked<{ types: { id: string; count: number }[] }>("/api/agent/visibility");
  } finally {
    host.providersFor = null;
  }
}

describe("the storage figures with the owner's volume (task 107, A-28)", () => {
  it("never hold the server: counted a slice at a time the first time, then only what is new", {
    ...TIMED,
    timeout: 120_000,
  }, async () => {
    const path = join(dir, "users", "1.db");
    // What the old route did at once, timed warm (the best of two, after one to warm it), in this thread's CPU time:
    // the bounds are relative to it and measured the same way, so a busy machine, which stops this thread but not
    // its CPU time, moves neither side (task 113).
    whole(path);
    const before = whole(path);
    const ref = Math.min(before.cpu, whole(path).cpu);
    const first = await asked();
    const again = await asked();
    console.log(
      `storage figures with his volume: the whole sum ${ref.toFixed(0)} ms of CPU at once (${before.ms.toFixed(0)} ms on the clock); the first answer ${first.ms.toFixed(0)} ms with the loop held at most ${first.cpuHeld.toFixed(0)} ms of CPU (${first.held.toFixed(0)} ms on the clock), ${first.long} times 10 ms or more; the next ${again.cpuMs.toFixed(0)} ms of CPU (${again.ms.toFixed(0)} ms on the clock)`,
    );
    const figures = (b: Figures) => ({
      history: Object.fromEntries(b.types.map((x) => [x.type, x.history])),
      modelCalls: b.modelCalls,
      audit: b.audit,
    });
    // The same figures as summing everything.
    expect(figures(first.body)).toEqual(before.figures);
    expect(figures(again.body)).toEqual(before.figures);
    // The loop is free between slices: never held for the whole sum (the route as it was held it all of `ref`).
    under(first.cpuHeld, Math.max(80, ref / 2), "cpu", "the first sum's longest hold");
    // And given back between slices: the old route held it once, for all of it.
    expect(first.long).toBeGreaterThanOrEqual(4);
    // Then only what is new is counted: no table read whole again.
    under(again.cpuMs, Math.max(40, ref / 4), "cpu", "the next sum");
  });
});

/**
 * The «Actividad» numbers as the route counted them before (task 108): thirty days of the audit read twice, a year of
 * runs and every proposal read whole, the readings among the latest thousand actions of a reader.
 */
function summedBefore(store: UserStore, from: number, to: number) {
  const c0 = cpu();
  const t0 = clock();
  const inRange = (at: number | null) => at !== null && at >= from && at < to;
  const activity = store.audit.activity(from, to);
  const byType = store.audit.byType(from, to);
  const proposals = store.journal.proposals().filter((p) => inRange(p.created));
  const runs = store.journal.runs(100_000).filter((r) => inRange(r.started));
  const readings = store.audit
    .actions({ from, to, byPrefix: "model:reader:", limit: 1000 })
    .filter((a) => a.tool === "model.reader").length;
  return {
    readingsCut: readings,
    ms: clock() - t0,
    cpu: cpu() - c0,
    figures: {
      activity,
      byType: byType.sort((a, b) => a.type.localeCompare(b.type) || a.by.localeCompare(b.by)),
      reads: activity.reduce((n, r) => n + r.reads, 0),
      writes: activity.reduce((n, r) => n + r.writes, 0),
      proposals: proposals.length,
      accepted: proposals.filter((p) => p.status === "accepted").length,
      requests: runs.filter((r) => r.origin !== "background").length,
    },
  };
}

type Summary = {
  activity: unknown[];
  byType: { type: string; by: string; reads: number; writes: number; name: string }[];
  totals: Record<string, number>;
};

describe("the activity of the last thirty days with the owner's volume (task 108, A-29)", () => {
  it("is counted from the kept activity, never read row by row, and gives the same numbers", {
    ...TIMED,
    timeout: 120_000,
  }, async () => {
    const store = host.store(1);
    const path = join(dir, "users", "1.db");
    // As on his server: the kept activity is up to date (Boni's own records keep it); then a day of reads and
    // changes comes in, which the next open counts.
    store.audit.activitySince(0, 0, 0);
    const sql = new DatabaseSync(path);
    const a0 = Number((sql.prepare("SELECT max(seq) AS n FROM actions").get() as { n: number }).n);
    sql.exec(`BEGIN;
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 41)
      INSERT INTO actions (seq, at, by, run, tool, target, decision, hash)
        SELECT ${a0} + i, ${NOW - DAY} + i * 2000000, 'model:reader:fake', 'rd' || i, 'mcp.query', '{}', 'allow', 'h'
        FROM n;
      WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 819)
      INSERT INTO access (action, entity, type, version, fields, shapes, body, files)
        SELECT ${a0} + i / 20 + 1, printf('e_01m7vol%06d', (i * 41) % 3000), 't_' || ((i * 41) % 3000 % 10), 1,
          '["f_titulo"]', '[]', NULL, '[]' FROM n;
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 220)
      INSERT INTO ops (at, actor, device, by, kind, target, hash)
        SELECT ${NOW - DAY} + i * 390000, 'user', 'movil', 'user:movil', 'update',
          printf('e_01m7vol%06d', (i * 13) % 3000), 'h' FROM n;
      INSERT INTO changes (seq, version, digest, hash)
        SELECT seq, 3, 'd', 'h' FROM ops WHERE seq > (SELECT max(seq) FROM changes);
      COMMIT;`);
    sql.close();
    const from = NOW - 30 * DAY;
    // The old count, timed warm (the best of two, after one to warm it), in this thread's CPU time (task 113).
    summedBefore(store, from, NOW);
    const before = summedBefore(store, from, NOW);
    const ref = Math.min(before.cpu, summedBefore(store, from, NOW).cpu);
    const got = await asked<Summary>(`/api/data/audit/summary?from=${from}&to=${NOW}`);
    const again = await asked<Summary>(`/api/data/audit/summary?from=${from}&to=${NOW}`);
    console.log(
      `activity of thirty days with his volume (${before.figures.reads} reads, ${before.figures.writes} changes, ${before.figures.requests} requests in them): counted as before ${ref.toFixed(0)} ms of CPU at once; now ${got.ms.toFixed(0)} ms with the loop held at most ${got.cpuHeld.toFixed(0)} ms of CPU (${got.held.toFixed(0)} ms on the clock), the next held at most ${again.cpuHeld.toFixed(0)} ms of CPU`,
    );
    const figures = (b: Summary) => ({
      activity: b.activity,
      byType: b.byType
        .map(({ name: _, ...r }) => r)
        .sort((a, b) => a.type.localeCompare(b.type) || a.by.localeCompare(b.by)),
      reads: b.totals.reads,
      writes: b.totals.writes,
      proposals: b.totals.proposals,
      accepted: b.totals.accepted,
      requests: b.totals.requests,
    });
    // There is something to count, and the numbers are the same as reading it all.
    expect(before.figures.reads).toBeGreaterThan(20_000);
    expect(before.figures.requests).toBeGreaterThan(200);
    expect(figures(got.body)).toEqual(before.figures);
    expect(figures(again.body)).toEqual(before.figures);
    // The models' readings are all of them: before, only those among a reader's latest thousand actions were (there
    // are more than a thousand in thirty days of his volume, so some were left out).
    const readings = new DatabaseSync(path, { readOnly: true });
    const all = Number(
      (
        readings
          .prepare(
            "SELECT count(*) AS n FROM actions WHERE at >= ? AND at < ? AND by LIKE 'model:reader:%' AND tool = 'model.reader'",
          )
          .get(from, NOW) as { n: number }
      ).n,
    );
    readings.close();
    expect(all).toBeGreaterThan(before.readingsCut);
    expect(got.body.totals.readings).toBe(all);
    // Never held for the old count (the route as it was held the loop all of `ref`): kept sums and counts on indexes.
    under(got.cpuHeld, Math.max(40, ref / 3), "cpu", "a hold of the sum");
    under(again.cpuHeld, Math.max(40, ref / 3), "cpu", "a hold of the next sum");
  });
});

/** The tables that grow with every day of use: one read whole, on a slow disk, is seconds (task 168). */
const GROWING = [
  "runs",
  "run_steps",
  "model_calls",
  "actions",
  "access",
  "ops",
  "changes",
  "facts",
  "proposals",
];

/** The growing tables a statement reads, and the aliases it gives them: SQLite's plan names a table by its alias. */
function namesOf(sql: string, tables: readonly string[] = GROWING): string[] {
  const names = [...tables];
  const by = new RegExp(
    `\\b(?:FROM|JOIN)\\s+(${tables.join("|")})\\s+(?:AS\\s+)?([a-z_]\\w*)`,
    "gi",
  );
  const words = /^(WHERE|JOIN|ON|GROUP|ORDER|LEFT|INNER|CROSS|USING|LIMIT|UNION|INDEXED|NOT)$/i;
  for (const m of sql.matchAll(by)) if (!words.test(m[2] as string)) names.push(m[2] as string);
  return names;
}

/**
 * Each statement prepared while `f` ran (the server answers in this thread), with its query plan, asked of the
 * connection that prepared it.
 */
async function statementsOf(f: () => Promise<void>): Promise<Map<string, string>> {
  const seen = new Map<string, DatabaseSync>();
  const prepare = DatabaseSync.prototype.prepare;
  DatabaseSync.prototype.prepare = function (this: DatabaseSync, sql: string) {
    seen.set(sql, this);
    return prepare.call(this, sql);
  } as typeof prepare;
  try {
    await f();
  } finally {
    DatabaseSync.prototype.prepare = prepare;
  }
  const plans = new Map<string, string>();
  for (const [s, conn] of seen) {
    if (!/^\s*(SELECT|WITH)\b/i.test(s)) continue;
    plans.set(
      s.replace(/\s+/g, " ").trim(),
      // Its parameters left unbound: the plan does not depend on their values.
      (conn.prepare(`EXPLAIN QUERY PLAN ${s}`).all() as { detail: string }[])
        .map((r) => r.detail)
        .join("; "),
    );
  }
  return plans;
}

/** What the app asks when it opens, on each of the pages Boni makes, and in «Mis datos» (measured, task 168). */
async function opening() {
  const get = async (p: string) => {
    const r = await fetch(`${base}${p}`, { headers: { authorization: `Bearer ${t}` } });
    expect(r.status, p).toBe(200);
    return r.json();
  };
  const post = async (p: string, body: unknown) => {
    const r = await fetch(`${base}${p}`, {
      method: "POST",
      headers: { authorization: `Bearer ${t}` },
      body: JSON.stringify(body),
    });
    expect(r.status, p).toBe(200);
    return r.json();
  };
  // Opening: the sidebar, the Bandeja's counts, the first page.
  await Promise.all(
    [
      "/api/data/tree",
      "/api/data/types",
      "/api/pages",
      "/api/agent/proposals",
      "/api/agent/requests",
    ].map(get),
  );
  // Each page: itself and its blocks.
  const { pages } = (await get("/api/pages")) as { pages: { id: string }[] };
  for (const p of pages) {
    const { page } = (await get(`/api/pages/${p.id}`)) as {
      page: { spec?: { blocks?: Record<string, unknown>[] } };
    };
    const blocks = (page.spec?.blocks ?? [])
      .filter((b) => "collection" in b)
      .map(({ at: _, ...b }) => b);
    if (blocks.length) await post("/api/data/blocks", { blocks });
  }
  // «Mis datos».
  const from = NOW - 30 * DAY;
  await Promise.all(
    [
      "/api/data/types",
      "/api/data/tree",
      "/api/data/types/t_sys_datos/rows",
      "/api/data/audit/storage",
      `/api/data/audit/summary?from=${from}&to=${NOW}`,
    ].map(get),
  );
}

describe("what the app asks on opening, on a page and in «Mis datos» with the owner's volume (task 168, A-47)", () => {
  it("finds what it reads by an index: no table that grows with use is read whole", async () => {
    seedTemplates(host.store(1));
    const plans = await statementsOf(opening);
    const whole = [...plans].filter(([sql, plan]) =>
      namesOf(sql).some((g) => new RegExp(`\\bSCAN ${g}\\b`).test(plan)),
    );
    expect(plans.size).toBeGreaterThan(20);
    expect(whole.map(([s, plan]) => `${s}\n  → ${plan}`)).toEqual([]);
  }, 120_000);

  it("after a run is recorded, Boni's own records read that run, never the year of runs again", {
    ...TIMED,
    timeout: 120_000,
  }, async () => {
    // A connection of its own: nothing kept of it yet, as on the server's first open after it starts.
    const store = openUserStore(join(dir, "users", "1.db"));
    // The seed's clock, not the machine's: the window (`SYSTEM_DAYS`) then holds the whole seeded year, far from its
    // edge. With `Date.now()` the edge crossed the seed and moved with the day: a run could leave between the two
    // reads below, and the window held fewer runs every day.
    const o = { now: NOW + DAY, usdToEur: 0.9, tz: "Europe/Madrid" };
    // As on his server: the kept activity is up to date (every one of Boni's own records asks for it, and the volume
    // was written in SQL, past the store). Without this the first read below also counted the year's activity into
    // its sums, 120 MB that are not the runs', and the test passed only after another of this file had asked for
    // them (task 203).
    store.audit.activitySince(0, 0, 0);
    // «Ejecuciones» made whole, as on the first open after the server starts: every run of the window read.
    const made = (s: UserStore, now: number) => {
      settle();
      const c0 = cpu();
      const b0 = readBytes();
      const rows = systemCollections(s, { ...o, now }).rows(SYS_RUNS);
      return { cpu: cpu() - c0, bytes: readBytes() - b0, rows };
    };
    const first = made(store, o.now);
    expect(first.rows.length).toBeGreaterThan(10_000);
    // Made whole, it reads the runs but never their plans: the plan is the row's last column (A-47).
    const raw = new DatabaseSync(join(dir, "users", "1.db"), { readOnly: true });
    const plans = (raw.prepare("SELECT sum(length(plan)) AS n FROM runs").get() as { n: number }).n;
    raw.close();
    console.log(
      `«Ejecuciones» made whole: ${(first.bytes / 1e6).toFixed(1)} MB read, the plans are ${(plans / 1e6).toFixed(1)} MB`,
    );
    if (Number.isFinite(first.bytes)) expect(first.bytes).toBeLessThan(plans / 5);
    // A run comes in, as Boni's flows record one every few minutes on his server.
    const read: number[] = [];
    const since = store.journal.runsSince;
    store.journal.runsSince = (mark, ids) => {
      const got = since(mark, ids);
      read.push(got.runs.length);
      return got;
    };
    try {
      store.journal.startRun({
        id: "run_nuevo",
        turn: null,
        origin: "background",
        device: null,
        started: o.now + 1000,
        input: null,
      });
      store.journal.finishRun("run_nuevo", "done", { steps: [] }, o.now + 2000);
      const again = made(store, o.now + 3000);
      console.log(
        `Boni's «Ejecuciones» with his volume (${first.rows.length} runs): made whole ${first.cpu.toFixed(0)} ms of CPU; after a new run ${again.cpu.toFixed(0)} ms`,
      );
      // Only the new run was read (and the one that finished last before it, read again by design: `runsSince`), and
      // the rows are those of reading everything (another connection, nothing kept).
      expect(read.length).toBe(1);
      expect(read[0]).toBeLessThanOrEqual(2);
      expect(again.rows.length).toBe(first.rows.length + 1);
      const fresh = openUserStore(join(dir, "users", "1.db"));
      try {
        expect(again.rows).toEqual(made(fresh, o.now + 3000).rows);
      } finally {
        fresh.close();
      }
      under(again.cpu, Math.max(20, first.cpu / 4), "cpu", "«Ejecuciones» after a new run");
    } finally {
      store.journal.runsSince = since;
      store.close();
    }
  });
});

/**
 * Task 173 (A-49): the reads that held the owner's server seconds, each with texts the size of his (mails of tens of KB,
 * calendar notes, money movements; invented). A record's text is never read where its values are enough, and a long
 * text cannot slow a read of the values next to it: SQLite reads a row's columns in order and walks a long value's
 * overflow pages to reach a column after it, so the texts (`entities.body`, `facts.value`) are the rows' last columns. What is left of a long row in its page (SQLite keeps up to about 4 KB of it there) is still read: a read of
 * the values costs at most that much per record, whatever its text's length.
 */
const MAILS = 1000;
const TASKS = 1000;
/**
 * The most a read of a record's values may cost: what is left of a long row in its page (at most 4,061 bytes on a page
 * of 4 KB) with its values and its labels. A read that touched the text would cost the text's length (here 8 to 48
 * KB a mail).
 */
const PER_RECORD = 5_000;
const MOVES = 2000;
const CATS = 20;
/** A mail's text: 8 to 48 KB, as an HTML mail is; a calendar note's, 1 to 20 KB; a movement's, a few lines. */
const MAIL_TEXT = (i: string) => `8000 + (${i} * 7919) % 40000`;
const TASK_TEXT = (i: string) => `1000 + (${i} * 7919) % 19000`;
const TYPES_173: TypeSpec[] = [
  { key: "correo", name: "Correos", folder: "correo/", fields: { de: "text", fecha: "date" } },
  {
    key: "tarea",
    name: "Tareas",
    folder: "agenda/tareas/",
    calendar: calendarDef("tarea", "Tareas", "agenda/tareas"),
    fields: { correo: { type: "relation", to: "correo" } },
  },
  {
    key: "categoria",
    name: "Categorías",
    folder: "finanzas/categorias/",
    fields: { tipo: { type: "select", options: ["gasto", "ingreso"] } },
  },
  {
    key: "movimiento",
    name: "Movimiento",
    folder: "finanzas/movimientos/",
    fields: { date: "date", amount: "number", category: { type: "relation", to: "categoria" } },
  },
];
const NOTES_173: Record<string, string> = {
  "correo/c.md":
    "---\nde: ejemplo.ana@example.com\nfecha: 2026-05-01\n---\n\n# Correo de ejemplo\n\nfactura de ejemplo\n",
  "agenda/tareas/t.md": "---\ndate: 2026-05-01\ncompleted: false\n---\n\n# Tarea de ejemplo\n",
  "finanzas/categorias/c.md": "---\nnombre: comida\ntipo: gasto\n---\n\n# comida\n",
  "finanzas/movimientos/m.md":
    '---\ndate: 2026-05-01\namount: -12.5\ncategory: "[[c]]"\n---\n\n# Movimiento de ejemplo\n',
};

/**
 * The collections above, each record made once by the store and copied in SQL to his size (a record at a time
 * through the store would take the test's minute): its values, its labels, its entry in the search, and for each
 * mail the run of Boni that saved it, whose change holds the mail's text.
 */
function grow(store: UserStore, path: string) {
  const ids = seed(store, TYPES_173, NOTES_173);
  const types = store.schema().types;
  const field = (t: string, key: string) =>
    (types[t]?.fields.find((f) => f.key === key)?.id ?? "") as string;
  const sql = new DatabaseSync(path);
  const labels = sql.prepare(
    `INSERT INTO prov (entity, field, label, change)
       SELECT x.id, p.field, p.label, p.change FROM entities x, prov p
       WHERE x.id LIKE ? || '%' AND p.entity = ?`,
  );
  /**
   * `n` copies of a seeded record as `prefix000001…`, each with the values `set` gives (a field's key and an SQL
   * expression of `i`, the copy's number) and the text `text` (an SQL expression of `i`). The expressions are this
   * file's constants, written into the statement.
   */
  const made = (o: {
    n: number;
    prefix: string;
    type: string;
    seedPath: string;
    set: [string, string][];
    text: string;
  }) => {
    const seedId = ids.get(o.seedPath) as string;
    const t = types[o.type] as TypeDef;
    const set = o.set
      .map(([key, x]) => `'$.${key === "title" ? t.titleField : field(o.type, key)}', ${x}`)
      .join(", ");
    sql.exec("BEGIN");
    sql
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
         INSERT INTO entities (id, type, created, updated, version, vals, body)
           SELECT ? || printf('%06d', i), e.type, e.created + i, e.updated + i, 1, json_set(e.vals, ${set}),
             ${o.text}
           FROM n, entities e WHERE e.id = ?`,
      )
      .run(o.n, o.prefix, seedId);
    labels.run(o.prefix, seedId);
    sql.exec("COMMIT");
  };
  /** A text of `len` characters (an SQL expression of `i`) that starts with «factura». */
  const words = (len: string) =>
    `'factura ' || substr(replace(printf('%.' || ((${len}) / 8 + 1) || 'c', 'x'), 'x', 'palabra '), 1, ${len})`;
  const day = "date('2026-01-01', '+' || (i % 365) || ' days')";
  made({
    n: MAILS,
    prefix: "e_01m8correo",
    type: "t_correo",
    seedPath: "correo/c.md",
    set: [
      ["title", "'Correo de ejemplo ' || i"],
      ["fecha", day],
    ],
    text: words(MAIL_TEXT("i")),
  });
  made({
    n: TASKS,
    prefix: "e_01m8tarea",
    type: "t_tarea",
    seedPath: "agenda/tareas/t.md",
    set: [
      ["title", "'Tarea de ejemplo ' || i"],
      ["date", day],
    ],
    text: words(TASK_TEXT("i")),
  });
  made({
    n: CATS,
    prefix: "e_01m8categoria",
    type: "t_categoria",
    seedPath: "finanzas/categorias/c.md",
    set: [
      ["title", "'categoría ' || i"],
      ["nombre", "'categoría ' || i"],
    ],
    text: "'Una categoría de ejemplo.'",
  });
  // Each movement in one of the categories.
  made({
    n: MOVES,
    prefix: "e_01m8movimiento",
    type: "t_movimiento",
    seedPath: "finanzas/movimientos/m.md",
    set: [
      ["title", "'Movimiento ' || i"],
      ["date", day],
      ["category", `'e_01m8categoria' || printf('%06d', i % ${CATS} + 1)`],
      ["amount", "-(i % 90) - 0.5"],
    ],
    text: "'Pagado con la tarjeta de ejemplo.'",
  });
  // The mails in the search, and each saved by a run of Boni's (its change holds the mail whole).
  sql.exec(`BEGIN;
    INSERT INTO entities_fts (entity, title, text)
      SELECT id, json_extract(vals, '$.' || '${(types.t_correo as TypeDef).titleField}'), body
      FROM entities WHERE id LIKE 'e_01m8correo%';
    INSERT INTO fts_rows (entity, rid)
      SELECT entity, rowid FROM entities_fts WHERE entity LIKE 'e_01m8correo%';
    INSERT INTO ops (at, actor, device, run, by, kind, target, hash)
      SELECT ${NOW} - 1000 * rowid, 'agent', NULL, 'run_correo_' || id, 'agent', 'create', id, 'h'
      FROM entities WHERE id LIKE 'e_01m8correo%';
    INSERT INTO changes (seq, version, digest, hash)
      SELECT seq, 1, 'd', 'h' FROM ops WHERE run LIKE 'run_correo_%';
    INSERT INTO facts (record, field, change, kind, value)
      SELECT e.id, '$body', o.seq, 2, printf('%.16c', '0') || e.body
      FROM ops o JOIN entities e ON e.id = o.target WHERE o.run LIKE 'run_correo_%';
    INSERT INTO facts (record, field, change, kind, value)
      SELECT e.id, v.key, o.seq, 1, json_quote(v.value)
      FROM ops o JOIN entities e ON e.id = o.target, json_each(e.vals) v WHERE o.run LIKE 'run_correo_%';
    COMMIT;`);
  sql.close();
}

/** What `f` read from files and the CPU it took, on a connection of its own (its cache cold, as after a while). */
async function cold<T>(
  path: string,
  f: (s: UserStore) => T | Promise<T>,
): Promise<{ value: T; bytes: number; cpu: number }> {
  const s = openUserStore(path);
  try {
    const b0 = readBytes();
    const c0 = cpu();
    const value = await f(s);
    return { value, bytes: readBytes() - b0, cpu: cpu() - c0 };
  } finally {
    s.close();
  }
}

/** A collection's texts, in bytes. */
function textsOf(path: string, like: string): number {
  const sql = new DatabaseSync(path, { readOnly: true });
  try {
    return Number(
      (
        sql
          .prepare("SELECT coalesce(sum(length(body)), 0) AS n FROM entities WHERE id LIKE ?")
          .get(`${like}%`) as { n: number }
      ).n,
    );
  } finally {
    sql.close();
  }
}

const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

describe("the reads that held his server seconds, with texts the size of his (task 173, A-49)", () => {
  let path = "";
  let mails = 0;
  let tasks = 0;
  beforeAll(() => {
    path = join(dir, "users", "1.db");
    grow(host.store(1), path);
    mails = textsOf(path, "e_01m8correo");
    tasks = textsOf(path, "e_01m8tarea");
    console.log(`texts: the mails ${mb(mails)}, the calendar's notes ${mb(tasks)}`);
  }, 120_000);

  const who = {
    actor: "user" as const,
    device: "portatil-ejemplo",
    zone: "Europe/Madrid",
    own: label("imported", "public", [{ kind: "vault", id: "seed" }]),
  };

  it("an automation's search of the mail reads the mails' values, never their texts", async () => {
    const got = await cold(path, (s) =>
      storeCollections(s, who).find({
        collection: "correo",
        where: [],
        sort: [{ field: "fecha", direction: "desc" }],
        limit: 20,
        related: false,
      }),
    );
    console.log(
      `an automation's search of ${MAILS} mails: ${mb(got.bytes)} read, ${got.cpu.toFixed(0)} ms of CPU`,
    );
    expect(got.value).toHaveLength(20);
    if (Number.isFinite(got.bytes)) expect(got.bytes).toBeLessThan(PER_RECORD * (MAILS + 1));
  }, 120_000);

  it("saving a mail reads what its fields may be filled with, never the texts of the records they point to", async () => {
    const got = await cold(path, (s) => {
      const targets = new TargetMemo().targetsFor(s, ["t_tarea", "t_correo"]);
      return { targets };
    });
    console.log(
      `what a saved mail may fill, over ${MAILS} mails: ${mb(got.bytes)} read, ${got.cpu.toFixed(0)} ms of CPU`,
    );
    expect(got.value.targets.length).toBe(2);
    // The tasks once (their examples) and the mails twice (theirs, and what a task's «correo» may point to).
    if (Number.isFinite(got.bytes))
      expect(got.bytes).toBeLessThan(PER_RECORD * (TASKS + 1 + 2 * (MAILS + 1)));
  }, 120_000);

  it("«Qué ve la IA» counts each collection by its index", async () => {
    const all = mails + tasks;
    const b0 = readBytes();
    const got = await visibility();
    const bytes = readBytes() - b0;
    console.log(`«Qué ve la IA»: ${mb(bytes)} read, ${got.cpuMs.toFixed(0)} ms of CPU`);
    expect(got.body.types.find((x) => x.id === "t_correo")?.count).toBe(MAILS + 1);
    if (Number.isFinite(bytes)) expect(bytes).toBeLessThan(all / 5);
  }, 120_000);

  it("a money chart reads each category once and no movement's text", async () => {
    let gets = 0;
    const got = await cold(path, (s) => {
      const counted = new Proxy(s, {
        get(target, key, receiver) {
          if (key === "get") gets++;
          return Reflect.get(target, key, receiver);
        },
      });
      return new StoreMoney(counted).movements();
    });
    console.log(
      `a money chart over ${MOVES} movements: ${gets} records read one by one, ${mb(got.bytes)} read, ${got.cpu.toFixed(0)} ms of CPU`,
    );
    expect(got.value.length).toBeGreaterThan(MOVES / 2);
    expect(gets).toBeLessThanOrEqual(CATS + 1);
    if (Number.isFinite(got.bytes)) expect(got.bytes).toBeLessThan(PER_RECORD * (MOVES + CATS + 1));
  }, 120_000);

  it("the Bandeja's calendar reads each entry's values, never its note", async () => {
    const got = await cold(path, (s) => inboxContext(s, { now: NOW }).calendar());
    console.log(
      `the Bandeja's calendar over ${TASKS} entries: ${mb(got.bytes)} read, ${got.cpu.toFixed(0)} ms of CPU`,
    );
    expect([...got.value.values()].flat().length).toBeGreaterThan(TASKS / 2);
    if (Number.isFinite(got.bytes)) expect(got.bytes).toBeLessThan(PER_RECORD * (TASKS + 1));
  }, 120_000);

  it("the search finds by the index and reads the values of what it shows", async () => {
    const b0 = readBytes();
    const got = await asked<{ rows: unknown[] }>("/api/data/search?q=factura");
    const bytes = readBytes() - b0;
    console.log(
      `a search that every mail matches: ${mb(bytes)} read, ${got.cpuMs.toFixed(0)} ms of CPU`,
    );
    expect(got.body.rows.length).toBeGreaterThan(0);
    if (Number.isFinite(bytes)) expect(bytes).toBeLessThan(PER_RECORD * (MAILS + 1));
  }, 120_000);

  it("«Ejecuciones» asks each run's changes without reading the texts they hold", async () => {
    const got = await cold(path, (s) => {
      let n = 0;
      for (let i = 1; i <= MAILS; i++)
        n += s.runOps(`run_correo_e_01m8correo${String(i).padStart(6, "0")}`).length;
      return n;
    });
    console.log(
      `the changes of ${MAILS} runs that saved a mail: ${mb(got.bytes)} read, ${got.cpu.toFixed(0)} ms of CPU`,
    );
    expect(got.value).toBe(MAILS);
    if (Number.isFinite(got.bytes)) expect(got.bytes).toBeLessThan(mails / 5);
  }, 120_000);

  it("the map of Boni and the diagnosis read the runs' gists, never their plans", async () => {
    const raw = new DatabaseSync(path, { readOnly: true });
    const plans = (raw.prepare("SELECT sum(length(plan)) AS n FROM runs").get() as { n: number }).n;
    raw.close();
    const opts = { now: NOW, days: 365, tz: "Europe/Madrid", mailType: null, mailAccount: null };
    const map = await cold(path, (s) => {
      // The first map after the server starts reads what Boni keeps (the year's runs and activity) once.
      const b0 = readBytes();
      flowMap(s, opts);
      const first = readBytes() - b0;
      s.journal.startRun({
        id: "run_mapa_173",
        turn: null,
        origin: "background",
        device: null,
        started: NOW + 1_000,
      });
      s.journal.finishRun("run_mapa_173", "done", { steps: [] }, NOW + 2_000);
      const b1 = readBytes();
      const view = flowMap(s, { ...opts, now: NOW + 3_000 });
      return { first, again: readBytes() - b1, view };
    });
    console.log(
      `the map of a year: ${mb(map.value.first)} read the first time, ${mb(map.value.again)} after one more run; the plans are ${mb(plans)}; ${map.cpu.toFixed(0)} ms of CPU`,
    );
    expect(map.value.view.nodes.length).toBeGreaterThan(0);
    if (Number.isFinite(map.bytes)) {
      expect(map.value.first).toBeLessThan(plans / 3);
      expect(map.value.again).toBeLessThan(plans / 20);
    }
    let whole = 0;
    const diag = await cold(path, (s) => {
      const runsIn = s.journal.runsIn;
      s.journal.runsIn = (from, to) => {
        whole++;
        return runsIn(from, to);
      };
      return diagnose(s, { now: NOW, tz: "Europe/Madrid", usdToEur: 0.9 });
    });
    console.log(`the diagnosis: ${mb(diag.bytes)} read, ${diag.cpu.toFixed(0)} ms of CPU`);
    expect(diag.value.length).toBeGreaterThan(5);
    expect(whole).toBe(0);
  }, 120_000);

  it("after a model call, Boni's «Llamadas» read that call, never the year of calls again", async () => {
    const store = openUserStore(path);
    const o = { now: NOW, usdToEur: 0.9, tz: "Europe/Madrid" };
    try {
      const first = systemCollections(store, o).rows(SYS_CALLS);
      expect(first.length).toBeGreaterThan(1000);
      let whole = 0;
      const after: number[] = [];
      const j = store.journal;
      const callsIn = j.modelCallsIn;
      const callsAfter = j.modelCallsAfter;
      j.modelCallsIn = (from, to) => {
        whole++;
        return callsIn(from, to);
      };
      j.modelCallsAfter = (n) => {
        const got = callsAfter(n);
        after.push(got.length);
        return got;
      };
      j.modelCall({
        run: "run_nuevo_173",
        role: "reader",
        provider: "fake",
        model: "m-ejemplo",
        promptHash: "h",
        request: { texto: "ejemplo" },
        response: { ok: true },
        usage: { input_tokens: 10, output_tokens: 2 },
        at: NOW - 1000,
      });
      const again = systemCollections(store, o).rows(SYS_CALLS);
      expect(whole).toBe(0);
      expect(after).toEqual([1]);
      expect(again.length).toBe(first.length + 1);
      const fresh = openUserStore(path);
      try {
        expect(again).toEqual(systemCollections(fresh, o).rows(SYS_CALLS));
      } finally {
        fresh.close();
      }
    } finally {
      store.close();
    }
  }, 120_000);

  it("finds what each of these reads by an index: no table that grows with use is read whole", async () => {
    const plans = await statementsOf(async () => {
      const s = host.store(1);
      await storeCollections(s, who).find({
        collection: "correo",
        where: [],
        sort: [],
        limit: 20,
        related: false,
      });
      new TargetMemo().targetsFor(s, ["t_tarea", "t_correo"]);
      new StoreMoney(s).movements();
      inboxContext(s, { now: NOW }).calendar();
      s.runOps("run_correo_e_01m8correo000001");
      flowMap(s, { now: NOW, days: 365, tz: "Europe/Madrid", mailType: null, mailAccount: null });
      await visibility();
      await asked("/api/data/search?q=factura");
    });
    const tables = [...GROWING, "entities"];
    const whole = [...plans].filter(([sql, plan]) =>
      namesOf(sql, tables).some((g) => new RegExp(`\\bSCAN ${g}\\b`).test(plan)),
    );
    expect(plans.size).toBeGreaterThan(10);
    expect(whole.map(([s, plan]) => `${s}\n  → ${plan}`)).toEqual([]);
  }, 120_000);
});
