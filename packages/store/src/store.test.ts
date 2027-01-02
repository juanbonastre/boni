import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type SchemaOp, type TypeDef } from "@boni/entities";
import { clock, measure, TIMED, under } from "@boni/pace";
import { afterEach, describe, expect, it } from "vitest";
import { open, openFile, seal, sealFile, type WrappedKeys, wrappedKeyProvider } from "./keys.ts";
import { MIGRATIONS } from "./migrations.ts";
import {
  BODY,
  closedToAi,
  entityLabel,
  FILE_PART_BYTES,
  MAX_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  type OpMeta,
  openUserStore,
  restoreBackup,
  StoreError,
  type UserStore,
} from "./store.ts";

/** Invented types and data only (the repo is public). */
const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const MAIL = label("external", "personal", [{ kind: "mail", id: "m1" }]);
const VAULT = label("imported", "public", [{ kind: "vault", id: "libros/x.md" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const agent = (run: string): OpMeta => ({ actor: "agent", run });

const persona = (): TypeDef => ({
  id: "t_persona",
  key: "persona",
  name: "Persona",
  fields: [{ id: "f_nombre", key: "nombre", name: "Nombre", type: "text", label: OWNER }],
  titleField: "f_nombre",
  sensitivity: "personal",
  thirdParty: true,
  schemaVersion: 1,
  label: OWNER,
});
const libro = (): TypeDef => ({
  id: "t_libro",
  key: "libro",
  name: "Libro",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
    { id: "f_paginas", key: "paginas", name: "Páginas", type: "number", label: OWNER },
    {
      id: "f_precio",
      key: "precio",
      name: "Precio",
      type: "money",
      sensitivity: "sensitive",
      label: OWNER,
    },
    { id: "f_nota", key: "nota", name: "Nota", type: "text", label: OWNER },
    {
      id: "f_autor",
      key: "autor",
      name: "Autor",
      type: "relation",
      relation: { target: "t_persona", many: false },
      label: OWNER,
    },
  ],
  titleField: "f_titulo",
  sensitivity: "public",
  schemaVersion: 1,
  label: OWNER,
});

const dirs: string[] = [];
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function fresh(): { store: UserStore; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "boni-store-"));
  dirs.push(dir);
  const store = openUserStore(join(dir, "boni.db"));
  stores.push(store);
  store.applySchema({ op: "create_type", type: persona() }, me);
  store.applySchema({ op: "create_type", type: libro() }, me);
  return { store, dir };
}

