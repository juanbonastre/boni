// What a tab that is behind may write (task 211, problems 10 and 22): something in the trash is answered apart from
// something that never was, a field changed since it was read is not written over, and what changed is asked by itself.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { changedRows } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";

const PASSWORD = "una contraseña larga de ejemplo";
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";
let bearer = "";

const L = label("user", "personal", [{ kind: "user-edit", id: "test" }]);

interface Answer {
  error?: string;
  fields?: string[];
  row?: { id: string; values: Record<string, unknown>; updated: number };
  page?: { id: string; title: string };
  rows?: { id: string }[];
  version?: number;
  full?: boolean;
  types?: Record<
    string,
    { rows: { id: string; values: Record<string, unknown> }[]; gone: string[] }
  >;
}

async function call(method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${bearer}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: (await r.json()) as Answer };
}
const newRow = async (values: Record<string, unknown>) =>
  (await call("POST", "data/types/t_tarea/rows", { values })).body.row?.id as string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-stale-"));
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
  http.keepAliveTimeout = 120_000;
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  host.store(1).applySchema(
    {
      op: "create_type",
      type: {
        id: "t_tarea",
        key: "tarea",
        name: "Tareas",
        titleField: "f_titulo",
        sensitivity: "personal",
        schemaVersion: 1,
        label: L,
        fields: [
          { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: L },
          { id: "f_minutos", key: "minutos", name: "Minutos", type: "number", label: L },
        ],
      },
    },
    { actor: "user" },
  );
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ana", password: PASSWORD, device: "portatil-ejemplo" }),
  });
  bearer = ((await r.json()) as { token: string }).token;
}, 120_000);

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("a tab that is behind (task 211)", () => {
  it("problem 10 · a write to a page or a row in the trash answers 410 «deleted», and goes once restored", async () => {
    const page = (await call("POST", "pages", { title: "Acta" })).body.page?.id as string;
    const row = await newRow({ f_titulo: "Revisar" });
    for (const [path, body] of [
      [`pages/${page}`, { title: "Acta final" }],
      [`data/rows/${row}`, { values: { f_titulo: "Revisar ya" } }],
    ] as const) {
      expect((await call("DELETE", path)).status).toBe(200);
      expect(await call("PUT", path, body)).toEqual({ status: 410, body: { error: "deleted" } });
      expect((await call("POST", `${path}/restore`, {})).status).toBe(200);
      expect((await call("PUT", path, body)).status).toBe(200);
    }
    // What never was is still a 404.
    expect((await call("PUT", "pages/e_nada", { title: "x" })).status).toBe(404);
    expect((await call("PUT", "data/rows/e_nada", { values: {} })).status).toBe(404);
  });

  it("problem 22 · a cell changed since it was read is not written over: 409 «changed», with the row as it is", async () => {
    const id = await newRow({ f_titulo: "Llamar", f_minutos: 5 });
    const put = (values: object, was?: object) =>
      call("PUT", `data/rows/${id}`, { values, ...(was ? { was } : {}) });
    // The other tab, which started from what there is.
    expect((await put({ f_titulo: "Llamar A" }, { f_titulo: ["Llamar"] })).status).toBe(200);
    const stale = await put(
      { f_titulo: "Llamar B", f_minutos: 9 },
      { f_titulo: ["Llamar"], f_minutos: [5] },
    );
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      error: "changed",
      fields: ["f_titulo"],
      row: { id, values: { f_titulo: "Llamar A", f_minutos: 5 } },
    });
    // Another cell of the row is not affected, and an empty one is said as null.
    expect((await put({ f_minutos: 9 }, { f_minutos: [5] })).status).toBe(200);
    expect((await put({ f_minutos: null }, { f_minutos: [9] })).status).toBe(200);
    expect((await put({ f_minutos: 3 }, { f_minutos: [null] })).status).toBe(200);
    // Any value it knows of will do (its own writes sent again), and so does what is there already.
    expect((await put({ f_titulo: "C" }, { f_titulo: ["Llamar", " Llamar A "] })).status).toBe(200);
    expect((await put({ f_titulo: "C" }, { f_titulo: ["Llamar"] })).status).toBe(200);
    // An app from before says nothing of it, and writes as before.
    expect((await put({ f_titulo: "D" })).status).toBe(200);
  });

  it("problem 22 · what changed in a collection since it was read is asked by itself", async () => {
    const a = await newRow({ f_titulo: "Uno" });
    const b = await newRow({ f_titulo: "Dos" });
    const { version } = (await call("GET", "data/types/t_tarea/rows")).body;
    const since = (v?: number) => call("GET", `data/changes?since=${v}&types=t_tarea`);
    expect((await since(version)).body).toEqual({
      version,
      names: 0,
      types: {},
      looks: expect.any(String),
    });
    await call("PUT", `data/rows/${a}`, { values: { f_titulo: "Uno A" } });
    await call("DELETE", `data/rows/${b}`);
    // A page made meanwhile is none of the collection's.
    await call("POST", "pages", { title: "Otra" });
    const got = (await since(version)).body;
    expect(got.types?.t_tarea?.rows.map((r) => [r.id, r.values.f_titulo])).toEqual([[a, "Uno A"]]);
    expect(got.types?.t_tarea?.gone).toEqual([b]);
    expect((await since(got.version)).body.types).toEqual({});
    // A column added: the app reads the collection again.
    host.store(1).applySchema(
      {
        op: "add_field",
        type: "t_tarea",
        field: { id: "f_nota", key: "nota", name: "Nota", type: "text", label: L },
      },
      { actor: "user" },
    );
    expect((await since(got.version)).body).toMatchObject({ full: true });
    expect((await call("GET", "data/changes?types=t_tarea")).status).toBe(400);
  });

  it("A-63 · a figure and its rows say what they were made of, and the question says what changed since, without sending it", async () => {
    await newRow({ f_titulo: "Uno", f_minutos: 5 });
    const block = {
      id: "b_n",
      type: "number",
      collection: "t_tarea",
      measure: "count",
      period: "all",
    };
    const figure = async () =>
      (await call("POST", "data/blocks", { blocks: [block] })).body as never;
    const got = figure() as Promise<{ version: number; reads: object; results: object }>;
    const { version, reads } = await got;
    expect(reads).toEqual({ b_n: ["t_tarea"] });
    expect((await call("POST", "data/blocks/rows", { block })).body).toMatchObject({
      version,
      reads: ["t_tarea"],
    });
    const since = async (v: number) => (await call("GET", `data/changes?since=${v}&types=`)).body;
    expect(await since(version)).toEqual({
      version,
      names: 0,
      types: {},
      looks: expect.any(String),
    });
    // A page made is no collection's: nothing asks again for it.
    await call("POST", "pages", { title: "Otra más" });
    const quiet = await since(version);
    expect(quiet).toMatchObject({ touched: {}, types: {} });
    await newRow({ f_titulo: "Dos" });
    const now = await since(version);
    expect(now).toMatchObject({ types: {}, touched: { t_tarea: now.version } });
    expect(now.version).toBeGreaterThan(version);
    // Asked again, it was made after that change.
    expect((await (figure() as Promise<{ version: number }>)).version).toBe(now.version);
    // One that has nothing to say still says what of, to come back when that does; or it would be asked for ever.
    const none = { ...block, measure: "sum", field: "f_nada" };
    const { body } = await call("POST", "data/blocks", { blocks: [none] });
    expect(body).toMatchObject({
      results: { b_n: { problems: [expect.anything()] } },
      reads: { b_n: ["t_tarea"] },
    });
    expect((await call("POST", "data/blocks/rows", { block: none })).body).toMatchObject({
      problems: [expect.anything()],
      reads: ["t_tarea"],
      version: now.version,
    });
  });

  it(
    "A-15 · A-63 · what changed in the 2,000 last operations, with 3,000 records, is said in little time",
    TIMED,
    async () => {
      const store = host.store(1);
      const made = Array.from({ length: 3000 }, (_, i) =>
        store.create("t_tarea", { f_titulo: { value: `Tarea ${i}`, label: L } }, { actor: "user" }),
      );
      const since = store.version();
      for (const { entity } of made.slice(0, 1990))
        store.update(entity.id, { f_minutos: { value: 7, label: L } }, { actor: "user" });
      const start = cpu();
      const got = changedRows(store, [], since);
      const ms = cpu() - start;
      expect(got).toEqual({
        version: since + 1990,
        types: {},
        touched: { t_tarea: since + 1990 },
      });
      under(ms, 300, "cpu");
    },
  );

  it("D-150 · how a collection looks is not in the version: the question says it changed with a mark of its own", async () => {
    const { version } = (await call("GET", "data/types/t_tarea/rows")).body;
    const asked = async () =>
      (await call("GET", `data/changes?since=${version}&types=`)).body as Answer & {
        looks?: string;
      };
    const before = await asked();
    const marks = [before.looks];
    for (const body of [
      { views: [{ id: "v_1", name: "Lista", layout: "list" }] },
      { widths: { f_titulo: 300 } },
      { hidden: ["f_minutos"] },
    ]) {
      expect((await call("PUT", "data/types/t_tarea/row-ui", body)).status).toBe(200);
      marks.push((await asked()).looks);
    }
    expect(new Set(marks).size).toBe(4);
    expect(await asked()).toMatchObject({ version, types: {}, looks: marks[3] });
    await call("PUT", "data/types/t_tarea/row-ui", { hidden: [] });
  });
});