describe("the store", () => {
  it("A-48 · records made at one instant come back in the order they were written, never their ids' order: in list, entities, findByValue and findByTitle", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-store-"));
    dirs.push(dir);
    const store = openUserStore(join(dir, "boni.db"), { now: () => Date.UTC(2026, 9, 20, 10) });
    stores.push(store);
    store.applySchema({ op: "create_type", type: persona() }, me);
    // Ids that sort the other way round from how they are written, all at the store's one instant.
    const written = ["e_zz", "e_mm", "e_yy", "e_aa", "e_xx", "e_bb"];
    for (const id of written)
      store.create("t_persona", { f_nombre: { value: "Ejemplo Uno", label: OWNER } }, me, id);
    expect(store.list("t_persona").map((s) => s.entity.id)).toEqual(written);
    expect(store.entities("t_persona").map((e) => e.id)).toEqual(written);
    expect(store.findByValue("f_nombre", "Ejemplo Uno").map((x) => x.id)).toEqual(written);
    expect(store.findByTitle("Ejemplo Uno").map((x) => x.id)).toEqual(written);
    // Changed after, they keep their place: an update rewrites the row, never moves it.
    store.update("e_zz", { f_nombre: { value: "Ejemplo Uno", label: OWNER } }, me);
    expect(store.list("t_persona").map((s) => s.entity.id)).toEqual(written);
  });

  it("a record is never made over another with its id, not even over one in the trash", () => {
    const { store } = fresh();
    const make = (name: string) =>
      store.create("t_persona", { f_nombre: { value: name, label: OWNER } }, me, "e_uno");
    make("Ejemplo Uno");
    expect(() => make("Otra persona")).toThrow(expect.objectContaining({ code: "conflict" }));
    expect(store.get("e_uno")?.entity.values.f_nombre).toBe("Ejemplo Uno");
    store.remove("e_uno", me);
    expect(() => make("Otra persona")).toThrow(expect.objectContaining({ code: "conflict" }));
    expect(store.get("e_uno")?.entity).toMatchObject({ values: { f_nombre: "Ejemplo Uno" } });
  });

  it("lists runs by their start period and invalidates readers when one starts or finishes", () => {
    const { store } = fresh();
    expect(store.journal.lastRun()).toBe(0);
    store.journal.startRun({ id: "r1", turn: null, origin: "user", device: "p", started: 100 });
    const started = store.journal.lastRun();
    store.journal.startRun({ id: "r2", turn: null, origin: "user", device: "p", started: 200 });
    store.journal.finishRun("r1", "done", null, 300);
    expect(store.journal.lastRun()).not.toBe(started);
    expect(store.journal.runsIn(100, 200).map((r) => r.id)).toEqual(["r1"]);
    expect(store.journal.runsIn(0, 400).map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(store.journal.run("r1")).toMatchObject({ status: "done", finished: 300 });
  });

  it("gives the runs that started or finished since a mark, and those still going (task 168, A-47; their plans: storageVolume.test.ts)", () => {
    const { store } = fresh();
    const j = store.journal;
    const ids = (m: { rowid: number; finished: number }) => {
      const got = j.runsSince(m);
      return { ids: got.runs.map((r) => r.id), mark: got.mark };
    };
    j.startRun({ id: "r1", turn: null, origin: "user", device: "p", started: 100 });
    j.startRun({ id: "r2", turn: null, origin: "user", device: "p", started: 200 });
    j.finishRun("r1", "done", { steps: [] }, 300);
    const all = ids({ rowid: 0, finished: 0 });
    expect(all.ids).toEqual(["r1", "r2"]);
    expect(all.mark).toEqual({ rowid: 2, finished: 300 });
    // Nothing new: the one still going, and the last to finish (at the mark's own instant, read again on purpose).
    expect(ids(all.mark).ids).toEqual(["r1", "r2"]);
    // A new run, and the one going finishes: both (and the one at the mark's instant), never one finished before it.
    j.startRun({ id: "r3", turn: null, origin: "user", device: "p", started: 400 });
    j.finishRun("r3", "done", null, 450);
    j.finishRun("r2", "stopped", null, 500);
    const next = ids(all.mark);
    expect(next.ids).toEqual(["r1", "r2", "r3"]);
    expect(next.mark).toEqual({ rowid: 3, finished: 500 });
    expect(j.runsSince(next.mark).runs.map((r) => r.status)).toEqual(["stopped"]);
    // Asked by id too (a run kept going, read again whatever its finish), and each with its plan's gist, never the plan.
    expect(j.runsSince(next.mark, ["r1"]).runs.map((r) => r.id)).toEqual(["r1", "r2"]);
    j.startRun({ id: "r4", turn: null, origin: "background", device: null, started: 600 });
    j.setPlan("r4", { steps: [{ tool: "entities.get", args: { id: { lit: "e_correo" } } }] });
    expect(j.runsSince(next.mark).runs.find((r) => r.id === "r4")?.gist).toEqual({
      reader: null,
      creates: false,
      mail: "e_correo",
    });
    j.finishRun("r4", "done", { steps: [{ reader: "correo" }, { tool: "entities.create" }] }, 700);
    const r4 = j.runsSince(next.mark).runs.find((r) => r.id === "r4");
    expect(r4?.gist).toEqual({ reader: "correo", creates: true, mail: null });
    expect(r4).not.toHaveProperty("plan");
  });

  it("remakes the runs with their plan last, keeping each run, its place and its plan, its gist made (task 168, A-47)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-store-"));
    dirs.push(dir);
    const db = new DatabaseSync(join(dir, "old.db"));
    for (const m of MIGRATIONS.slice(0, 36)) typeof m === "string" ? db.exec(m) : m(db);
    db.exec("PRAGMA user_version = 36");
    const add = db.prepare(
      "INSERT INTO runs (id, turn, origin, device, status, plan, started, finished, input) VALUES (?, NULL, ?, NULL, 'done', ?, ?, ?, ?)",
    );
    const plan = {
      steps: [{ reader: "correo", tool: "entities.get", args: { id: { lit: "e_correo" } } }],
    };
    add.run("a", "background", JSON.stringify(plan), 100, 150, null);
    add.run("b", "user", null, 200, null, null);
    add.run(
      "c",
      "background",
      JSON.stringify({ steps: [{ tool: "entities.create" }] }),
      300,
      350,
      "e_otro",
    );
    db.exec("DELETE FROM runs WHERE id = 'b'");
    db.close();
    const s = openUserStore(join(dir, "old.db"));
    stores.push(s);
    const got = s.journal.runsSince({ rowid: 0, finished: 0 });
    expect(got.mark).toEqual({ rowid: 3, finished: 350 });
    expect(got.runs.map((r) => [r.id, r.gist])).toEqual([
      ["a", { reader: "correo", creates: false, mail: "e_correo" }],
      ["c", { reader: null, creates: true, mail: null }],
    ]);
    expect(s.journal.run("a")?.plan).toEqual(plan);
    expect(s.journal.lastRun()).toBe(3 + 350);
    const raw = new DatabaseSync(join(dir, "old.db"));
    try {
      const names = (raw.prepare("PRAGMA table_info(runs)").all() as { name: string }[]).map(
        (c) => c.name,
      );
      expect(names.at(-1)).toBe("plan");
      const indexes = (raw.prepare("PRAGMA index_list(runs)").all() as { name: string }[]).map(
        (i) => i.name,
      );
      expect(indexes).toEqual(
        expect.arrayContaining(["runs_flow", "runs_started", "runs_finished"]),
      );
    } finally {
      raw.close();
    }
  });

  /** The migration that remakes them, by the table it makes. */
  const REMAKE = MIGRATIONS.findLastIndex((m) => String(m).includes("ops_lean"));
  it("A-49 · remakes the records and their history with the long values last, keeping every row, its place and the log's counter (task 173)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-store-"));
    dirs.push(dir);
    const db = new DatabaseSync(join(dir, "old.db"));
    const before = REMAKE;
    for (const m of MIGRATIONS.slice(0, before)) typeof m === "string" ? db.exec(m) : m(db);
    db.exec(`PRAGMA user_version = ${before}`);
    const put = db.prepare(
      "INSERT INTO entities (id, type, vals, body, created, updated, version, deleted) VALUES (?, 't_persona', ?, ?, 1, 2, 1, ?)",
    );
    put.run("e_b", JSON.stringify({ f_nombre: "Ejemplo B" }), "x".repeat(9000), null);
    put.run("e_gone", JSON.stringify({ f_nombre: "Ejemplo C" }), null, null);
    put.run("e_a", JSON.stringify({ f_nombre: "Ejemplo A" }), null, 5);
    db.exec("DELETE FROM entities WHERE id = 'e_gone'");
    const op = db.prepare(
      "INSERT INTO ops (at, actor, device, by, kind, target, before, after, hash, undoes) VALUES (?, 'user', 'p', 'user:p', 'update', 'e_b', ?, ?, 'h', ?)",
    );
    // The values as the store keeps them (JSON), long ones past a page.
    const v = (x: string) => JSON.stringify({ f_nombre: x });
    op.run(10, v("y".repeat(9000)), v("z".repeat(9000)), null);
    op.run(20, null, v("a"), 1);
    op.run(30, null, v("b"), null);
    db.exec("DELETE FROM ops WHERE seq = 3");
    const rows = (sql: DatabaseSync) => ({
      entities: sql.prepare("SELECT rowid, * FROM entities ORDER BY rowid").all(),
      ops: sql.prepare("SELECT * FROM ops ORDER BY seq").all(),
    });
    const was = rows(db);
    db.close();
    const s = openUserStore(join(dir, "old.db"));
    stores.push(s);
    // Every row as it was, in its place (A-48 orders by rowid); the counter goes on after the op deleted (3).
    s.applySchema({ op: "create_type", type: persona() }, me);
    expect(s.log().at(-1)?.seq).toBe(4);
    const raw = new DatabaseSync(join(dir, "old.db"));
    try {
      const now = rows(raw);
      const byName = (r: object) => Object.fromEntries(Object.entries(r).sort());
      expect(now.entities.map(byName)).toEqual(was.entities.map(byName));
      expect(now.ops.slice(0, 2).map(byName)).toEqual(was.ops.map(byName));
      const columns = (t: string) =>
        (raw.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
      expect(columns("entities").at(-1)).toBe("body");
      expect(columns("ops").slice(-2)).toEqual(["before", "after"]);
      const indexes = (t: string) =>
        (raw.prepare(`PRAGMA index_list(${t})`).all() as { name: string }[]).map((i) => i.name);
      expect(indexes("entities")).toContain("entities_type");
      expect(indexes("ops")).toEqual(
        expect.arrayContaining(["ops_run", "ops_target", "ops_undoes", "ops_at"]),
      );
      expect(indexes("proposals")).toContain("proposals_decided");
      // A period's runs and their ids from the index alone (Boni's map, the notices its runs gave).
      const ids = (
        raw
          .prepare(
            "EXPLAIN QUERY PLAN SELECT id FROM runs WHERE started >= ? AND started < ? AND origin != 'test'",
          )
          .all(0, 1) as { detail: string }[]
      ).map((r) => r.detail);
      expect(ids.join("; ")).toMatch(/USING COVERING INDEX runs_started/);
      // A type's records in the order written, from the index alone: no sort of its rows.
      const plan = (
        raw
          .prepare(
            "EXPLAIN QUERY PLAN SELECT id FROM entities WHERE type = ? AND deleted IS NULL ORDER BY created, rowid",
          )
          .all("t_persona") as { detail: string }[]
      ).map((r) => r.detail);
      expect(plan.join("; ")).toMatch(/USING INDEX entities_type/);
      expect(plan.join("; ")).not.toMatch(/TEMP B-TREE/);
      // And counted from the index alone, no row read («Qué ve la IA»).
      const count = (
        raw
          .prepare(
            "EXPLAIN QUERY PLAN SELECT COUNT(*) AS n FROM entities WHERE type = ? AND deleted IS NULL",
          )
          .all("t_persona") as { detail: string }[]
      ).map((r) => r.detail);
      expect(count.join("; ")).toMatch(/USING COVERING INDEX entities_type/);
    } finally {
      raw.close();
    }
    // Replayed over itself (a test rewinds the version), it changes nothing.
    const again = new DatabaseSync(join(dir, "old.db"));
    try {
      const once = rows(again);
      (MIGRATIONS[REMAKE] as (d: DatabaseSync) => void)(again);
      expect(rows(again)).toEqual(once);
    } finally {
      again.close();
    }
  });

  it("A-49 · gives a record's values without its text when asked, and the text when not (task 173)", () => {
    const { store } = fresh();
    const e = store.create("t_persona", { f_nombre: { value: "Ana Ejemplo", label: OWNER } }, me);
    store.update(
      e.entity.id,
      { [BODY]: { value: "Una nota larga de ejemplo.", label: OWNER } },
      me,
    );
    const id = e.entity.id;
    expect(store.get(id)?.entity.body).toBe("Una nota larga de ejemplo.");
    const lean = store.get(id, { body: false });
    expect(lean?.entity.body).toBeUndefined();
    expect(lean?.entity.values).toEqual(store.get(id)?.entity.values);
    expect(lean?.labels).toEqual(store.get(id)?.labels);
    expect(store.list("t_persona", { body: false })[0]?.entity.body).toBeUndefined();
    expect(store.list("t_persona")[0]?.entity.body).toBe("Una nota larga de ejemplo.");
    expect(store.entities("t_persona", { body: false })[0]?.body).toBeUndefined();
    expect(store.entities("t_persona")[0]?.body).toBe("Una nota larga de ejemplo.");
  });

  it("A-49 · gives the runs of a period as gists, never their plans, and the model calls after one by its number (task 173)", () => {
    const { store } = fresh();
    const j = store.journal;
    j.startRun({ id: "r1", turn: null, origin: "background", device: null, started: 100 });
    j.finishRun("r1", "done", { steps: [{ reader: "correo" }, { tool: "entities.create" }] }, 150);
    j.startRun({ id: "r2", turn: null, origin: "user", device: "p", started: 200 });
    const gists = j.gistsIn(0, 300);
    expect(gists.map((r) => [r.id, r.gist])).toEqual([
      ["r1", { reader: "correo", creates: true, mail: null }],
      ["r2", null],
    ]);
    expect(gists[0]).not.toHaveProperty("plan");
    expect(j.gistsIn(150, 300).map((r) => r.id)).toEqual(["r2"]);
    const call = (at: number) =>
      j.modelCall({
        run: "r1",
        role: "reader",
        provider: "fake",
        model: "m",
        promptHash: "h",
        request: {},
        response: {},
        usage: {},
        at,
      });
    call(500);
    const n = j.lastModelCall();
    call(400);
    call(600);
    expect(j.modelCallsAfter(n).map((c) => c.at)).toEqual([400, 600]);
    expect(j.modelCallsAfter(j.lastModelCall())).toEqual([]);
    expect(j.modelCallsAfter(0)).toEqual(j.modelCallsIn(0, 1000).sort((a, b) => a.n - b.n));
  });

  it("lists its operation log, oldest first, for an export", () => {
    const { store } = fresh();
    const e = store.create(
      "t_libro",
      { f_titulo: { value: "Un libro", label: OWNER } },
      { ...me, run: "r1" },
    );
    store.update(e.entity.id, { f_titulo: { value: "Otro", label: OWNER } }, me);
    const log = store.log();
    expect(log.map((r) => r.kind).slice(-2)).toEqual(["create", "update"]);
    expect(log.at(-2)).toMatchObject({ target: e.entity.id, run: "r1", before: null });
    expect(log.at(-1)?.seq).toBeGreaterThan(log.at(-2)?.seq ?? 0);
  });

  it("reads the log a page at a time, and the latest operations without what they changed", () => {
    const { store } = fresh();
    for (let i = 0; i < 7; i++) {
      const e = store.create("t_libro", { f_titulo: { value: `Libro ${i}`, label: OWNER } }, me);
      store.update(e.entity.id, { f_titulo: { value: `Libro ${i} bis`, label: OWNER } }, me);
    }
    const whole = store.log();
    // Pages of 3 put back together are the whole log, row for row.
    const paged = [];
    for (let after = 0; ; ) {
      const page = store.logPage(after, 3);
      if (!page.length) break;
      expect(page.length).toBeLessThanOrEqual(3);
      paged.push(...page);
      after = page.at(-1)?.seq ?? after;
    }
    expect(paged).toEqual(whole);
    // The latest, newest first, as the log has them but without before, after or label (what makes it big).
    const recent = store.recentOps(4);
    expect(recent.map((r) => r.seq)).toEqual(
      whole
        .slice(-4)
        .map((r) => r.seq)
        .reverse(),
    );
    expect(recent[0]).toEqual({
      seq: whole.at(-1)?.seq,
      at: whole.at(-1)?.at,
      actor: "user",
      device: "portatil",
      run: null,
      kind: "update",
      target: whole.at(-1)?.target,
      undoes: null,
      by: whole.at(-1)?.by,
    });
    expect(store.recentOps(1000)).toHaveLength(whole.length);
    // After one of them, the next ones, oldest first (DT-18).
    const third = whole[2]?.seq as number;
    expect(store.recentOps(2, third).map((r) => r.seq)).toEqual(
      whole.slice(3, 5).map((r) => r.seq),
    );
    expect(store.recentOps(2, store.version())).toEqual([]);
  });

  it("finds entities by their title through the search index (a mention, task 110)", () => {
    const { store } = fresh();
    const a = store.create("t_libro", { f_titulo: { value: "Uno", label: OWNER } }, me);
    const gone = store.create("t_libro", { f_titulo: { value: "Uno", label: OWNER } }, me);
    store.remove(gone.entity.id, me);
    // Case and outer spaces aside, the whole title, never in the trash.
    const r = store.create(
      "t_libro",
      { f_titulo: { value: " Reunión (martes) ", label: OWNER } },
      me,
    );
    store.create("t_libro", { f_titulo: { value: "Reunión (martes) 2", label: OWNER } }, me);
    store.create("t_libro", { f_titulo: { value: "—", label: OWNER } }, me);
    expect(store.findByTitle("uno")).toEqual([{ id: a.entity.id, type: "t_libro", title: "Uno" }]);
    expect(store.findByTitle("reunión (MARTES)").map((x) => x.id)).toEqual([r.entity.id]);
    expect(store.findByTitle("Reunion (martes)")).toEqual([]);
    expect(store.findByTitle("—")).toHaveLength(1);
    expect(store.findByTitle('Uno" OR "Dos')).toEqual([]);
    expect(store.findByTitle("  ")).toEqual([]);
    // Its accents apart (NFD, as some keyboards and pastes give them), on either side: the same title.
    expect(store.findByTitle("Reunión (martes)".normalize("NFD")).map((x) => x.id)).toEqual([
      r.entity.id,
    ]);
    const apart = store.create(
      "t_libro",
      { f_titulo: { value: "Canción".normalize("NFD"), label: OWNER } },
      me,
    );
    expect(store.findByTitle("canción").map((x) => x.id)).toEqual([apart.entity.id]);
  });

  it("counts a type and finds entities by a value without reading them one by one", () => {
    const { store } = fresh();
    const a = store.create("t_libro", { f_titulo: { value: "Uno", label: OWNER } }, me);
    store.create("t_libro", { f_titulo: { value: "Dos", label: OWNER } }, me);
    const gone = store.create("t_libro", { f_titulo: { value: "Uno", label: OWNER } }, me);
    store.remove(gone.entity.id, me);
    expect(store.count("t_libro")).toBe(2);
    expect(store.lastChange(gone.entity.id)).toMatchObject({ device: "portatil" });
    expect(store.lastChange("e_nada")).toBeNull();
    expect(store.findByValue("f_titulo", "Uno")).toEqual([{ id: a.entity.id, type: "t_libro" }]);
    expect(store.findByValue('f_titulo"); DROP TABLE entities; --', "Uno")).toEqual([]);
    expect(store.list("t_libro").map((e) => e.labels.f_titulo?.integrity)).toEqual([
      "user",
      "user",
    ]);
    expect(store.list("t_libro", { includeDeleted: true })).toHaveLength(3);
    // A stamp of the type (task 43: the money's fingerprint, every minute): it moves with a change and a removal.
    const s1 = store.stamp("t_libro");
    expect(s1).toEqual({
      count: 2,
      updated: store.get(gone.entity.id)?.entity.deleted,
    });
    store.update(a.entity.id, { f_titulo: { value: "Uno bis", label: OWNER } }, me);
    const s2 = store.stamp("t_libro");
    expect(s2.count).toBe(2);
    expect(s2.updated).toBeGreaterThan(s1.updated);
    store.remove(a.entity.id, me);
    expect(store.stamp("t_libro").count).toBe(1);
    expect(store.stamp("t_nada")).toEqual({ count: 0, updated: 0 });
  });

  it("problem 387 · one brought back as another goes, as many as before: the type's stamp is another", () => {
    let at = 1_000;
    const store = openUserStore(join(fresh().dir, "otra.db"), { now: () => ++at });
    stores.push(store);
    store.applySchema({ op: "create_type", type: persona() }, me);
    store.applySchema({ op: "create_type", type: libro() }, me);
    const made = (v: string) =>
      store.create("t_libro", { f_titulo: { value: v, label: OWNER } }, me).entity;
    const [one, two] = [made("Uno"), made("Dos")];
    store.remove(one.id, me);
    const before = store.stamp("t_libro");
    store.remove(two.id, me);
    store.restore(one.id, me);
    expect(store.list("t_libro").map((e) => e.entity.updated)).toEqual([one.updated]);
    expect(store.stamp("t_libro").count).toBe(before.count);
    expect(store.stamp("t_libro").updated).toBeGreaterThan(before.updated);
  });

  it("sees a schema another connection changed (the import while the server runs)", () => {
    const { store, dir } = fresh();
    const other = openUserStore(join(dir, "boni.db"));
    stores.push(other);
    const def = { ...libro(), id: "t_revista", key: "revista", name: "Revistas" };
    other.applySchema({ op: "create_type", type: def }, me);
    expect(store.schema().types.t_revista?.name).toBe("Revistas");
    const e = store.create("t_revista", { f_titulo: { value: "Una revista", label: OWNER } }, me);
    expect(other.get(e.entity.id)?.entity.values.f_titulo).toBe("Una revista");
    // And a change made here after it does not lose the other's type.
    store.applySchema(
      { op: "rename_type", type: "t_libro", key: "libro", name: "Libros leídos", label: OWNER },
      me,
    );
    const again = openUserStore(join(dir, "boni.db"));
    stores.push(again);
    expect(Object.keys(again.schema().types).sort()).toEqual(["t_libro", "t_persona", "t_revista"]);
  });

  it("keeps what the models may see of each type, the owner's choice", () => {
    const { store } = fresh();
    expect(store.aiAccess()).toEqual({});
    store.setAiAccess("t_persona", "restricted", "portatil");
    store.setAiAccess("t_libro", "opaque", "portatil");
    store.setAiAccess("t_libro", "visible", "portatil");
    expect(store.aiAccess()).toEqual({ t_persona: "restricted", t_libro: "visible" });
    expect(() => store.setAiAccess("t_nada", "restricted", "portatil")).toThrow(StoreError);
    expect(() => store.setAiAccess("t_libro", "secreto" as never, "portatil")).toThrow(StoreError);
    // Not something a read query (the views, the agent) can see.
    expect(() => store.readQuery("SELECT * FROM ai_access")).toThrow();
  });

  it("four levels: a private type is locked, a zone raises its collections to its level", () => {
    const { store, dir } = fresh();
    store.setAiAccess("t_persona", "private", "portatil");
    expect(() => store.setAiAccess("t_persona", "visible", "portatil")).toThrow(/private/);
    expect(() => store.setAiAccess("t_persona", "restricted", "portatil")).toThrow(StoreError);
    store.setAiAccess("t_persona", "private", "portatil"); // staying private is fine
    store.setAiAccess("t_persona", "restricted", "portatil", { unlock: true });
    expect(store.aiAccess().t_persona).toBe("restricted");
    expect(closedToAi("restricted") && closedToAi("private")).toBe(true);
    expect(closedToAi("opaque") || closedToAi(undefined)).toBe(false);

    store.setAiAccess("t_libro", "visible", "portatil");
    store.setZone("t_libro", "restricted", "import");
    expect(store.aiAccess().t_libro).toBe("restricted");
    store.setZone("t_libro", "private", "import");
    store.setZone("t_libro", "restricted", "import"); // never lowered
    expect(store.zones()).toEqual({ t_libro: "private" });
    expect(store.aiAccess().t_libro).toBe("private");
    store.setAiAccess("t_libro", "opaque", "portatil", { unlock: true });
    store.setZone("t_libro", "restricted", "import"); // a re-import raises it again to the zone's level
    expect(store.aiAccess().t_libro).toBe("restricted");
    expect(() => store.setZone("t_nada", "private", "import")).toThrow(StoreError);
    expect(() => store.setZone("t_libro", "public" as never, "import")).toThrow(StoreError);
    expect(() => store.readQuery("SELECT * FROM zones")).toThrow();
    const again = openUserStore(join(dir, "boni.db"));
    stores.push(again);
    expect(again.aiAccess()).toEqual({ t_persona: "restricted", t_libro: "restricted" });
  });

  it("moves the old levels: hidden becomes restricted, a zone's collections take its level", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-store-"));
    dirs.push(dir);
    const db = new DatabaseSync(join(dir, "old.db"));
    for (const m of MIGRATIONS.slice(0, 5)) db.exec(m as string);
    db.exec("PRAGMA user_version = 5");
    db.exec(
      "INSERT INTO ai_access VALUES ('t_diario', 'hidden', 1, 'import'), ('t_libro', 'opaque', 1, 'p');" +
        "INSERT INTO zones VALUES ('t_private_root', 'private', 1, 'import'), ('t_libro', 'restricted', 1, 'import');",
    );
    db.close();
    const s = openUserStore(join(dir, "old.db"));
    stores.push(s);
    expect(s.aiAccess()).toEqual({
      t_diario: "restricted",
      t_libro: "restricted",
      t_private_root: "private",
    });
  });

  it("keeps attachments by content, outside the log and out of read queries", () => {
    const { store } = fresh();
    const ops = store.log().length;
    const bytes = new TextEncoder().encode("%PDF-1.7 invented");
    const sha = store.putFile(bytes, "application/pdf");
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    expect(store.putFile(bytes, "application/pdf")).toBe(sha);
    const f = store.getFile(sha);
    expect(f?.mime).toBe("application/pdf");
    expect(f?.size).toBe(bytes.byteLength);
    expect(Buffer.from(f?.data ?? []).toString()).toBe("%PDF-1.7 invented");
    expect(store.getFile("0".repeat(64))).toBeNull();
    expect(store.getFile("../x")).toBeNull();
    expect(() => store.putFile(bytes, "not a type")).toThrow(StoreError);
    expect(() => store.putFile(new Uint8Array(MAX_FILE_BYTES + 1), "image/png")).toThrow(
      StoreError,
    );
    expect(store.log().length).toBe(ops);
    expect(() => store.readQuery("SELECT * FROM files")).toThrow();
  });

  it("keeps a file in parts as it arrives, once by content, and reads it back a part at a time (A-24)", () => {
    const { store, dir } = fresh();
    const ops = store.log().length;
    const piece = new Uint8Array(300_000).map((_, i) => i % 251);
    const write = () => {
      const w = store.fileWriter("application/pdf", 5_000_000);
      for (let i = 0; i < 12; i++) w.write(piece); // 3.6 MB in pieces the size a socket gives
      expect(w.size).toBe(3_600_000);
      return w.finish();
    };
    const sha = write();
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    expect(store.fileInfo(sha)).toEqual({ mime: "application/pdf", size: 3_600_000 });
    const chunks = [...store.fileChunks(sha)];
    expect(chunks.length).toBe(Math.ceil(3_600_000 / FILE_PART_BYTES));
    expect(Math.max(...chunks.map((c) => c.byteLength))).toBe(FILE_PART_BYTES);
    const whole = Buffer.concat(chunks);
    expect(whole.byteLength).toBe(3_600_000);
    expect(whole[300_001]).toBe(piece[1]);
    // One buffer fills every part: each part keeps its own bytes once the next is filled.
    for (const at of [FILE_PART_BYTES - 1, FILE_PART_BYTES + 7, 3 * FILE_PART_BYTES + 3])
      expect(whole[at]).toBe(piece[at % 300_000]);
    // Small enough to hold, it is still put together whole.
    expect(store.getFile(sha)?.data.byteLength).toBe(3_600_000);
    // The same bytes again: one file, its parts kept once.
    expect(write()).toBe(sha);
    // On disk under its hash, nothing of it in SQLite (DT-01); a temporary only while it goes up (DT-02).
    const db = new DatabaseSync(join(dir, "boni.db"));
    const parts = () =>
      (db.prepare("SELECT count(*) AS n FROM file_parts").get() as { n: number }).n;
    expect(parts()).toBe(0);
    expect(statSync(join(dir, "boni", "files", sha.slice(0, 2), sha)).size).toBe(3_600_000);
    const temps = () => readdirSync(join(dir, "boni", "files", "tmp")).length;
    expect(temps()).toBe(0);
    // Past its cap it keeps nothing; dropped, nothing either.
    const big = store.fileWriter("image/jpeg", 500_000);
    big.write(piece);
    expect(() => big.write(piece)).toThrow(StoreError);
    const dropped = store.fileWriter("image/jpeg");
    dropped.write(piece);
    expect(temps()).toBe(1);
    dropped.abort();
    expect(temps()).toBe(0);
    expect(parts()).toBe(0);
    db.close();
    expect(() => store.fileWriter("not a type")).toThrow(StoreError);
    expect([...store.fileChunks("0".repeat(64))]).toEqual([]);
    expect(store.log().length).toBe(ops);
    expect(() => store.readQuery("SELECT * FROM file_parts")).toThrow();
    expect(MAX_UPLOAD_BYTES).toBe(1_000_000_000);
  });

  it("drops an upload's temporary file left a day ago when the server stopped, never one going up (DT-02)", () => {
    const { store, dir } = fresh();
    const tmp = join(dir, "boni", "files", "tmp");
    const w = store.fileWriter("video/mp4");
    w.write(new Uint8Array(FILE_PART_BYTES + 10));
    expect(readdirSync(tmp)).toHaveLength(1);
    // The CLI opens his store while the server runs: the upload going up keeps its file and ends whole.
    stores.push(openUserStore(join(dir, "boni.db")));
    expect(readdirSync(tmp)).toHaveLength(1);
    const sha = w.finish();
    expect(readdirSync(tmp)).toHaveLength(0);
    expect([...store.fileChunks(sha)].reduce((n, c) => n + c.byteLength, 0)).toBe(
      FILE_PART_BYTES + 10,
    );
    // Cut off two days ago, when the server stopped: the next opening drops it.
    store.fileWriter("video/mp4").write(new Uint8Array(10));
    const [left] = readdirSync(tmp);
    const old = (Date.now() - 2 * 24 * 3600_000) / 1000;
    utimesSync(join(tmp, left as string), old, old);
    stores.push(openUserStore(join(dir, "boni.db")));
    expect(readdirSync(tmp)).toHaveLength(0);
    // An upload whose file went meanwhile is refused, never kept cut short under its hash.
    const lost = store.fileWriter("video/mp4");
    lost.write(new Uint8Array(FILE_PART_BYTES + 20).fill(3));
    for (const f of readdirSync(tmp)) rmSync(join(tmp, f));
    expect(() => lost.finish()).toThrow(StoreError);
    const kept = readdirSync(join(dir, "boni", "files"), { recursive: true }).filter(
      (f) => String(f).length === 67,
    );
    expect(kept).toEqual([join(sha.slice(0, 2), sha)]);
  });

  it("in SQLite (the way back, DT-05) drops an upload's parts left a day ago when the server stopped, never one going up, and never holds a big file whole", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-store-"));
    dirs.push(dir);
    const store = openUserStore(join(dir, "boni.db"), { files: "db" });
    stores.push(store);
    const w = store.fileWriter("video/mp4");
    w.write(new Uint8Array(FILE_PART_BYTES + 10));
    const db = new DatabaseSync(join(dir, "boni.db"));
    const parts = () =>
      (db.prepare("SELECT count(*) AS n FROM file_parts").get() as { n: number }).n;
    expect(parts()).toBe(1);
    // The CLI opens his store while the server runs: the upload going up keeps its parts and ends whole.
    stores.push(openUserStore(join(dir, "boni.db"), { files: "db" }));
    expect(parts()).toBe(1);
    const sha = w.finish();
    expect(store.fileInfo(sha)?.size).toBe(FILE_PART_BYTES + 10);
    expect([...store.fileChunks(sha)].reduce((n, c) => n + c.byteLength, 0)).toBe(
      FILE_PART_BYTES + 10,
    );
    // Cut off two days ago, when the server stopped: the next opening drops it.
    const before = openUserStore(join(dir, "boni.db"), {
      now: () => Date.now() - 2 * 24 * 3600_000,
      files: "db",
    });
    stores.push(before);
    before.fileWriter("video/mp4").write(new Uint8Array(FILE_PART_BYTES + 10));
    const cut = () =>
      (
        db.prepare("SELECT count(*) AS n FROM file_parts WHERE sha256 LIKE 'up-%'").get() as {
          n: number;
        }
      ).n;
    expect(cut()).toBe(1);
    stores.push(openUserStore(join(dir, "boni.db"), { files: "db" }));
    expect(cut()).toBe(0);
    // An upload whose parts went meanwhile is refused, never kept cut short under its hash.
    const lost = store.fileWriter("video/mp4");
    lost.write(new Uint8Array(FILE_PART_BYTES + 20).fill(3));
    db.prepare("DELETE FROM file_parts WHERE sha256 LIKE 'up-%'").run();
    expect(() => lost.finish()).toThrow(StoreError);
    // A file kept in parts and bigger than a whole one: its bytes only in parts.
    const big = "a".repeat(64);
    db.prepare(
      "INSERT INTO files (sha256, mime, size, data, at, parts) VALUES (?, 'video/mp4', ?, x'', 0, 1)",
    ).run(big, MAX_FILE_BYTES + 1);
    db.prepare("INSERT INTO file_parts (sha256, n, data) VALUES (?, 0, x'00')").run(big);
    db.close();
    expect(() => store.getFile(big)).toThrow(StoreError);
    expect([...store.fileChunks(big)].length).toBe(1);
  });

  it("keeps extensions' settings and state outside the log, out of read queries, across restarts", () => {
    const { store, dir } = fresh();
    const ops = store.log().length;
    expect(store.setting("mail/state")).toBeNull();
    store.setSetting("mail/state", '{"lastUid":7}');
    store.setSetting("mail/state", '{"lastUid":8}');
    expect(store.setting("mail/state")).toBe('{"lastUid":8}');
    expect(store.log()).toHaveLength(ops); // a cursor moving is not a change to undo
    expect(() => store.readQuery("SELECT * FROM settings")).toThrow();
    const again = openUserStore(join(dir, "boni.db"));
    stores.push(again);
    expect(again.setting("mail/state")).toBe('{"lastUid":8}');
    again.setSetting("mail/state", null);
    expect(store.setting("mail/state")).toBeNull();
  });

  it("keeps the schema across restarts", () => {
    const { store, dir } = fresh();
    store.close();
    stores.pop();
    const again = openUserStore(join(dir, "boni.db"));
    stores.push(again);
    expect(Object.keys(again.schema().types).sort()).toEqual(["t_libro", "t_persona"]);
    expect(again.schema().types.t_libro?.fields.map((f) => f.key)).toEqual([
      "titulo",
      "paginas",
      "precio",
      "nota",
      "autor",
    ]);
  });

  it("stores each field with its label, raised by what its field and type say", () => {
    const { store } = fresh();
    const ana = store.create("t_persona", { f_nombre: { value: "Ana Ejemplo", label: MAIL } }, me);
    expect(ana.labels.f_nombre).toMatchObject({
      integrity: "external",
      thirdParty: true,
      sensitivity: "personal",
    });
    const b = store.create(
      "t_libro",
      {
        f_titulo: { value: "  Un libro inventado ", label: OWNER },
        f_precio: { value: { amount: 12.5, currency: "EUR" }, label: OWNER },
        f_autor: { value: ana.entity.id, label: OWNER },
      },
      me,
    );
    expect(b.entity.values.f_titulo).toBe("Un libro inventado");
    expect(b.labels.f_precio?.sensitivity).toBe("sensitive"); // the field is sensitive whoever writes it
    expect(entityLabel(b)).toMatchObject({ integrity: "user", sensitivity: "sensitive" });
    expect(store.linksTo(ana.entity.id)).toEqual([
      { src: b.entity.id, field: "f_autor", type: "t_libro" },
    ]);
    // A field written from an e-mail stays external when another field changes.
    const u = store.update(
      b.entity.id,
      { f_nota: { value: "Recomendado en un correo", label: MAIL } },
      me,
    );
    store.update(b.entity.id, { f_paginas: { value: 320, label: OWNER } }, me);
    expect(store.get(b.entity.id)?.labels.f_nota?.integrity).toBe("external");
    expect(entityLabel(store.get(b.entity.id) as never)?.integrity).toBe("external");
    expect(u.entity.version).toBe(2);
  });

  it("refuses what does not fit and then writes nothing", () => {
    const { store } = fresh();
    const v = store.version();
    const bad: [string, unknown][] = [
      ["f_paginas", "muchas"],
      ["f_precio", { amount: 1, currency: "euros" }],
      ["f_autor", "e_no_existe"],
      ["f_inventado", "x"],
    ];
    for (const [f, value] of bad)
      expect(
        () =>
          store.create(
            "t_libro",
            { f_titulo: { value: "X", label: OWNER }, [f]: { value, label: OWNER } },
            me,
          ),
        f,
      ).toThrow(StoreError);
    expect(store.version()).toBe(v);
    expect(store.list("t_libro")).toEqual([]);
    const b = store.create("t_libro", { f_titulo: { value: "X", label: OWNER } }, me);
    expect(() =>
      store.update(b.entity.id, { f_paginas: { value: 1, label: OWNER } }, me, 7),
    ).toThrow(/changed since/);
  });

  it("undoes an operation with a new one, and the history keeps both", () => {
    const { store } = fresh();
    const b = store.create("t_libro", { f_titulo: { value: "Antes", label: VAULT } }, me);
    store.update(b.entity.id, { f_titulo: { value: "Después", label: MAIL } }, agent("r1"));
    const updateSeq = store.version();
    store.undo(updateSeq, me);
    const back = store.get(b.entity.id);
    expect(back?.entity.values.f_titulo).toBe("Antes");
    expect(back?.labels.f_titulo).toEqual(VAULT); // the label comes back too
    expect(() => store.undo(updateSeq, me)).toThrow(/already undone/);
    store.undo(store.version(), me); // undoing the undo is a redo
    expect(store.get(b.entity.id)?.entity.values.f_titulo).toBe("Después");
    expect(store.search("Después")).toEqual([b.entity.id]);
  });

  it("does not undo over a later change of the same entity", () => {
    const { store } = fresh();
    const b = store.create("t_libro", { f_titulo: { value: "A", label: OWNER } }, me);
    store.update(b.entity.id, { f_paginas: { value: 10, label: OWNER } }, agent("r1"));
    const first = store.version();
    store.update(b.entity.id, { f_paginas: { value: 20, label: OWNER } }, me);
    expect(() => store.undo(first, me)).toThrow(/changed since/);
    expect(store.get(b.entity.id)?.entity.values.f_paginas).toBe(20);
  });

  it("undoes a whole run, or nothing of it", () => {
    const { store } = fresh();
    const keep = store.create("t_libro", { f_titulo: { value: "Mío", label: OWNER } }, me);
    const made = store.create(
      "t_libro",
      { f_titulo: { value: "Del agente", label: MAIL } },
      agent("r9"),
    );
    store.update(
      keep.entity.id,
      { f_nota: { value: "nota del agente", label: MAIL } },
      agent("r9"),
    );
    store.remove(keep.entity.id, agent("r9"));
    // What the run changed, for the Registro.
    expect(store.runOps("r9")).toEqual([
      { seq: expect.any(Number), kind: "create", target: made.entity.id, undone: false },
      { seq: expect.any(Number), kind: "update", target: keep.entity.id, undone: false },
      { seq: expect.any(Number), kind: "delete", target: keep.entity.id, undone: false },
    ]);
    expect(store.runUndoable("r9")).toBe(true);
    expect(store.runsTouched()).toEqual([]);
    store.undoRun("r9", me);
    expect(store.runsTouched()).toEqual(["r9"]);
    expect(store.runOps("r9").every((o) => o.undone)).toBe(true);
    expect(store.runUndoable("r9")).toBe(false);
    expect(store.runOps("nada")).toEqual([]);
    expect(store.runUndoable("nada")).toBe(false);
    expect(store.get(keep.entity.id)?.entity.deleted).toBeUndefined();
    expect(store.get(keep.entity.id)?.entity.values.f_nota).toBeUndefined();
    expect(store.get(made.entity.id)?.entity.deleted).toBeDefined(); // what it made goes to the trash
    expect(() => store.undoRun("r9", me)).toThrow(/nothing to undo/);

    // A conflict anywhere rolls the whole run's undo back.
    const x = store.create("t_libro", { f_titulo: { value: "X", label: OWNER } }, agent("r10"));
    store.update(x.entity.id, { f_paginas: { value: 1, label: OWNER } }, agent("r10"));
    store.update(x.entity.id, { f_paginas: { value: 2, label: OWNER } }, me);
    const v = store.version();
    expect(() => store.undoRun("r10", me)).toThrow(StoreError);
    expect(store.version()).toBe(v);
    expect(store.get(x.entity.id)?.entity.values.f_paginas).toBe(2);
  });

  it("a run undone by another run comes back when that one is undone, and can be undone again (task 120)", () => {
    const { store } = fresh();
    const keep = store.create("t_libro", { f_titulo: { value: "Mío", label: OWNER } }, me);
    const made = store.create(
      "t_libro",
      { f_titulo: { value: "Jueves", label: MAIL } },
      agent("r1"),
    );
    store.update(keep.entity.id, { f_paginas: { value: 10, label: MAIL } }, agent("r1"));
    // A correction: r2 takes r1 back (its undos are r2's) and writes its own.
    store.undoRun("r1", agent("r2"));
    const friday = store.create(
      "t_libro",
      { f_titulo: { value: "Viernes", label: MAIL } },
      agent("r2"),
    );
    expect(store.runUndoable("r1")).toBe(false);
    expect(store.runUndoable("r2")).toBe(true);
    expect(store.get(made.entity.id)?.entity.deleted).toBeDefined();
    expect(store.get(keep.entity.id)?.entity.values.f_paginas).toBeUndefined();

    // Undoing r2 undoes its own writes and its undos: r1 is as it was, its Undo included.
    store.undoRun("r2", me);
    expect(store.get(friday.entity.id)?.entity.deleted).toBeDefined();
    expect(store.get(made.entity.id)?.entity.deleted).toBeUndefined();
    expect(store.get(keep.entity.id)?.entity.values.f_paginas).toBe(10);
    expect(store.runUndoable("r2")).toBe(false);
    expect(store.runUndoable("r1")).toBe(true);
    expect(store.runOps("r1").map((o) => o.undone)).toEqual([false, false]);
    expect(() => store.undoRun("r2", me)).toThrow(/nothing to undo/);

    store.undoRun("r1", me);
    expect(store.get(made.entity.id)?.entity.deleted).toBeDefined();
    expect(store.get(keep.entity.id)?.entity.values.f_paginas).toBeUndefined();
    expect(store.runUndoable("r1")).toBe(false);
    expect(store.runOps("r1").map((o) => o.undone)).toEqual([true, true]);
    // A run that never undid another one is undone as before: its own changes only.
    expect(store.get(keep.entity.id)?.entity.values.f_titulo).toBe("Mío");
  });

  it("random changes undone newest first leave everything as it was", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { store } = fresh();
      const ids = [0, 1, 2].map(
        (i) =>
          store.create("t_libro", { f_titulo: { value: `Libro ${i}`, label: OWNER } }, me).entity
            .id,
      );
      const snapshot = () =>
        ids.map((id) => {
          const e = store.get(id);
          return {
            values: e?.entity.values,
            labels: e?.labels,
            deleted: e?.entity.deleted !== undefined,
            body: e?.entity.body,
          };
        });
      const before = snapshot();
      let a = seed;
      const rand = (n: number) => {
        a = (a * 1103515245 + 12345) % 2147483648;
        return a % n;
      };
      const done: number[] = [];
      for (let i = 0; i < 12; i++) {
        const id = ids[rand(3)] as string;
        const cur = store.get(id);
        try {
          const k = rand(4);
          if (k === 0 && cur?.entity.deleted === undefined) store.remove(id, me);
          else if (k === 1 && cur?.entity.deleted !== undefined) store.restore(id, me);
          else if (k === 2)
            store.update(
              id,
              { [BODY]: { value: `cuerpo ${i}`, label: rand(2) ? MAIL : OWNER } },
              me,
            );
          else
            store.update(
              id,
              {
                f_paginas: { value: rand(500), label: rand(2) ? MAIL : VAULT },
                f_nota: { value: rand(2) ? null : `n${i}`, label: OWNER },
              },
              me,
            );
          done.push(store.version());
        } catch (e) {
          if (!(e instanceof StoreError)) throw e;
        }
      }
      for (const seq of done.reverse()) store.undo(seq, me);
      expect(snapshot(), `seed ${seed}`).toEqual(before);
    }
  }, 60_000); // 25 seeds of random changes: slow on a busy CI runner

  it("changes a field's type converting values, and undo brings the old ones back", () => {
    const { store } = fresh();
    const a = store.create(
      "t_libro",
      { f_titulo: { value: "A", label: OWNER }, f_nota: { value: "12,5", label: OWNER } },
      me,
    );
    const b = store.create(
      "t_libro",
      { f_titulo: { value: "B", label: OWNER }, f_nota: { value: "sin número", label: OWNER } },
      me,
    );
    store.applySchema(
      { op: "change_field_type", type: "t_libro", field: "f_nota", to: "number" },
      agent("r2"),
    );
    expect(store.get(a.entity.id)?.entity.values.f_nota).toBe(12.5);
    expect(store.get(b.entity.id)?.entity.values.f_nota).toBeUndefined(); // did not convert: left empty
    store.undoRun("r2", me);
    expect(store.schema().types.t_libro?.fields.find((f) => f.id === "f_nota")?.type).toBe("text");
    expect(store.get(a.entity.id)?.entity.values.f_nota).toBe("12,5");
    expect(store.get(b.entity.id)?.entity.values.f_nota).toBe("sin número");
  });

  it("undoing a run after its column changed kind or lost an option leaves a value the column takes (task 245)", () => {
    const { store } = fresh();
    const title = { f_titulo: { value: "A", label: OWNER } };
    const nota = (value: string | number) => ({ f_nota: { value, label: OWNER } });
    const of = (id: string, f = "f_nota") => store.get(id)?.entity.values[f] ?? null;
    const good = store.create("t_libro", { ...title, ...nota("12,5") }, me).entity.id;
    const bad = store.create("t_libro", { ...title, ...nota("sin número") }, me).entity.id;
    for (const id of [good, bad]) store.update(id, nota("7"), agent("r1"));
    store.applySchema(
      { op: "change_field_type", type: "t_libro", field: "f_nota", to: "number" },
      me,
    );
    store.undoRun("r1", me);
    // As the change of kind did with every other: the number it says, or empty.
    expect([of(good), of(bad)]).toEqual([12.5, null]);
    // The column a text again since: what was there, as it was.
    store.update(good, nota(3), agent("r2"));
    store.applySchema(
      { op: "change_field_type", type: "t_libro", field: "f_nota", to: "text" },
      me,
    );
    store.applySchema(
      { op: "change_field_type", type: "t_libro", field: "f_nota", to: "number" },
      me,
    );
    store.undoRun("r2", me);
    expect(of(good)).toBe(12.5);

    // A list: an option taken out since is not put back, and one that became a text goes by its name.
    const list = (options: { id: string; name: string; label: typeof OWNER }[]) =>
      store.applySchema({ op: "set_options", type: "t_libro", field: "f_lista", options }, me);
    store.applySchema(
      {
        op: "add_field",
        type: "t_libro",
        field: {
          id: "f_lista",
          key: "lista",
          name: "Lista",
          type: "multiselect",
          label: OWNER,
          options: [
            { id: "o_1", name: "Uno", label: OWNER },
            { id: "o_2", name: "Dos", label: OWNER },
          ],
        },
      },
      me,
    );
    const lista = (value: string[]) => ({ f_lista: { value, label: OWNER } });
    store.update(good, lista(["o_1", "o_2"]), me);
    store.update(good, lista(["o_2"]), agent("r3"));
    list([{ id: "o_2", name: "Dos", label: OWNER }]);
    store.undoRun("r3", me);
    expect(of(good, "f_lista")).toEqual(["o_2"]);
    store.update(good, { f_lista: { value: null, label: OWNER } }, agent("r4"));
    store.applySchema(
      { op: "change_field_type", type: "t_libro", field: "f_lista", to: "text" },
      me,
    );
    store.undoRun("r4", me);
    expect(of(good, "f_lista")).toBe("Dos");
  });

  it("taking back a change of kind never overwrites a value written since, nor waits on another field; a run takes back its own, and its redo keeps the rule (task 209)", () => {
    const { store } = fresh();
    const note = (value: string | null) => ({ f_nota: { value, label: OWNER } });
    const make = (title: string, value: string | null, by = me) =>
      store.create("t_libro", { f_titulo: { value: title, label: OWNER }, ...note(value) }, by)
        .entity.id;
    const value = (id: string) => store.get(id)?.entity.values.f_nota;
    const kind = () => store.schema().types.t_libro?.fields.find((f) => f.id === "f_nota")?.type;
    const toNumber = { op: "change_field_type", type: "t_libro", field: "f_nota", to: "number" };
    const a = make("A", "sin número");
    const b = make("B", "12,5");
    const empty = make("C", null);
    // The run changes the kind, then writes and makes with it.
    store.applySchema(toNumber as SchemaOp, agent("r4"));
    store.update(empty, { f_nota: { value: 7, label: OWNER } }, agent("r4"));
    const own = store.create(
      "t_libro",
      { f_titulo: { value: "D", label: OWNER }, f_nota: { value: 8, label: OWNER } },
      agent("r4"),
    ).entity.id;
    // Another field's change is not in its way; a value of this one is, each of the three kinds of record.
    store.applySchema(
      {
        op: "rename_field",
        type: "t_libro",
        field: "f_paginas",
        key: "hojas",
        name: "Hojas",
        label: OWNER,
      },
      me,
    );
    for (const id of [a, b]) {
      const was = value(id) ?? null;
      store.update(id, { f_nota: { value: 99, label: OWNER } }, me);
      expect(() => store.undoRun("r4", me)).toThrow(/changed since/);
      expect([kind(), value(id)]).toEqual(["number", 99]);
      store.update(id, { f_nota: { value: was, label: OWNER } }, me);
    }
    const later = store.create(
      "t_libro",
      { f_titulo: { value: "E", label: OWNER }, f_nota: { value: 5, label: OWNER } },
      me,
    ).entity.id;
    try {
      store.undoRun("r4", me);
      expect.unreachable();
    } catch (e) {
      // It says which record, for the app to name it.
      expect([(e as StoreError).code, (e as StoreError).target]).toEqual(["conflict", later]);
    }
    store.update(later, { f_nota: { value: null, label: OWNER } }, me);
    // Taken back by another run, whose own undo (a redo) keeps the same rule over what it put back.
    store.undoRun("r4", agent("r5"));
    expect([kind(), value(a), value(b)]).toEqual(["text", "sin número", "12,5"]);
    expect(value(empty)).toBeUndefined();
    expect(store.get(own)?.entity.deleted).toBeDefined();
    store.update(a, note("escrito después"), me);
    expect(() => store.undoRun("r5", me)).toThrow(/changed since/);
    expect(value(a)).toBe("escrito después");
    store.update(a, note("sin número"), me);
    store.undoRun("r5", me);
    expect([kind(), value(b), value(empty), value(own)]).toEqual(["number", 12.5, 7, 8]);
  });

  it("an option deleted comes back to the rows that had it after one of them was edited, and what was written since stays, also when it is done again (task 277)", () => {
    const { store } = fresh();
    const options = ["Uno", "Dos", "Tres"].map((name, i) => ({
      id: `o_${i + 1}`,
      name,
      label: OWNER,
    }));
    const add = (id: string, type: "select" | "multiselect") =>
      store.applySchema(
        {
          op: "add_field",
          type: "t_libro",
          field: { id, key: id.slice(2), name: id, type, label: OWNER, options },
        },
        me,
      );
    add("f_una", "select");
    add("f_varias", "multiselect");
    const write = (id: string, f: string, value: string | string[] | null) =>
      store.update(id, { [f]: { value, label: OWNER } }, me);
    const make = (una: string | null, varias: string[]) => {
      const { id } = store.create("t_libro", { f_titulo: { value: "A", label: OWNER } }, me).entity;
      write(id, "f_una", una);
      write(id, "f_varias", varias);
      return id;
    };
    const rows = [
      make("o_1", ["o_1", "o_2"]),
      make("o_1", ["o_2", "o_1"]),
      make("o_1", ["o_1"]),
      make("o_2", ["o_2"]),
    ];
    const [, changed, emptied, other] = rows as [string, string, string, string];
    const of = (f: string) => rows.map((id) => store.get(id)?.entity.values[f] ?? null);
    const names = (f: string) =>
      store
        .schema()
        .types.t_libro?.fields.find((x) => x.id === f)
        ?.options?.map((o) => o.id);
    const drop = (f: string, run: string) =>
      store.applySchema(
        { op: "set_options", type: "t_libro", field: f, options: options.slice(1) },
        agent(run),
      );
    drop("f_una", "r1");
    write(changed, "f_una", "o_3");
    write(other, "f_una", "o_3");
    store.undoRun("r1", agent("r2"));
    expect(names("f_una")).toEqual(["o_1", "o_2", "o_3"]);
    expect(of("f_una")).toEqual(["o_1", "o_3", "o_1", "o_3"]);
    // Chosen by hand since in a row the undo gave nothing back to: doing it again does not take it from there.
    write(changed, "f_una", "o_1");
    expect(() => store.undoRun("r2", me)).toThrow(/changed since/);
    write(changed, "f_una", "o_3");
    // Done again, after another edit: the option goes from who has it, and only that.
    write(emptied, "f_una", "o_2");
    store.undoRun("r2", me);
    expect(names("f_una")).toEqual(["o_2", "o_3"]);
    expect(of("f_una")).toEqual([null, "o_3", "o_2", "o_3"]);

    drop("f_varias", "r3");
    write(changed, "f_varias", ["o_2", "o_3"]);
    write(emptied, "f_varias", ["o_3"]);
    store.undoRun("r3", agent("r4"));
    expect(of("f_varias")).toEqual([
      ["o_1", "o_2"],
      ["o_2", "o_3", "o_1"],
      ["o_3", "o_1"],
      ["o_2"],
    ]);
    // The option chosen by hand in another row since: doing it again would take it from there unasked.
    write(other, "f_varias", ["o_1"]);
    expect(() => store.undoRun("r4", me)).toThrow(/changed since/);
    write(other, "f_varias", ["o_2"]);
    store.undoRun("r4", me);
    expect(of("f_varias")).toEqual([["o_2"], ["o_2", "o_3"], ["o_3"], ["o_2"]]);
  });

  it("a deleted option comes back also when another was added to the list since, and each of the two is taken back alone (task 285)", () => {
    const { store } = fresh();
    const option = (id: string) => ({ id, name: id.toUpperCase(), label: OWNER });
    const set = (run: string, ...ids: string[]) =>
      store.applySchema(
        { op: "set_options", type: "t_libro", field: "f_una", options: ids.map(option) },
        agent(run),
      );
    const field = { id: "f_una", key: "una", name: "Una", type: "multiselect" as const };
    store.applySchema(
      {
        op: "add_field",
        type: "t_libro",
        field: { ...field, label: OWNER, options: ["a", "b"].map(option) },
      },
      me,
    );
    const make = (value: string[]) =>
      store.create(
        "t_libro",
        { f_titulo: { value: "A", label: OWNER }, f_una: { value, label: OWNER } },
        me,
      ).entity.id;
    const rows = [make(["a", "b"]), make(["a"]), make(["b"])];
    const values = () => rows.map((id) => store.get(id)?.entity.values.f_una ?? null);
    const names = () =>
      store
        .schema()
        .types.t_libro?.fields.find((x) => x.id === "f_una")
        ?.options?.map((o) => o.id);
    set("r1", "b");
    set("r2", "b", "c");
    store.update(rows[1] as string, { f_una: { value: ["c"], label: OWNER } }, me);
    store.undoRun("r1", agent("r3"));
    expect(names()).toEqual(["a", "b", "c"]);
    expect(values()).toEqual([["a", "b"], ["c", "a"], ["b"]]);
    // The one added is in use: taking it back would empty that row. Out of it, it goes, and what came back stays.
    expect(() => store.undoRun("r2", me)).toThrow(/changed since/);
    store.update(rows[1] as string, { f_una: { value: ["a"], label: OWNER } }, me);
    store.undoRun("r2", agent("r4"));
    expect(names()).toEqual(["a", "b"]);
    expect(values()).toEqual([["a", "b"], ["a"], ["b"]]);
    // The deletion, done again after all that.
    store.undoRun("r3", me);
    expect(names()).toEqual(["b"]);
    expect(values()).toEqual([["b"], null, ["b"]]);
    // Made again by hand, which gives it the id it had: its rows get it back all the same.
    set("r5", "a", "b");
    store.update(rows[0] as string, { f_una: { value: ["a"], label: OWNER } }, me);
    store.update(rows[1] as string, { f_una: { value: ["a", "b"], label: OWNER } }, me);
    set("r6", "b");
    set("r7", "b", "a");
    expect(values()).toEqual([null, ["b"], ["b"]]);
    store.undoRun("r6", me);
    expect(names()).toEqual(["a", "b"]);
    expect(values()).toEqual([["a"], ["a", "b"], ["b"]]);
  });

  it("a removed field keeps its values, so undoing the removal gives them back", () => {
    const { store } = fresh();
    const a = store.create(
      "t_libro",
      { f_titulo: { value: "A", label: OWNER }, f_paginas: { value: 99, label: OWNER } },
      me,
    );
    store.applySchema({ op: "remove_field", type: "t_libro", field: "f_paginas" }, agent("r3"));
    expect(store.schema().types.t_libro?.fields.some((f) => f.id === "f_paginas")).toBe(false);
    store.undoRun("r3", me);
    expect(store.schema().types.t_libro?.fields[1]?.id).toBe("f_paginas");
    expect(store.get(a.entity.id)?.entity.values.f_paginas).toBe(99);
    expect(() => store.applySchema({ op: "remove_type", type: "t_libro" }, me)).toThrow(
      /still has/,
    );
  });

  it("D-128 · a run that made a collection and saved in it is taken back whole, and brought back; with something of his in it, left alone", () => {
    const { store } = fresh();
    const made = { id: "t_vino", key: "vino", name: "Vinos", titleField: "f_titulo" };
    const field = {
      id: "f_titulo",
      key: "titulo",
      name: "Título",
      type: "text",
      label: OWNER,
    } as const;
    const make = (run: string) => {
      store.applySchema(
        {
          op: "create_type",
          type: {
            ...made,
            fields: [field],
            sensitivity: "personal",
            schemaVersion: 1,
            label: OWNER,
          },
        },
        agent(run),
      );
      return store.create("t_vino", { f_titulo: { value: "A", label: OWNER } }, agent(run)).entity
        .id;
    };
    const row = make("r1");
    const back = store.undoRun("r1", agent("r2"));
    expect(back).toHaveLength(2);
    // Out of the tree, and what is in the trash still says what it was of.
    expect(store.schema().types.t_vino?.archived).toBe(true);
    expect(store.get(row)?.entity).toMatchObject({ type: "t_vino", values: { f_titulo: "A" } });
    expect(store.get(row)?.entity.deleted).toBeDefined();
    expect(store.runUndoable("r1")).toBe(false);
    // Undone in its turn, both come back; and once more.
    store.undoRun("r2", agent("r3"));
    expect(store.schema().types.t_vino?.archived).toBeUndefined();
    expect(store.get(row)?.entity.deleted).toBeUndefined();
    // Something saved in it since is not of that run: nothing of it is taken back.
    const his = store.create("t_vino", { f_titulo: { value: "B", label: OWNER } }, me).entity.id;
    expect(() => store.undoRun("r3", me)).toThrow(/changed since/);
    expect(store.schema().types.t_vino?.archived).toBeUndefined();
    expect(store.get(row)?.entity.deleted).toBeUndefined();
    store.remove(his, me);
    store.undoRun("r3", me);
    expect(store.schema().types.t_vino?.archived).toBe(true);
  });

  it("protects Boni's own types from anything but its code", () => {
    const { store } = fresh();
    const memory: TypeDef = {
      ...persona(),
      id: "memory",
      key: "memory",
      thirdParty: false,
      system: true,
    };
    expect(() => store.applySchema({ op: "create_type", type: memory }, agent("r4"))).toThrow(
      StoreError,
    );
    store.applySchema({ op: "create_type", type: memory }, { actor: "system" });
    expect(() =>
      store.create("memory", { f_nombre: { value: "guarda esto", label: MAIL } }, agent("r4")),
    ).toThrow(/own types/);
    expect(
      store.create(
        "memory",
        { f_nombre: { value: "preferencia", label: OWNER } },
        { actor: "system" },
      ).entity.type,
    ).toBe("memory");
  });

  it("searches titles, texts and bodies; the words are never search syntax", () => {
    const { store } = fresh();
    const a = store.create(
      "t_libro",
      {
        f_titulo: { value: "Cien años de ejemplo", label: OWNER },
        [BODY]: { value: "Lo leí en verano", label: OWNER },
      },
      me,
    );
    store.create("t_libro", { f_titulo: { value: "Otro libro", label: OWNER } }, me);
    expect(store.search("años")).toEqual([a.entity.id]);
    expect(store.search("verano")).toEqual([a.entity.id]);
    expect(store.search("eje")).toEqual([a.entity.id]); // prefixes
    for (const q of ['title" OR 1', "NEAR(a b)", "*", "f_titulo:x", '"', ""])
      expect(() => store.search(q), q).not.toThrow();
    store.remove(a.entity.id, me);
    expect(store.search("años")).toEqual([]);
    // Restored, it is found again; changed, by its new words only, with one entry in the index (task 137).
    store.restore(a.entity.id, me);
    expect(store.search("años")).toEqual([a.entity.id]);
    store.update(a.entity.id, { f_titulo: { value: "Mil noches", label: OWNER } }, me);
    expect(store.search("años")).toEqual([]);
    expect(store.search("noches")).toEqual([a.entity.id]);
    expect(store.readQuery("SELECT count(*) AS n FROM entities_fts")).toEqual([{ n: 2 }]);
  });

  it("finds those with every word in the title first, anywhere in it, accents and case aside (task 169)", () => {
    const { store } = fresh();
    const inText = store.create(
      "t_libro",
      {
        f_titulo: { value: "Notas sueltas", label: OWNER },
        [BODY]: { value: "Hablé con Ana Ejemplo de la reunión", label: OWNER },
      },
      me,
    );
    const inTitle = store.create(
      "t_libro",
      { f_titulo: { value: "Reunión TFG (Ana María Ejemplo Pérez)", label: OWNER } },
      me,
    );
    for (const q of ["ana ejemplo", "ANA EJEMPLO", "reunion ana", "(ana", "ejem an"])
      expect(store.search(q)[0], q).toBe(inTitle.entity.id);
    expect(store.search("ana ejemplo")).toEqual([inTitle.entity.id, inText.entity.id]);
    expect(store.search("ana ejemplo", { in: "title" })).toEqual([inTitle.entity.id]);
    expect(store.search("ana ejemplo", { limit: 1 })).toEqual([inTitle.entity.id]);
  });

  it("says what changed since a version", () => {
    const { store } = fresh();
    const v0 = store.version();
    const a = store.create("t_libro", { f_titulo: { value: "A", label: OWNER } }, me);
    const v1 = store.version();
    store.update(a.entity.id, { f_paginas: { value: 3, label: OWNER } }, me);
    const c = store.changesSince(v0);
    expect(c.entities.map((e) => e.entity.id)).toEqual([a.entity.id]);
    expect(c.schemaChanged).toBe(false);
    expect(store.changesSince(v1).entities[0]?.entity.version).toBe(2);
    expect(store.changesSince(store.version()).entities).toEqual([]);
  });

  it("runs read-only queries and refuses everything else", () => {
    const { store } = fresh();
    store.create(
      "t_libro",
      { f_titulo: { value: "A", label: OWNER }, f_paginas: { value: 120, label: OWNER } },
      me,
    );
    const rows = store.readQuery(
      "SELECT count(*) AS n, sum(json_extract(vals, '$.f_paginas')) AS p FROM entities WHERE type = ? AND deleted IS NULL",
      ["t_libro"],
    );
    expect(rows).toEqual([{ n: 1, p: 120 }]);
    expect(
      store.readQuery("SELECT entity FROM entities_fts WHERE entities_fts MATCH ?", ['"A"*']),
    ).toHaveLength(1);
    for (const sql of [
      "INSERT INTO entities (id, type, vals, created, updated, version) VALUES ('x','t',  '{}', 0, 0, 1)",
      "UPDATE entities SET vals = '{}'",
      "DELETE FROM entities",
      "DROP TABLE entities",
      "SELECT * FROM ops", // the log is not for views
      "PRAGMA user_version",
      "ATTACH DATABASE '/tmp/x.db' AS x",
      "SELECT load_extension('x')",
    ])
      expect(() => store.readQuery(sql), sql).toThrow();
    // And the store still writes normally afterwards.
    expect(
      store.create("t_libro", { f_titulo: { value: "B", label: OWNER } }, me).entity.version,
    ).toBe(1);
  });
});

describe("keys and backups", () => {
  it("seals and opens; a changed byte or another key fails", () => {
    const key = Buffer.alloc(32, 7);
    const box = seal(key, Buffer.from("hola"));
    expect(open(key, box).toString()).toBe("hola");
    const bad = Buffer.from(box);
    bad[bad.length - 1] = (bad[bad.length - 1] ?? 0) ^ 1;
    expect(() => open(key, bad)).toThrow();
    expect(() => open(Buffer.alloc(32, 8), box)).toThrow();
  });

  it("seals a file a megabyte at a time, in the same format open reads", () => {
    const key = Buffer.alloc(32, 7);
    const d = mkdtempSync(join(tmpdir(), "boni-seal-"));
    const plainBytes = Buffer.alloc(3 * (1 << 20) + 123, 5);
    plainBytes.write("principio", 0);
    writeFileSync(join(d, "in"), plainBytes);
    sealFile(key, join(d, "in"), join(d, "out"), "boni-backup");
    expect(open(key, readFileSync(join(d, "out")), "boni-backup").equals(plainBytes)).toBe(true);
    expect(() => open(key, readFileSync(join(d, "out")), "otra")).toThrow();
    // And back, a megabyte at a time too: the same bytes; a wrong key or a changed byte leaves no file at all.
    openFile(key, join(d, "out"), join(d, "back"), "boni-backup");
    expect(readFileSync(join(d, "back")).equals(plainBytes)).toBe(true);
    expect(() =>
      openFile(Buffer.alloc(32, 9), join(d, "out"), join(d, "bad"), "boni-backup"),
    ).toThrow();
    const changed = readFileSync(join(d, "out"));
    changed[2 * (1 << 20)] = (changed[2 * (1 << 20)] ?? 0) ^ 1;
    writeFileSync(join(d, "changed"), changed);
    expect(() => openFile(key, join(d, "changed"), join(d, "bad"), "boni-backup")).toThrow();
    expect(existsSync(join(d, "bad"))).toBe(false);
    expect(existsSync(join(d, "bad.partial"))).toBe(false);
    rmSync(d, { recursive: true, force: true });
  });

  it("gives each user a stable data key that is only stored wrapped, and only opens as that user's", () => {
    const shelf = new Map<string, Buffer>();
    const wrapped: WrappedKeys = {
      get: (u) => shelf.get(u) ?? null,
      put: (u, w) => void shelf.set(u, w),
    };
    const keys = wrappedKeyProvider(Buffer.alloc(32, 1), wrapped);
    const a = keys.dataKey("u1");
    expect(keys.dataKey("u1").equals(a)).toBe(true);
    expect(keys.dataKey("u2").equals(a)).toBe(false);
    expect(shelf.get("u1")?.includes(a)).toBe(false); // never stored in the clear
    shelf.set("u2", shelf.get("u1") as Buffer); // someone swaps the wrapped keys
    expect(() => keys.dataKey("u2")).toThrow();
  });

  it("backs up encrypted and restores to a store that opens with the same data", () => {
    const { store, dir } = fresh();
    store.create("t_libro", { f_titulo: { value: "Título muy reconocible", label: OWNER } }, me);
    const key = Buffer.alloc(32, 3);
    const file = join(dir, "backup.bin");
    store.backupTo(file, key);
    expect(readFileSync(file).includes(Buffer.from("Título muy reconocible"))).toBe(false);
    const restored = join(mkdtempSync(join(tmpdir(), "boni-restore-")), "boni.db");
    dirs.push(join(restored, ".."));
    restoreBackup(file, key, restored);
    const again = openUserStore(restored);
    stores.push(again);
    expect(again.list("t_libro").map((e) => e.entity.values.f_titulo)).toEqual([
      "Título muy reconocible",
    ]);
    expect(() => restoreBackup(file, Buffer.alloc(32, 4), join(dir, "nope.db"))).toThrow();
  });
});

describe("the agent's journal", () => {
  it("keeps runs, their steps and model calls, and the read-only queries cannot reach them", () => {
    const { store } = fresh();
    const j = store.journal;
    j.startRun({ id: "r1", turn: "t1", origin: "turn", device: "portatil", started: 1 });
    j.step({
      run: "r1",
      step: "a",
      kind: "call",
      decision: "allow",
      rule: "P1",
      detail: { tool: "x" },
      at: 2,
    });
    j.step({
      run: "r1",
      step: "b",
      kind: "call",
      decision: "deny",
      rule: "P2",
      detail: null,
      at: 3,
    });
    j.modelCall({
      run: "r1",
      role: "planner",
      provider: "fake",
      model: "m",
      promptHash: "h",
      request: { a: 1 },
      response: { b: 2 },
      usage: { input: 1, output: 1 },
      at: 2,
    });
    j.finishRun("r1", "done", { version: 1 }, 4);
    expect(j.run("r1")).toMatchObject({ status: "done", plan: { version: 1 }, finished: 4 });
    expect(j.steps("r1").map((s) => [s.seq, s.rule])).toEqual([
      [1, "P1"],
      [2, "P2"],
    ]);
    expect(j.modelCalls("r1")[0]?.request).toEqual({ a: 1 });
    // Prompts and answers are not for views or plans.
    expect(() => store.readQuery("SELECT * FROM model_calls")).toThrow();
    expect(() => store.readQuery("SELECT * FROM proposals")).toThrow();
  });

  it("uses a confirmation once, for its hash, before it expires", () => {
    const { store } = fresh();
    const j = store.journal;
    j.addConfirmation({ id: "c1", run: "r1", tool: "x", hash: "h1", view: {}, expires: 100 });
    expect(j.useConfirmation("c1", "otro", 10)).toBe(false);
    expect(j.useConfirmation("c1", "h1", 10)).toBe(true);
    expect(j.useConfirmation("c1", "h1", 11)).toBe(false);
    j.addConfirmation({ id: "c2", run: "r1", tool: "x", hash: "h2", view: {}, expires: 100 });
    expect(j.useConfirmation("c2", "h2", 100)).toBe(false);
  });

  it("keeps proposals and daily budgets", () => {
    const { store } = fresh();
    const j = store.journal;
    j.addProposal({
      id: "p1",
      run: "r1",
      tool: "x",
      args: { a: 1 },
      view: null,
      sources: ["mail:m1"],
      created: 1,
    });
    expect(j.proposals("pending").map((p) => p.id)).toEqual(["p1"]);
    j.setProposal("p1", "rejected", 2);
    expect(j.proposals("pending")).toEqual([]);
    expect(j.proposal("p1")?.status).toBe("rejected");
    j.spend("2026-10-20", "reader", 2);
    j.spend("2026-10-20", "reader", 1);
    expect(j.spent("2026-10-20", "reader")).toBe(3);
    expect(j.spent("2026-10-21", "reader")).toBe(0);
  });

  it("keeps the decisions Boni took, with what the owner made of them (docs/fiabilidad.md)", () => {
    const { store } = fresh();
    const j = store.journal;
    const d = { run: "r1", area: "choice", cost: "A" as const, p: 0.8, outcome: "do" as const };
    j.addDecision({ ...d, id: "d1", detail: { options: 2 }, at: 1 });
    j.addDecision({ ...d, id: "d2", area: "fill", detail: { field: "prioridad" }, at: 2 });
    j.addDecision({ ...d, id: "d3", run: "r2", p: 0.4, outcome: "nothing", detail: null, at: 3 });
    expect(j.decisionsOf("r1").map((x) => [x.id, x.area, x.result])).toEqual([
      ["d1", "choice", null],
      ["d2", "fill", null],
    ]);
    j.setDecisionResult("d1", "right", 9);
    j.setDecisionResult("d1", "wrong", 10); // the first result stays
    expect(j.decisions("choice").map((x) => [x.id, x.result, x.resultAt])).toEqual([
      ["d1", "right", 9],
      ["d3", null, null],
    ]);
    expect(j.decisions("choice", 1).map((x) => x.id)).toEqual(["d3"]);
  });
});

describe("two processes on one store", () => {
  it("a write waits while another connection holds the lock, instead of failing", async () => {
    const { store, dir } = fresh();
    const { Worker } = await import("node:worker_threads");
    const path = join(dir, "boni.db");
    // Another connection (in its own thread, as the import would be) takes the write lock for a moment.
    const worker = new Worker(
      `const { DatabaseSync } = require("node:sqlite");
       const { parentPort, workerData } = require("node:worker_threads");
       const db = new DatabaseSync(workerData);
       db.exec("BEGIN IMMEDIATE");
       parentPort.postMessage("locked");
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
       db.exec("COMMIT");
       db.close();`,
      { eval: true, workerData: path },
    );
    await new Promise((r) => worker.once("message", r));
    const t0 = clock();
    const e = store.create("t_libro", { f_titulo: { value: "Espera", label: OWNER } }, me);
    expect(clock() - t0).toBeGreaterThanOrEqual(200);
    expect(store.get(e.entity.id)?.entity.values.f_titulo).toBe("Espera");
    await worker.terminate();
  });

  it("a connection opened only to read sees what the other writes and can write nothing, nor make or migrate a store (A-56)", () => {
    const { store, dir } = fresh();
    const path = join(dir, "boni.db");
    const reader = openUserStore(path, { readOnly: true });
    const e = store.create("t_libro", { f_titulo: { value: "Leído", label: OWNER } }, me);
    expect(reader.get(e.entity.id)?.entity.values.f_titulo).toBe("Leído");
    const write = () => reader.create("t_libro", { f_titulo: { value: "No", label: OWNER } }, me);
    expect(write).toThrow(/readonly/);
    // The kept sums are read as they are: what is not counted yet waits for who writes.
    expect(reader.audit.storage().types).toHaveLength(1);
    store.audit.storageCatchUp(Number.POSITIVE_INFINITY);
    expect(reader.audit.storage()).toEqual(store.audit.storage());
    reader.close();
    expect(() => openUserStore(join(dir, "none.db"), { readOnly: true })).toThrow();
    expect(existsSync(join(dir, "none.db"))).toBe(false);
    const db = new DatabaseSync(path);
    db.exec("PRAGMA user_version = 1");
    db.close();
    expect(() => openUserStore(path, { readOnly: true })).toThrow(/earlier version/);
  });

  it("DT-36 · what a thread reads one thing after another is the store at one moment, its schema too, and the next time it is the store as it is then", () => {
    const { store, dir } = fresh();
    const reader = openUserStore(join(dir, "boni.db"), { readOnly: true });
    const book = (title: string) =>
      store.create("t_libro", { f_titulo: { value: title, label: OWNER } }, me).entity.id;
    const first = book("Uno");
    reader.still(() => {
      expect(reader.list("t_libro")).toHaveLength(1);
      book("Dos");
      store.update(first, { f_titulo: { value: "Otro", label: OWNER } }, me);
      const type = store.schema().types.t_libro as TypeDef;
      store.applySchema(
        { op: "create_type", type: { ...type, id: "t_x", key: "x", name: "X" } },
        me,
      );
      expect(reader.list("t_libro").map((e) => e.entity.values.f_titulo)).toEqual(["Uno"]);
      expect(reader.schema().types.t_x).toBeUndefined();
    });
    reader.still(() => {
      expect(reader.list("t_libro").map((e) => e.entity.values.f_titulo)).toEqual(["Otro", "Dos"]);
      expect(reader.schema().types.t_x?.name).toBe("X");
    });
    // One that fails leaves no moment held: the next one is a new one.
    expect(() =>
      reader.still(() => {
        throw new Error("ejemplo");
      }),
    ).toThrow("ejemplo");
    book("Tres");
    expect(reader.still(() => reader.list("t_libro"))).toHaveLength(3);
    reader.close();
  });
});

describe("collections as classes (docs/clases.md; D-11, D-12, A-06)", () => {
  const field = (
    id: string,
    name: string,
    type: "text" | "date" | "checkbox" | "number" = "text",
  ) => ({
    id,
    key: id.slice(2),
    name,
    type,
    label: OWNER,
  });
  const make = (store: UserStore) => {
    const t = (id: string, fields: ReturnType<typeof field>[], parent?: string): TypeDef => ({
      id,
      key: id.slice(2),
      name: id.slice(2),
      fields,
      titleField: "f_titulo",
      sensitivity: "personal",
      schemaVersion: 1,
      label: OWNER,
      ...(parent ? { parent } : {}),
    });
    store.applySchema(
      {
        op: "create_type",
        type: t("t_agenda", [field("f_titulo", "Título"), field("f_fecha", "Fecha", "date")]),
      },
      me,
    );
    store.applySchema(
      {
        op: "create_type",
        type: t("t_tarea", [field("f_hecha", "Hecha", "checkbox")], "t_agenda"),
      },
      me,
    );
    store.applySchema(
      { op: "create_type", type: t("t_evento", [field("f_lugar", "Lugar")], "t_agenda") },
      me,
    );
    const w = (v: unknown) => ({ value: v as never, label: OWNER });
    const tarea = store.create(
      "t_tarea",
      { f_titulo: w("Entregar actas"), f_fecha: w("2026-10-29"), f_hecha: w(false) },
      me,
    );
    const evento = store.create(
      "t_evento",
      { f_titulo: w("Clase"), f_fecha: w("2026-10-28"), f_lugar: w("Aula 1") },
      me,
    );
    return { tarea, evento };
  };

  it("a mother's list includes her daughters' records, and a change to her schema reaches them, also after reopening", () => {
    const { store, dir } = fresh();
    make(store);
    expect(store.list("t_agenda")).toHaveLength(0);
    expect(store.list("t_agenda", { deep: true }).map((s) => s.entity.values.f_titulo)).toEqual([
      "Entregar actas",
      "Clase",
    ]);
    expect(store.entities("t_agenda", { deep: true })).toHaveLength(2);
    store.applySchema(
      {
        op: "rename_field",
        type: "t_agenda",
        field: "f_fecha",
        key: "dia",
        name: "Día",
        label: OWNER,
      },
      me,
    );
    // Another connection reads the branch as it was written.
    const again = openUserStore(join(dir, "boni.db"));
    stores.push(again);
    expect(again.schema().types.t_tarea?.fields.find((f) => f.id === "f_fecha")?.name).toBe("Día");
  });

  it("a record moved to another collection keeps its id and the values both share; undo puts back the rest", () => {
    const { store } = fresh();
    const { tarea } = make(store);
    const moved = store.retype(tarea.entity.id, "t_evento", me);
    expect(moved.entity.id).toBe(tarea.entity.id);
    expect(moved.entity.type).toBe("t_evento");
    expect(moved.entity.values).toEqual({ f_titulo: "Entregar actas", f_fecha: "2026-10-29" });
    const seq = store.version();
    store.undo(seq, me);
    const back = store.get(tarea.entity.id);
    expect(back?.entity.type).toBe("t_tarea");
    expect(back?.entity.values).toMatchObject({ f_hecha: false });
    expect(back?.labels.f_hecha?.integrity).toBe("user");
  });

  it("A-63 · says which collections changed since a version, and when each did last", () => {
    const { store } = fresh();
    const { tarea } = make(store);
    const id = tarea.entity.id;
    const from = store.version();
    expect(store.touchedSince(from)).toEqual({});
    store.update(id, { f_titulo: { value: "Actas", label: OWNER } }, me);
    expect(store.touchedSince(from)).toEqual({ t_tarea: from + 1 });
    // Moved, it left the one it was in; back with Undo, the other.
    store.retype(id, "t_evento", me);
    expect(store.touchedSince(from + 1)).toEqual({ t_tarea: from + 2, t_evento: from + 2 });
    store.undo(from + 2, me);
    expect(store.touchedSince(from + 2)).toEqual({ t_tarea: from + 3, t_evento: from + 3 });
    // To the trash, back, and there for good.
    store.remove(id, me);
    store.restore(id, me);
    store.remove(id, me);
    const gone = store.version();
    expect(store.touchedSince(from + 3)).toEqual({ t_tarea: gone });
    store.purge([id], me);
    expect(store.touchedSince(gone)).toEqual({ t_tarea: store.version() });
    expect(store.touchedSince(store.version())).toEqual({});
  });

  it("a rehearsal gives what it saw and leaves nothing written, by itself or in the middle of a batch", () => {
    const { store } = fresh();
    const { tarea } = make(store);
    const id = tarea.entity.id;
    const title = () => store.get(id)?.entity.values.f_titulo;
    const was = title();
    const from = store.version();
    const field = {
      id: "f_lugar",
      key: "lugar",
      name: "Lugar",
      type: "text",
      label: OWNER,
    } as const;
    const has = () => store.schema().types.t_tarea?.fields.some((f) => f.id === field.id);
    const rehearsed = () =>
      store.rehearse(() => {
        store.applySchema({ op: "add_field", type: "t_tarea", field }, me);
        store.update(id, { f_titulo: { value: "Ensayo", label: OWNER } }, me);
        return [title(), has()];
      });
    expect(rehearsed()).toEqual(["Ensayo", true]);
    expect([title(), has(), store.version()]).toEqual([was, false, from]);
    store.batch(() => {
      store.update(id, { f_titulo: { value: "Actas", label: OWNER } }, me);
      expect(rehearsed()).toEqual(["Ensayo", true]);
      expect(() =>
        store.rehearse(() => {
          store.update(id, { f_titulo: { value: "No", label: OWNER } }, me);
          throw new Error("no");
        }),
      ).toThrow("no");
      expect([title(), has()]).toEqual(["Actas", false]);
    });
    expect([title(), has(), store.version()]).toEqual(["Actas", false, from + 1]);
  });

  it("a batch is one transaction: another connection sees all of it at once, and an error takes all of it back", () => {
    const { store, dir } = fresh();
    const { tarea } = make(store);
    const other = openUserStore(join(dir, "boni.db"));
    stores.push(other);
    store.batch(() => {
      store.retype(tarea.entity.id, "t_evento", me);
      // Not yet for anyone else.
      expect(other.get(tarea.entity.id)?.entity.type).toBe("t_tarea");
      store.update(tarea.entity.id, { f_titulo: { value: "Actas", label: OWNER } }, me);
    });
    expect(other.get(tarea.entity.id)?.entity).toMatchObject({
      type: "t_evento",
      values: { f_titulo: "Actas" },
    });
    expect(() =>
      store.batch(() => {
        store.applySchema(
          {
            op: "add_field",
            type: "t_agenda",
            field: { id: "f_lugar", key: "lugar", name: "Lugar", type: "text", label: OWNER },
          },
          me,
        );
        store.update(tarea.entity.id, { f_titulo: { value: "Otra", label: OWNER } }, me);
        throw new Error("no");
      }),
    ).toThrow("no");
    expect(store.get(tarea.entity.id)?.entity.values.f_titulo).toBe("Actas");
    expect(store.schema().types.t_agenda?.fields.some((f) => f.id === "f_lugar")).toBe(false);
  });

  it("a relation to a mother takes the records of her whole branch, and only those (D-18)", () => {
    const { store } = fresh();
    const { tarea, evento } = make(store);
    store.applySchema(
      {
        op: "add_field",
        type: "t_tarea",
        field: {
          id: "f_sigue",
          key: "sigue",
          name: "Sigue a",
          type: "relation",
          relation: { target: "t_agenda", many: true },
          label: OWNER,
        },
      },
      me,
    );
    const w = (v: unknown) => ({ value: v as never, label: OWNER });
    store.update(tarea.entity.id, { f_sigue: w([evento.entity.id]) }, me);
    expect(store.get(tarea.entity.id)?.entity.values.f_sigue).toEqual([evento.entity.id]);
    const otra = store.create("t_persona", { f_nombre: w("Ana Ejemplo") }, me);
    expect(() => store.update(tarea.entity.id, { f_sigue: w([otra.entity.id]) }, me)).toThrow(
      /no t_agenda/,
    );
  });

  it("misfit says why a value would be refused, as create and update do, and writes nothing (task 249)", () => {
    const { store } = fresh();
    const { tarea } = make(store);
    store.applySchema(
      {
        op: "add_field",
        type: "t_tarea",
        field: {
          id: "f_quien",
          key: "quien",
          name: "Quién",
          type: "relation",
          relation: { target: "t_persona", many: false },
          label: OWNER,
        },
      },
      me,
    );
    const w = (v: unknown) => ({ value: v as never, label: OWNER });
    const ana = store.create("t_persona", { f_nombre: w("Ana Ejemplo") }, me).entity.id;
    const before = store.version();
    expect(store.misfit("t_tarea", "f_quien", ana)).toBeNull();
    expect(store.misfit("t_tarea", "f_quien", null)).toBeNull();
    expect(store.misfit("t_tarea", "f_quien", "")).toMatch(/id/);
    expect(store.misfit("t_tarea", "f_quien", tarea.entity.id)).toMatch(/no t_persona/);
    expect(store.misfit("t_tarea", "f_titulo", 7)).toMatch(/text/);
    expect(store.misfit("t_tarea", "f_nadie", "x")).toMatch(/no field/);
    expect(store.version()).toBe(before);
    // One the record already pointed to stays good for it once it is in the trash, and for no other record.
    store.update(tarea.entity.id, { f_quien: w(ana) }, me);
    store.remove(ana, me);
    expect(store.misfit("t_tarea", "f_quien", ana, tarea.entity.id)).toBeNull();
    expect(store.misfit("t_tarea", "f_quien", ana)).toMatch(/no t_persona/);
  });

  it("a daughter is at least as closed to the AI as her mother", () => {
    const { store } = fresh();
    make(store);
    expect(store.aiAccess()).toEqual({});
    store.setAiAccess("t_agenda", "opaque", "portatil");
    expect(store.aiAccess()).toMatchObject({
      t_agenda: "opaque",
      t_tarea: "opaque",
      t_evento: "opaque",
    });
    store.setAiAccess("t_evento", "private", "portatil");
    expect(store.aiAccess()).toMatchObject({ t_tarea: "opaque", t_evento: "private" });
  });
});

describe("what runs when a store closes (onClose, task 123)", () => {
  it("runs before the database closes: a callback can still read the store", () => {
    const store = openUserStore(":memory:");
    const seen: number[] = [];
    store.onClose(() => seen.push(store.version()));
    store.close();
    expect(seen).toEqual([0]);
    expect(() => store.version()).toThrow(/not open/);
  });

  it("a callback taken back does not run", () => {
    const store = openUserStore(":memory:");
    const ran: string[] = [];
    const off = store.onClose(() => ran.push("taken back"));
    store.onClose(() => ran.push("kept"));
    off();
    store.close();
    expect(ran).toEqual(["kept"]);
  });

  it("a callback that throws stops neither the others nor the close, and its error comes out of close()", () => {
    const store = openUserStore(":memory:");
    const ran: string[] = [];
    store.onClose(() => ran.push("first"));
    store.onClose(() => {
      throw new Error("a callback failed");
    });
    store.onClose(() => ran.push("last"));
    expect(() => store.close()).toThrow("a callback failed");
    expect(ran).toEqual(["first", "last"]);
    expect(() => store.version()).toThrow(/not open/);
  });

  it("several that throw come out together, once the database is closed", () => {
    const store = openUserStore(":memory:");
    store.onClose(() => {
      throw new Error("one");
    });
    store.onClose(() => {
      throw new Error("two");
    });
    let caught: unknown;
    try {
      store.close();
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AggregateError);
    expect((caught as AggregateError).errors.map((e) => (e as Error).message)).toEqual([
      "one",
      "two",
    ]);
    expect(() => store.version()).toThrow(/not open/);
  });

  it("on a store already closed, nothing is kept: there is no close left to run at", () => {
    const store = openUserStore(":memory:");
    store.close();
    let ran = false;
    const off = store.onClose(() => {
      ran = true;
    });
    expect(() => off()).not.toThrow();
    // A second close throws, as it always did; what was registered after the first one does not run.
    expect(() => store.close()).toThrow(/not open/);
    expect(ran).toBe(false);
  });
});

describe("the search index at the owner's volume (task 137, A-15)", () => {
  /** A collection shaped like his tasks: a title and a long note, ids made by the store. */
  const tarea = (): TypeDef => ({
    id: "t_tarea",
    key: "tarea",
    name: "Tarea",
    fields: [
      { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
      { id: "f_notas", key: "notas", name: "Notas", type: "longtext", label: OWNER },
      { id: "f_hecha", key: "hecha", name: "Hecha", type: "checkbox", label: OWNER },
    ],
    titleField: "f_titulo",
    sensitivity: "personal",
    schemaVersion: 1,
    label: OWNER,
  });
  const NOTE =
    "Revisar el informe de la semana con el equipo y preparar la reunión del lunes. ".repeat(4);
  function filled(n: number): { store: UserStore; dir: string; ids: string[] } {
    const dir = mkdtempSync(join(tmpdir(), "boni-store-"));
    dirs.push(dir);
    const store = openUserStore(join(dir, "boni.db"));
    stores.push(store);
    store.applySchema({ op: "create_type", type: tarea() }, me);
    const ids = store.batch(() =>
      Array.from(
        { length: n },
        (_, i) =>
          store.create(
            "t_tarea",
            {
              f_titulo: { value: `Tarea ${i} del proyecto`, label: OWNER },
              f_notas: { value: `${NOTE}${i}`, label: OWNER },
            },
            me,
          ).entity.id,
      ),
    );
    return { store, dir, ids };
  }
  /** With BONI_TIMINGS set to a file, each time measured is written there (as box.test.ts does). */
  const timing = (what: string, ms: number) => {
    if (process.env.BONI_TIMINGS)
      appendFileSync(process.env.BONI_TIMINGS, `${what}: ${ms.toFixed(3)} ms\n`);
  };
  const median = (xs: number[]) =>
    [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)] as number;
  /**
   * The time per row of 1,000 changes of one step in one transaction, as a run saves them: the median of three
   * batches, since one commit of a thousand rows may or may not pay for SQLite's checkpoint of its log.
   */
  function inOneBatch(store: UserStore, ids: string[], run: string): number {
    const times = [0, 1, 2].map((k) => {
      const start = clock();
      store.batch(() => {
        for (let i = 0; i < 1000; i++)
          store.update(
            ids[i] as string,
            { f_notas: { value: `${run} ${k} ${i}`, label: OWNER } },
            agent(run),
          );
      });
      return (clock() - start) / 1000;
    });
    return median(times);
  }
  /**
   * 301 saves each in its own transaction, as a person saves in the app: the median of their times, on the clock (a
   * save waits on the disk), the heap settled once before them (task 182).
   */
  function oneByOne(store: UserStore, ids: string[]): number {
    let i = 0;
    return measure(
      () => {
        store.update(
          ids[1000 + i] as string,
          { f_notas: { value: `a mano ${i}`, label: OWNER } },
          me,
        );
        i++;
      },
      { on: "clock", runs: 301, settle: "once" },
    ).ms;
  }

  it("A-15 · saving a record costs the same in a store of 3,000 records as in one of 12,000: a write finds its entry in the index by its rowid, never by reading the whole index", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const small = filled(3000);
    const large = filled(12_000);
    // Each side is the best of five repetitions: a median under a millisecond is one sample, and one slow sample
    // (a flush of the disk, another process) decided the comparison (task 155). The bounds are as they were.
    const best = (once: () => number) => Math.min(...[0, 1, 2, 3, 4].map(() => once()));
    // A record saved alone, the two stores taken in turns: what slows the disk or the machine for a while falls on
    // both sides alike, not on the one measured second (task 161).
    const rounds = [0, 1, 2, 3, 4].map(() => [
      oneByOne(small.store, small.ids),
      oneByOne(large.store, large.ids),
    ]);
    const single = [
      Math.min(...rounds.map((r) => r[0] as number)),
      Math.min(...rounds.map((r) => r[1] as number)),
    ] as const;
    const batched = [
      best(() => inOneBatch(small.store, small.ids, "r1")),
      best(() => inOneBatch(large.store, large.ids, "r1")),
    ] as const;
    timing("task 137 · a record saved alone (median, best of 5), 3,000 records", single[0]);
    timing("task 137 · a record saved alone (median, best of 5), 12,000 records", single[1]);
    timing("task 137 · a row of a batch of 1,000, 3,000 records", batched[0]);
    timing("task 137 · a row of a batch of 1,000, 12,000 records", batched[1]);
    // Measured on the laptop with the queue held (task 137), before: alone 1.5 ms at 3,000 and 29.5 ms at 12,000,
    // in a batch 1.2 and 4.2 ms a row, because a write read the whole index.
    under(single[1], 3, "clock", "a record saved alone in a store of 12,000 records");
    under(
      single[1],
      2 * single[0] + 0.2,
      "clock",
      "a record saved alone among 12,000 against among 3,000",
    );
    under(
      batched[1],
      2 * batched[0] + 0.2,
      "clock",
      "a row of a batch among 12,000 against among 3,000",
    );
    under(batched[1], 2, "clock", "a row of a batch of 1,000 in a store of 12,000 records");
    // Still one entry per record, found by its new words.
    expect(large.store.readQuery("SELECT count(*) AS n FROM entities_fts")).toEqual([
      { n: 12_000 },
    ]);
    expect(large.store.search("r1 2 999")).toContain(large.ids[999]);
    // Undone, the run's words leave the index and the entry stays one per record.
    large.store.undoRun("r1", me);
    expect(large.store.search("r1 2 999")).toEqual([]);
    expect(large.store.readQuery("SELECT count(*) AS n FROM entities_fts")).toEqual([
      { n: 12_000 },
    ]);
  });

  it("migration 31 indexes a store of 12,000 records by rowid in one pass, keeps its search, and leaves one entry per record", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const { store, dir, ids } = filled(12_000);
    stores.splice(stores.indexOf(store), 1);
    store.close();
    // As the store was before migration 31, with an entry twice (none should be): the newest one stays.
    const db = new DatabaseSync(join(dir, "boni.db"));
    db.exec("DROP TRIGGER entities_said; DROP TABLE fts_rows; PRAGMA user_version = 30");
    db.prepare("INSERT INTO entities_fts (entity, title, text) VALUES (?, ?, ?)").run(
      ids[7] as string,
      "Tarea 7 del proyecto",
      "repetida",
    );
    db.close();
    const start = clock();
    const again = openUserStore(join(dir, "boni.db"));
    const took = clock() - start;
    stores.push(again);
    timing("task 137 · migration 31 over 12,000 records", took);
    under(took, 2000, "clock", "migration 31 over a store of 12,000 records");
    expect(again.readQuery("SELECT count(*) AS n FROM entities_fts")).toEqual([{ n: 12_000 }]);
    expect(again.search("repetida")).toEqual([ids[7]]);
    expect(again.search("proyecto", { limit: 20_000 })).toHaveLength(12_000);
    // A write after it replaces its record's entry instead of adding one.
    again.update(ids[7] as string, { f_titulo: { value: "Otra cosa", label: OWNER } }, me);
    expect(again.search("repetida")).toEqual([]);
    expect(again.search("otra")).toEqual([ids[7]]);
    expect(again.readQuery("SELECT count(*) AS n FROM entities_fts")).toEqual([{ n: 12_000 }]);
  });
});
