// @vitest-environment node
/**
 * A device's copy against the server that makes it (docs/datos.md §11): after any life of the data, with answers lost on
 * the way, what is read and found on the device is what the server says, or it is said that it is not here.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textMark } from "@boni/views";
import { describe, expect, it, vi } from "vitest";
import { OfflineCopy } from "./device.ts";
import {
  begun,
  cleared,
  copyNow,
  keepAnswer,
  keepSent,
  noteOpened,
  stateOf,
  titlesById,
} from "./keep.ts";
import { fromCopy, NotHere, Reader, type Wrote } from "./reader.ts";
import { CopySearch, type FoundHere } from "./search.ts";
import { sentBy } from "./sent.ts";
import { type Ended, MOST, Sync, type SyncOver } from "./sync.ts";
import { memoryTables, TABLES, type Tables } from "./tables.ts";

// The server's own code, by its path: this package does not depend on it, and its types are of another world.
// biome-ignore lint/suspicious/noExplicitAny: see above
const load = (path: string): Promise<any> =>
  import(/* @vite-ignore */ new URL(`../../../../${path}`, import.meta.url).pathname);
const { changeMade, MADE_FILE } = createRequire(import.meta.url)("../../../boni-desktop/made.cjs");
const { openUserStore, BODY } = await load("packages/store/src/index.ts");
const { ensureSystemTypes } = await load("packages/agent/src/index.ts");
const { label } = await load("packages/entities/src/index.ts");
const copy = await load("apps/server/src/copy.ts");
const data = await load("apps/server/src/data.ts");
const { relatedTo, foundRows, titledRows } = await load("apps/server/src/related.ts");
const { listPages, getPage, createPage, updatePage } = await load("apps/server/src/pages.ts");
const { typesShown } = await load("apps/server/src/typeList.ts");
const { computeBlocks, blockRowsOf } = await load("apps/server/src/blocks.ts");
// biome-ignore lint/suspicious/noExplicitAny: the server's store
type Store = any;
// biome-ignore lint/suspicious/noExplicitAny: an answer, looked at field by field
type Any = any;

const L = label("user", "personal", [{ kind: "turn", id: "t1" }]);
const me = { actor: "user", device: "portatil" };
const w = (value: unknown) => ({ value, label: L });
const who = { device: "portatil", mailType: null, zone: "Europe/Madrid" };
const NOW = Date.UTC(2026, 11, 20, 12);
const field = (id: string, name: string, type: string, more = {}) => ({
  id,
  key: id.slice(2),
  name,
  type,
  label: L,
  ...more,
});
const collection = (id: string, name: string, fields: unknown[] = [], more = {}) => ({
  id,
  key: id.slice(2),
  name,
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: L,
  fields: [field("f_titulo", "Título", "text"), ...fields],
  ...more,
});
function filled(): Store {
  let at = NOW - 1e9;
  const s = openUserStore(":memory:", { now: () => (at += 10) });
  ensureSystemTypes(s);
  for (const type of [
    collection("t_proyecto", "Proyectos"),
    collection("t_obra", "Obras", [], { parent: "t_proyecto", titleField: "f_titulo" }),
    collection("t_tarea", "Tareas", [
      field("f_nota", "Nota", "longtext"),
      field("f_dia", "Día", "date"),
      field("f_proyecto", "Proyecto", "relation", {
        relation: { target: "t_proyecto", many: false },
      }),
    ]),
    collection("t_correo", "Correos", [field("f_de", "De", "text")]),
  ])
    s.applySchema({ op: "create_type", type }, { actor: "user" });
  return s;
}
const add = (s: Store, type: string, title: string, more: Record<string, unknown> = {}): string =>
  s.create(
    type,
    {
      f_titulo: w(title),
      ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k === "text" ? BODY : k, w(v)])),
    },
    me,
  ).entity.id;

/** A device over the server's own `copyRead`; `line` false: its answers do not arrive. */
function device(s: () => Store, o: Partial<SyncOver> = {}) {
  const tables = o.tables ?? memoryTables();
  const asks = { ...who, external: [] as string[] };
  const net = { line: () => true as boolean, status: 200, asked: [] as string[] };
  const waiting: Wrote[] = [];
  const reader = new Reader(tables, () => waiting);
  const sync = new Sync({
    tables,
    ask: async (query) => {
      net.asked.push(query);
      if (net.status !== 200) return { status: net.status, body: {} };
      const q = copy.copyAsked(new URL(query, "http://boni.invalid").searchParams);
      const body = JSON.parse(JSON.stringify(copy.copyRead(s(), q, asks)));
      return net.line() ? { status: 200, body } : null;
    },
    may: () => true,
    out: () => false,
    now: () => NOW,
    alone: (fn) => fn(),
    told: () => undefined,
    ...o,
  });
  const read = async (method: string, path: string, body?: unknown) =>
    // biome-ignore lint/suspicious/noExplicitAny: compared whole with the server's
    (await fromCopy(reader, method, path, body, NOW)).body as any;
  const find = async (q: string) => {
    let last: FoundHere | null = null;
    await new CopySearch(reader).search(
      q,
      (f) => (last = f),
      () => true,
    );
    return last as unknown as FoundHere;
  };
  return { tables, net, waiting, reader, sync, read, find, asks };
}
type Device = ReturnType<typeof device>;

/** The same lives each time: a failure is the same one again. */
const random = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};
const byId = <T extends { id: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.id.localeCompare(b.id));
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

const BLOCKS = [
  { id: "b1", type: "number", collection: "t_tarea", measure: "count" },
  { id: "b2", type: "bars", collection: "t_tarea", measure: "count", groupBy: "f_proyecto" },
];
const clock = { today: "2026-12-20", zone: "Europe/Madrid", device: "portatil", now: NOW };

/** Everything the app asks to read, asked of both. */
async function same(d: Device, s: Store, words: string[]) {
  const types = plain(typesShown(s, null)).map((t: Record<string, unknown>) => t);
  expect((await d.read("GET", "api/data/types")).types).toEqual(
    types.filter((t: { system?: boolean }) => !t.system),
  );
  const tree = plain(data.treeOf(s));
  const mine = await d.read("GET", "api/data/tree");
  expect({ ...mine, notes: byId(mine.notes) }).toEqual({
    collections: tree.collections.map(({ level: _, ...c }: { level: string }) => c),
    notes: byId(tree.notes),
  });
  for (const type of ["t_proyecto", "t_obra", "t_tarea", "t_correo"]) {
    if (s.schema().types[type].archived) continue;
    const { ghosts: _, ...there } = plain(data.listRows(s, type));
    const got = await d.read("GET", `api/data/types/${type}/rows`);
    expect({ rows: got.rows, titles: got.titles, total: got.total }).toEqual({
      rows: there.rows,
      titles: there.titles,
      total: there.total,
    });
    expect([...(got.purged ?? [])].sort()).toEqual([...(there.purged ?? [])].sort());
    for (const r of there.rows) {
      const { bodyMark: _m, ...row } = plain(data.getRow(s, r.id));
      expect((await d.read("GET", `api/data/rows/${r.id}`)).row).toEqual(row);
      const { missing, ...rel } = await d.read("GET", `api/data/rows/${r.id}/related`);
      expect([missing, rel]).toEqual([[], plain(relatedTo(s, r.id))]);
    }
  }
  const pages = plain(listPages(s));
  expect((await d.read("GET", "api/pages")).pages).toEqual(pages);
  for (const p of pages.slice(0, 3))
    expect((await d.read("GET", `api/pages/${p.id}`)).page).toEqual(plain(getPage(s, p.id)));
  const there = plain(computeBlocks(s, { blocks: BLOCKS }, clock)).results;
  expect((await d.read("POST", "api/data/blocks", { blocks: BLOCKS })).results).toEqual(there);
  const block = {
    id: "b3",
    type: "database",
    source: "t_tarea",
    view: { filter: [{ field: "f_titulo", op: "contains", value: "1" }] },
  };
  const table = plain(blockRowsOf(s, { block }, clock));
  const got = await d.read("POST", "api/data/blocks/rows", { block });
  expect([got.rows, got.total, got.titles]).toEqual([table.rows, table.total, table.titles]);
  for (const q of words) {
    const found = await d.find(q);
    expect([found.missing, found.more]).toEqual([[], false]);
    const all = plain(foundRows(s, q)).rows as { id: string }[];
    // The server ranks; here the titles go first and then the last changed: which they are is the same.
    if (all.length < 30) expect(byId(found.rows)).toEqual(byId(all as never));
    else expect(found.rows).toHaveLength(30);
    const named = plain(titledRows(s, q));
    // And that it is this device's, which knows no title of before (task 341).
    const here = await d.read("GET", `api/data/titled?title=${encodeURIComponent(q)}`);
    expect(here).toEqual({ ...named, here: true });
  }
}

const WORDS = ["Reunión", "dentista", "pingüino", "año", "café", "ÁRBOL", "mano", "maño"];

/** The list the desktop's process keeps (apps/boni-desktop/made.cjs), in these files. */
function madeList(files: Map<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "boni-made-"));
  const file = join(dir, MADE_FILE);
  return (ops: readonly unknown[]): unknown[] => {
    rmSync(file, { force: true });
    const kept = files.get(MADE_FILE);
    if (kept !== undefined) writeFileSync(file, kept);
    const list = changeMade(dir, ops) as unknown[];
    if (existsSync(file)) files.set(MADE_FILE, readFileSync(file, "utf8"));
    return list;
  };
}

describe("the copy of a device", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "D-104 · DT-34 · DT-41 · DT-43 · DT-45 · after any life, what it reads and finds is what the server has (%i)",
    async (seed) => {
      copy.COPY_PART.records = 7;
      const s = filled();
      const next = random(seed * 6151);
      const pick = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)] as T;
      const d = device(() => s);
      const every = ["t_tarea", "t_tarea", "t_proyecto", "t_obra", "t_correo"];
      let types = every;
      const all = () => [...new Set(types)].flatMap((t) => s.list(t, { includeDeleted: true }));
      const live = () => all().filter((e: Store) => e.entity.deleted === undefined);
      const said = () => `${pick(WORDS)} ${pick(WORDS)} ${Math.floor(next() * 4)}`;
      const projects = () =>
        live().filter((e: Store) => ["t_proyecto", "t_obra"].includes(e.entity.type));
      for (let turn = 0; turn < 10; turn++) {
        // One is deleted, its rows in the trash and still pointed to, or comes back.
        if (next() < 0.3) {
          const type = pick(["t_obra", "t_correo"]);
          if (s.schema().types[type].archived) data.restoreCollection(s, type, "portatil");
          else {
            for (const e of s.list(type)) data.removeRow(s, e.entity.id, "portatil");
            data.deleteCollection(s, type, "portatil");
          }
          types = every.filter((t) => !s.schema().types[t].archived);
        }
        for (let i = 0; i < 12; i++) {
          const some = live().length ? pick<Store>(live()).entity : null;
          const n = next();
          if (n < 0.45 || !some) {
            const type = pick(types);
            const p = projects();
            add(s, type, said(), {
              ...(next() < 0.6 ? { text: `# ${said()}\n\n${said()}, ${said()}.` } : {}),
              ...(type === "t_tarea" ? { f_nota: said(), f_dia: `2026-12-1${turn}` } : {}),
              ...(type === "t_tarea" && p.length && next() < 0.7
                ? { f_proyecto: pick<Store>(p).entity.id }
                : {}),
            });
          } else if (n < 0.65) s.update(some.id, { f_titulo: w(said()), [BODY]: w(said()) }, me);
          else if (n < 0.72) s.remove(some.id, me);
          else if (n < 0.78) {
            s.remove(some.id, me);
            s.purge([some.id], me);
          } else if (n < 0.86)
            s.retype(some.id, pick(types.filter((t) => /proyecto|obra/.test(t))), me);
          else if (n < 0.92) {
            const gone = all().filter((e: Store) => e.entity.deleted !== undefined);
            if (gone.length) s.restore(pick<Store>(gone).entity.id, me);
          } else {
            const p = createPage(s, { title: said() }, "portatil");
            if (next() < 0.5) updatePage(s, p.id, { icon: "🌵", parent: null }, "portatil");
          }
        }
        if (next() < 0.25) data.setNotesInTree(s, pick(types), next() < 0.5);
        const mail = types.includes("t_correo");
        if (mail && next() < 0.2)
          s.applySchema(
            { op: "rename_type", type: "t_correo", key: "correo", name: said(), label: L },
            me,
          );
        if (mail && next() < 0.2) {
          const f = s.schema().types.t_correo.fields.find((x: { id: string }) => x.id === "f_de");
          const to = f.type === "text" ? "longtext" : "text";
          s.applySchema({ op: "change_field_type", type: "t_correo", field: "f_de", to }, me);
        }
        // Columns come and go, also in a mother: her daughters have them too.
        if (next() < 0.3) {
          const type = pick(["t_correo", "t_proyecto", "t_tarea"].filter((t) => types.includes(t)));
          const made = field(`f_c${seed}_${turn}`, said(), "text");
          s.applySchema({ op: "add_field", type, field: made }, me);
          const some = live().find((e: Store) => e.entity.type === type);
          if (some) s.update(some.entity.id, { [made.id]: w(said()) }, me);
          if (next() < 0.5)
            s.applySchema({ op: "archive_field", type, field: made.id, archived: true }, me);
        }
        // Cut anywhere now and then: what is missing comes the next time.
        d.net.line = () => next() > 0.35;
        const ended = await d.sync.run();
        expect(["done", "offline"]).toContain(ended);
      }
      d.net.line = () => true;
      expect(await d.sync.run()).toBe("done");
      await same(d, s, WORDS);
      const state = await stateOf(d.tables);
      for (const [t, k] of Object.entries(state?.types ?? {}))
        expect([t, k.records, k.whole]).toEqual([t, s.count(t), true]);
      s.close();
    },
  );

  it("D-93 · DT-46 · it finds by the server's own rule: a phone however it is written, an address, a page's code and what a button carries", async () => {
    const s = filled();
    for (const [id, type] of [
      ["f_tel", "phone"],
      ["f_dir", "email"],
      ["f_web", "url"],
    ] as const)
      s.applySchema({ op: "add_field", type: "t_correo", field: field(id, id.slice(2), type) }, me);
    add(s, "t_correo", "Ana", { f_tel: "+34 612 34 56 78", f_dir: "ana.ejemplo@example.com" });
    add(s, "t_correo", "Luis", { f_tel: "699887766", f_web: "https://taller.example.org/citas" });
    const p = createPage(s, { title: "Viaje" }, "portatil");
    const spec = {
      version: 1,
      blocks: [
        { id: "a", type: "text", text: "hola\nadiós" },
        { id: "b", type: "code", text: "uno\nbarranco", lang: "python" },
      ],
    };
    updatePage(s, p.id, { spec }, "portatil");
    const d = device(() => s);
    await d.sync.run();
    const asked = ["612345678", "612 34 56 78", "+34 612 345", "345678", "34612345678", "5678"];
    const more = ["0034699887766", "699 88", "ana.ejemplo@example", "taller.example", "citas"];
    // What a page is kept with is no word of his: «python», «blocks» and «nadiós» find nothing.
    await same(d, s, [...asked, ...more, "adiós", "barranco", "python", "blocks", "nadiós"]);
    expect((await d.find("612345678")).rows).toHaveLength(1);
    expect((await d.find("barranco")).rows).toHaveLength(1);
    expect((await d.find("blocks")).rows).toHaveLength(0);
    s.close();
  });

  it("D-93 · it finds an option by the name it has now, a number however it is written and a word half in bold, as the server does", async () => {
    const s = filled();
    const areas = (first: string) => [
      { id: "o_01doc", name: first, label: L },
      { id: "o_01inv", name: "Investigación en curso", label: L },
    ];
    for (const [id, type, more] of [
      ["f_area", "select", { options: areas("Docencia") }],
      ["f_importe", "money", {}],
    ] as const)
      s.applySchema(
        { op: "add_field", type: "t_correo", field: field(id, id.slice(2), type, more) },
        me,
      );
    const eur = (amount: number) => ({ f_importe: { amount, currency: "EUR" } });
    add(s, "t_correo", "Tasas", { f_area: "o_01doc", ...eur(-1234.5), text: "La **matrí**cula" });
    add(s, "t_correo", "Taxi", { f_area: "o_01inv", ...eur(45.2) });
    const d = device(() => s);
    await d.sync.run();
    const asked = ["docencia", "en curso", "1.234,50", "1234.5", "1.234", "45,2", "matrícula"];
    await same(d, s, [...asked, "o_01doc", "01doc", "45,21"]);
    for (const q of asked) expect((await d.find(q)).rows, q).toHaveLength(1);
    // Called something else, in a copy made before: by its new name as soon as the copy knows it, and by none of its old one.
    s.applySchema(
      { op: "set_options", type: "t_correo", field: "f_area", options: areas("Clases") },
      me,
    );
    await d.sync.run();
    await same(d, s, ["clases", "docencia"]);
    expect((await d.find("clases")).rows).toHaveLength(1);
    expect((await d.find("docencia")).rows).toHaveLength(0);
    s.close();
  });

  it("DT-46 · a collection not here, or half here, is said and never shown empty", async () => {
    copy.COPY_PART.records = 7;
    const s = filled();
    for (let i = 0; i < 20; i++) add(s, "t_tarea", `Tarea ${i}`, { text: "dentista" });
    const project = add(s, "t_proyecto", "Casa");
    const task = add(s, "t_tarea", "Pintar", { f_proyecto: project });
    let parts = 0;
    const d = device(() => s);
    await expect(d.read("GET", "api/data/types")).rejects.toThrow(NotHere);
    // It is cut with some of the tasks here.
    d.net.line = () => ++parts < 11;
    expect(await d.sync.run()).toBe("offline");
    const half = await stateOf(d.tables);
    expect(half?.types.t_tarea).toMatchObject({ whole: false });
    const why = await d.read("GET", "api/data/types/t_tarea/rows").catch((e) => e);
    expect([why instanceof NotHere, why.types]).toEqual([true, ["Tareas"]]);
    // What the server said it has, never what there is of it here.
    const { types } = await d.read("GET", "api/data/types");
    expect(types.find((t: { id: string }) => t.id === "t_tarea").count).toBe(21);
    const found = await d.find("dentista");
    expect(found).toEqual({ rows: [], missing: ["Tareas"], more: false });
    await expect(d.read("GET", `api/data/rows/${task}`)).rejects.toThrow(NotHere);
    const related = await d.read("GET", `api/data/rows/${project}/related`);
    expect(related).toMatchObject({ groups: [], missing: ["Tareas"] });
    // The only one of a title here may not be the only one: a mention offers it, and does not open it (task 334).
    const named = await d.read("GET", "api/data/titled?title=Casa");
    expect(named).toMatchObject({ count: 1, rows: [{ id: project }], missing: ["Tareas"] });
    const both = [...BLOCKS, { ...BLOCKS[0], id: "b9", collection: "t_proyecto" }];
    const numbers = await d.read("POST", "api/data/blocks", { blocks: both });
    expect(Object.keys(numbers.results)).toEqual(["b9"]);
    expect(numbers.missing).toEqual({ b1: ["Tareas"], b2: ["Tareas"] });
    s.close();
  });

  it("DT-46 · 386 · his external calendars, which are not in the copy, are said by «Buscar», and no longer once he has none", async () => {
    const s = filled();
    add(s, "t_tarea", "Concierto de prueba");
    const d = device(() => s);
    d.asks.external = ["Conciertos"];
    await d.sync.run();
    const found = await d.find("concierto");
    expect([found.rows.length, found.missing]).toEqual([1, ["Conciertos"]]);
    d.asks.external = [];
    await d.sync.run();
    expect((await d.find("concierto")).missing).toEqual([]);
    s.close();
  });

  it("DT-42 · one he takes out leaves the device at once, and what points to it still says how it is called", async () => {
    copy.COPY_PART.records = 500;
    const s = filled();
    const project = add(s, "t_proyecto", "Casa");
    add(s, "t_tarea", "Pintar", { f_proyecto: project });
    const out = new Set<string>();
    const d = device(() => s, { out: (t) => out.has(t) });
    await d.sync.run();
    out.add("t_proyecto");
    await d.sync.run();
    await expect(d.read("GET", "api/data/types/t_proyecto/rows")).rejects.toThrow(NotHere);
    expect((await d.read("GET", "api/data/types/t_tarea/rows")).titles).toEqual({
      [project]: "Casa",
    });
    // Renamed there meanwhile, and back.
    s.update(project, { f_titulo: w("Casa nueva") }, me);
    await d.sync.run();
    const titles = { [project]: "Casa nueva" };
    expect((await d.read("GET", "api/data/types/t_tarea/rows")).titles).toEqual(titles);
    out.clear();
    await d.sync.run();
    expect((await d.read("GET", "api/data/types/t_proyecto/rows")).total).toBe(1);
    expect(await titlesById(d.tables, [project])).toEqual([undefined]);
    s.close();
  });

  it("DT-44 · DT-46 · what points to a row of a deleted collection still says how it is called; one it may no longer read, not", async () => {
    copy.COPY_PART.records = 500;
    const s = filled();
    const project = add(s, "t_proyecto", "Casa");
    const mail = add(s, "t_correo", "Aviso");
    add(s, "t_tarea", "Pintar", { f_proyecto: project });
    const d = device(() => s);
    await d.sync.run();
    s.remove(project, me);
    s.applySchema({ op: "archive_type", type: "t_obra", archived: true }, me);
    s.applySchema({ op: "archive_type", type: "t_proyecto", archived: true }, me);
    expect(await d.sync.run()).toBe("done");
    const read = () => d.read("GET", "api/data/types/t_tarea/rows");
    const { titles, purged } = plain(data.listRows(s, "t_tarea"));
    expect(titles[project]).toContain("Casa");
    expect([(await read()).titles, (await read()).purged ?? []]).toEqual([titles, purged ?? []]);
    await expect(d.read("GET", "api/data/types/t_proyecto/rows")).rejects.toThrow();
    // Its level taken away, not even its name stays, deleted or not (D6: what the store would say is said here).
    vi.spyOn(s.access, "granted").mockImplementation(((_: unknown, type: string) =>
      type === "t_proyecto" || type === "t_correo" ? "know" : "admin") as never);
    await d.sync.run();
    expect(await titlesById(d.tables, [project, mail])).toEqual([undefined, undefined]);
    expect(JSON.stringify(await d.tables.read(TABLES, (tx) => tx.all("titles")))).not.toMatch(
      /Casa|Aviso/,
    );
    s.close();
  });

  it("DT-43 · DT-45 · a column made leaves the copy as it was; one that changes what is written brings it again, and the names stay", async () => {
    copy.COPY_PART.records = 7;
    const s = filled();
    const [house, gone] = [add(s, "t_proyecto", "Casa"), add(s, "t_proyecto", "Huerto")];
    add(s, "t_tarea", "Pintar", { f_proyecto: house });
    add(s, "t_tarea", "Regar", { f_proyecto: gone });
    s.remove(gone, me);
    const d = device(() => s);
    await d.sync.run();
    d.net.asked.length = 0;
    s.applySchema(
      { op: "add_field", type: "t_proyecto", field: field("f_lugar", "Lugar", "text") },
      me,
    );
    await d.sync.run();
    expect(d.net.asked.filter((q) => q.includes("whole="))).toEqual([]);
    await same(d, s, ["Casa"]);
    // Cut right after the change is known: the collection is not here, and what points to it says the same as before.
    s.update(house, { f_lugar: w("12") }, me);
    s.applySchema(
      { op: "change_field_type", type: "t_proyecto", field: "f_lugar", to: "number" },
      me,
    );
    let answers = 0;
    d.net.line = () => ++answers < 2;
    expect(await d.sync.run()).toBe("offline");
    await expect(d.read("GET", "api/data/types/t_proyecto/rows")).rejects.toThrow(NotHere);
    const tasks = await d.read("GET", "api/data/types/t_tarea/rows");
    expect(Object.values(tasks.titles)).toContain("Casa");
    expect(tasks.purged).toBeUndefined();
    d.net.line = () => true;
    await d.sync.run();
    await same(d, s, ["Casa", "Huerto"]);
    s.close();
  });

  it("DT-43 · DT-45 · halfway through what changed, what was written here still shows and the copy is of before", async () => {
    copy.COPY_PART.records = 3;
    const s = filled();
    const a = add(s, "t_tarea", "Una");
    const rest = Array.from({ length: 8 }, (_, i) => add(s, "t_tarea", `Tarea ${i}`));
    let now = NOW;
    const d = device(() => s, { now: () => now });
    await d.sync.run();
    const row = data.updateRow(s, a, { f_titulo: "Mía" }, "portatil");
    const path = `api/data/rows/${a}`;
    const body = { values: { f_titulo: "Mía" } };
    await keepSent(d.tables, sentBy("PUT", path, body, plain({ row, seq: s.version() })));
    for (const id of rest) s.update(id, { f_nota: w("de otro") }, me);
    // Changed again, last of all: it comes in the last part.
    s.update(a, { f_nota: w("de otro") }, me);
    now += 60_000;
    let answers = 0;
    d.net.line = () => ++answers < 3;
    expect(await d.sync.run()).toBe("offline");
    expect((await d.read("GET", path)).row.values.f_titulo).toBe("Mía");
    expect((await stateOf(d.tables))?.at).toBe(NOW);
    d.net.line = () => true;
    await d.sync.run();
    const state = await copyNow(d.tables);
    expect([state?.sent, state?.state.at]).toEqual([[], now]);
    await same(d, s, ["Mía"]);
    copy.COPY_PART.records = 500;
    s.close();
  });

  it("DT-45 · DT-46 · a row back from the trash is there again, and a duplicate has its text", async () => {
    const s = filled();
    const a = add(s, "t_tarea", "Una", { text: "dentista" });
    const b = add(s, "t_tarea", "Dos", { text: "pingüino" });
    const d = device(() => s);
    await d.sync.run();
    const took = (method: string, path: string, body: unknown, answer: object) =>
      keepSent(d.tables, sentBy(method, path, body, plain({ ...answer, seq: s.version() })));
    const whole = (id: string) => ({ ...s.get(id).entity, body: s.get(id).entity.body ?? "" });
    // One that the copy saw go, and one that it did not.
    data.removeRow(s, a, "portatil");
    await d.sync.run();
    data.removeRow(s, b, "portatil");
    await took("DELETE", `api/data/rows/${b}`, undefined, {});
    await expect(d.read("GET", `api/data/rows/${b}`)).rejects.toThrow(NotHere);
    for (const id of [a, b]) {
      data.restoreRow(s, id, "portatil");
      await took("POST", `api/data/rows/${id}/restore`, {}, { row: whole(id) });
    }
    const row = data.copyRow(s, "t_tarea", a, "Una (copia)", "portatil");
    await took("POST", "api/data/types/t_tarea/rows", { copy: a, title: "Una (copia)" }, { row });
    await same(d, s, ["dentista", "pinguino", "copia"]);
    await d.sync.run();
    await same(d, s, ["dentista", "pinguino", "copia"]);
    s.close();
  });

  it("DT-46 · how many a collection has is not said when it is not known", async () => {
    const s = filled();
    add(s, "t_correo", "Una");
    const d = device(() => s, { out: (t) => t === "t_correo" });
    await d.sync.run();
    const of = async (id: string) =>
      (await d.read("GET", "api/data/types")).types.find((t: { id: string }) => t.id === id).count;
    expect([await of("t_correo"), await of("t_tarea")]).toEqual([undefined, 0]);
    s.close();
  });

  it("DT-42 · with no room for all, two windows keep the same ones and bring nothing in turns", async () => {
    copy.COPY_PART.records = 500;
    const s = filled();
    for (let i = 0; i < 6; i++)
      for (const t of ["t_tarea", "t_correo", "t_proyecto"]) add(s, t, `${t} ${i}`);
    const most = { ...MOST, records: 14 };
    const one = device(() => s, { most });
    await one.sync.run();
    await noteOpened(one.tables, "t_tarea", NOW);
    // The second opens later, and the last opened go first from then on: for both.
    const two = device(() => s, { most, tables: one.tables });
    await two.sync.run();
    const kept = async () => Object.keys((await stateOf(one.tables))?.types ?? {}).sort();
    const now = await kept();
    expect(now).toContain("t_tarea");
    for (const d of [one, two]) d.net.asked.length = 0;
    for (let i = 0; i < 3; i++) for (const d of [one, two]) await d.sync.run();
    expect([one.net.asked.length, two.net.asked.length]).toEqual([3, 3]);
    expect(await kept()).toEqual(now);
    s.close();
  });

  it("DT-42 · with no room for all, his pages and the last collections he opened stay, by whole collections", async () => {
    copy.COPY_PART.records = 500;
    const s = filled();
    for (let i = 0; i < 6; i++)
      for (const t of ["t_tarea", "t_correo", "t_proyecto"]) add(s, t, `${t} ${i}`);
    createPage(s, { title: "Una" }, "portatil");
    const most = { ...MOST, records: 14 };
    const d = device(() => s, { most });
    await d.sync.run();
    const kept = async () => Object.keys((await stateOf(d.tables))?.types ?? {}).sort();
    // By name: Correos and Obras, then Proyectos; Tareas is left.
    expect(await kept()).toEqual(["page", "t_correo", "t_obra", "t_proyecto"]);
    expect((await stateOf(d.tables))?.sizes.t_tarea).toMatchObject({ records: 6 });
    // Not brought again and again: its size is known.
    d.net.asked.length = 0;
    await d.sync.run();
    expect(d.net.asked).toHaveLength(1);
    await noteOpened(d.tables, "t_tarea", NOW);
    await noteOpened(d.tables, "t_proyecto", NOW - 5);
    // In this window the order stays; the next time it opens, the last opened go first.
    await d.sync.run();
    expect(await kept()).toContain("t_correo");
    d.sync.reorder();
    await d.sync.run();
    expect(await kept()).toEqual(["page", "t_obra", "t_proyecto", "t_tarea"]);
    s.close();
  });

  it("D-104 · DT-35 · DT-44 · a session over, or a device no longer personal, leaves nothing; an answer on its way adds nothing", async () => {
    const s = filled();
    add(s, "t_tarea", "Una");
    for (const status of [401, 403]) {
      const d = device(() => s);
      const count = () =>
        ["state", "rows", "texts", "titles", "sent"].map((t) =>
          (d.tables as ReturnType<typeof memoryTables>).count(t as "rows"),
        );
      await d.sync.run();
      expect(count()[1]).toBe(1);
      d.net.status = status;
      expect(await d.sync.run()).toBe("out" satisfies Ended);
      expect(count()).toEqual([0, 0, 0, 0, 0]);
    }
    const d = device(() => s);
    await d.sync.run();
    const now = await begun(d.tables);
    const asked = { epoch: now.epoch, since: now.since, whole: null, after: null };
    const answer = copy.copyRead(s, { ...asked, mark: "", look: "", types: [] }, who);
    await cleared(d.tables);
    expect(await keepAnswer(d.tables, asked, answer, NOW)).toBeNull();
    // Nor in the copy of whoever came after.
    await begun(d.tables);
    expect(await keepAnswer(d.tables, asked, answer, NOW)).toBeNull();
    expect(await copyNow(d.tables)).toBeNull();
    s.close();
  });

  it("DT-50 · a server before this leaves the copy as it was, and a device with no room keeps what it had", async () => {
    const s = filled();
    add(s, "t_tarea", "Una");
    const inner = memoryTables();
    let full = false;
    const tables: Tables = {
      ...inner,
      write: (fn) =>
        inner.write(async (tx) => {
          const out = await fn(tx);
          if (full) throw new DOMException("no room", "QuotaExceededError");
          return out;
        }),
    };
    const d = device(() => s, { tables });
    await d.sync.run();
    d.net.status = 404;
    expect(await d.sync.run()).toBe("old");
    d.net.status = 200;
    add(s, "t_tarea", "Otra");
    full = true;
    expect(await d.sync.run()).toBe("full");
    expect((await d.read("GET", "api/data/types/t_tarea/rows")).total).toBe(1);
    full = false;
    expect(await d.sync.run()).toBe("done");
    expect((await d.read("GET", "api/data/types/t_tarea/rows")).total).toBe(2);
    s.close();
  });

  it("DT-45 · what was written here shows over the copy: taken by the server, until the copy has it; and still waiting", async () => {
    const s = filled();
    const a = add(s, "t_tarea", "Una", { text: "antes" });
    const b = add(s, "t_tarea", "Dos");
    const page = createPage(s, { title: "Página" }, "portatil");
    const d = device(() => s);
    await d.sync.run();
    /** As the server answers a write. */
    const send = async (method: string, path: string, body: Record<string, unknown>) => {
      let answer: Record<string, unknown> = {};
      const id = path.split("/").at(-1) as string;
      if (path === "api/data/types/t_tarea/rows")
        answer = { row: data.createRow(s, "t_tarea", body.values, "portatil") };
      else if (method === "DELETE") data.removeRow(s, id, "portatil");
      else if (path.startsWith("api/pages")) answer = { page: updatePage(s, id, body, "portatil") };
      else answer = { row: data.updateRow(s, id, body.values, "portatil", body.body) };
      await keepSent(d.tables, sentBy(method, path, body, plain({ ...answer, seq: s.version() })));
    };
    await send("PUT", `api/data/rows/${a}`, { values: { f_titulo: "Una más" }, body: "dentista" });
    await send("DELETE", `api/data/rows/${b}`, {});
    await send("POST", "api/data/types/t_tarea/rows", { values: { f_titulo: "Tres" } });
    await send("PUT", `api/pages/${page.id}`, { title: "Otra página" });
    await same(d, s, ["dentista", "antes", "Dos", "Tres", "Otra"]);
    expect(((await copyNow(d.tables))?.sent ?? []).length).toBe(4);
    // Something else changed there meanwhile: the copy takes both, once.
    data.updateRow(s, a, { f_nota: "de otro" }, "movil");
    await d.sync.run();
    expect((await copyNow(d.tables))?.sent).toEqual([]);
    await same(d, s, ["dentista", "otro"]);
    // Not sent yet: found and listed, and the row itself is as the server has it, for the app to join them.
    d.waiting.push({ row: a, values: { f_titulo: "Sin enviar" }, text: "pingüinos" });
    expect((await d.find("pinguino")).rows.map((r) => r.title)).toEqual(["Sin enviar"]);
    const { row } = await d.read("GET", `api/data/rows/${a}`);
    expect([row.values.f_titulo, textMark(row.body)]).toEqual(["Una más", textMark("dentista")]);
    s.close();
  });

  /** A window of the app over the server's `copyRead`, with the files and the copy the other windows share. */
  function appWindow(
    s: Store,
    files: Map<string, string>,
    tables: Tables,
    line = () => true,
    status = () => 200,
  ) {
    const asked: string[] = [];
    /** How much there was in the copy each time its files were taken off the device. */
    const wiped: number[] = [];
    const kept = new OfflineCopy({
      tables,
      transport: {
        request: async (_m, path) => {
          asked.push(path);
          if (!line()) return { ok: false, offline: true, message: "" };
          if (status() !== 200) return { ok: true, status: status(), body: "{}" };
          const q = copy.copyAsked(new URL(path, "http://boni.invalid").searchParams);
          return { ok: true, status: 200, body: JSON.stringify(copy.copyRead(s, q, who)) };
        },
      },
      whose: () => "https://boni.invalid|ejemplo|personal",
      user: () => "ejemplo",
      read: async (n) => files.get(n) ?? null,
      write: async (n, text) => void files.set(n, text),
      wipe: async () => {
        const left = await Promise.all(TABLES.map((t) => tables.read([t], (tx) => tx.all(t))));
        wiped.push(left.flat().length);
      },
      waiting: () => [],
      change: madeList(files),
      own: () => undefined,
      seen: () => true,
      upToDate: () => undefined,
    });
    /** Brought up to date, or not reached. */
    const pass = async () => {
      const from = asked.length;
      kept.again();
      await expect.poll(() => [asked.length > from, kept.get().ended !== null]).toContain(true);
      await expect.poll(() => kept.get().ended).not.toBeNull();
      return kept.get().ended;
    };
    return { kept, asked, wiped, pass };
  }

  it("DT-42 · DT-44 · what he takes out or switches off in one window stays so in the other, and leaves without network too", async () => {
    copy.COPY_PART.records = 500;
    const s = filled();
    add(s, "t_correo", "Una");
    add(s, "t_tarea", "Otra");
    const files = new Map<string, string>();
    const tables = memoryTables();
    let line = true;
    const [one, two] = [1, 2].map(() => appWindow(s, files, tables, () => line)) as [
      ReturnType<typeof appWindow>,
      ReturnType<typeof appWindow>,
    ];
    await one.kept.look();
    await two.kept.look();
    expect([await one.pass(), await two.pass()]).toEqual(["done", "done"]);
    const kept = async () => Object.keys((await stateOf(tables))?.types ?? {});
    expect(await kept()).toContain("t_correo");
    // Without network it leaves at once.
    line = false;
    await one.kept.keepType("t_correo", false);
    expect(await kept()).not.toContain("t_correo");
    expect(tables.count("rows")).toBe(1);
    line = true;
    // The other window had read the choice of before.
    expect(await two.pass()).toBe("done");
    expect(await kept()).not.toContain("t_correo");
    expect(two.kept.isOut("t_correo")).toBe(true);
    // Its own choice goes over that one, and does not undo it.
    await two.kept.keepType("t_tarea", false);
    expect([one.kept.isOut("t_tarea"), await kept()]).toEqual([
      false,
      expect.not.arrayContaining(["t_tarea", "t_correo"]),
    ]);
    await one.kept.switchOn(false);
    expect(await stateOf(tables)).toBeNull();
    expect(await two.pass()).toBe("stopped");
    expect([await stateOf(tables), two.kept.get().on]).toEqual([null, false]);
    await one.kept.switchOn(true);
    expect(one.kept.isOut("t_tarea")).toBe(true);
    s.close();
  });

  it("DT-44 · signed out, switched off or the session over, the files it was in go too, once it is empty; nothing else takes them", async () => {
    copy.COPY_PART.records = 500;
    const s = filled();
    add(s, "t_tarea", "Una");
    const a = appWindow(s, new Map(), memoryTables());
    await a.kept.look();
    expect(await a.pass()).toBe("done");
    await a.kept.keepType("t_correo", false);
    expect([await a.pass(), a.wiped]).toEqual(["done", []]);
    await a.kept.switchOn(false);
    expect(a.wiped).toEqual([0]);
    for (const refused of [401, 403]) {
      let status = 200;
      const tables = memoryTables();
      const b = appWindow(
        s,
        new Map(),
        tables,
        () => true,
        () => status,
      );
      await b.kept.look();
      expect(await b.pass()).toBe("done");
      status = refused;
      expect([await b.pass(), b.wiped]).toEqual(["out", [0]]);
      // Also when emptying it fails.
      vi.spyOn(tables, "write").mockRejectedValue(new Error("damaged"));
      await b.kept.clear();
      expect(b.wiped).toHaveLength(2);
    }
    s.close();
  });

  it("DT-44 · signed out while the copy answers nothing (its files were being taken away), they go all the same, and so does what the app noted", async () => {
    copy.COPY_PART.records = 500;
    const s = filled();
    add(s, "t_tarea", "Una");
    const files = new Map([
      ["made-offline.json", JSON.stringify([{ kind: "sent", by: "ejemplo" }])],
    ]);
    const tables = memoryTables();
    let status = 200;
    const a = appWindow(
      s,
      files,
      tables,
      () => true,
      () => status,
    );
    await a.kept.look();
    expect(await a.pass()).toBe("done");
    const write = vi.spyOn(tables, "write").mockReturnValue(new Promise(() => undefined));
    a.kept.wrote("DELETE", "api/data/rows/e_1", undefined, undefined, '{"seq":99}');
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const out = a.kept.clear();
      expect(files.get("made-offline.json")).toBe("[]");
      await vi.advanceTimersByTimeAsync(10_000);
      await out;
    } finally {
      vi.useRealTimers();
    }
    expect(a.wiped).toHaveLength(1);
    // Nor does it stay so: what comes after is not waiting for it.
    write.mockRestore();
    await a.kept.look();
    expect(await a.pass()).toBe("done");
    // The session over, and it cannot be emptied: its files go.
    const { write: real } = tables;
    vi.spyOn(tables, "write").mockRejectedValue(new Error("closed")).mockImplementationOnce(real);
    status = 401;
    expect(await a.pass()).toBe("out");
    expect(a.wiped).toHaveLength(2);
    s.close();
  });

  it("DT-44 · DT-50 · a file of what was sent that was cut halfway is not kept with what it says", async () => {
    const s = filled();
    const files = new Map([["made-offline.json", '[{"kind":"sent","by":"ejemplo","body":"tex']]);
    const { kept } = appWindow(s, files, memoryTables(), () => false);
    await kept.clear();
    expect(files.get("made-offline.json")).toBe("[]");
    s.close();
  });

  it("DT-44 · signed out, what the app noted as sent leaves too; before the first copy, it is this device that has nothing", async () => {
    const s = filled();
    const files = new Map([
      ["made-offline.json", JSON.stringify([{ kind: "sent", by: "ejemplo" }, { kind: "otra" }])],
    ]);
    const { kept } = appWindow(s, files, memoryTables(), () => false);
    expect(await kept.transport.request("GET", "api/pages")).toMatchObject({
      ok: false,
      notHere: [],
    });
    await kept.clear();
    expect(JSON.parse(files.get("made-offline.json") as string)).toEqual([{ kind: "otra" }]);
    // Switched off, nothing is said of this device: it is only without connection.
    await kept.switchOn(false);
    expect(await kept.transport.request("GET", "api/pages")).not.toHaveProperty("notHere");
    s.close();
  });

  it("DT-45 · DT-44 · what the app sent with its page gone goes over the copy; the account out, nothing is given nor kept", async () => {
    const s = filled();
    const a = add(s, "t_tarea", "Una", { text: "antes" });
    const files = new Map<string, string>();
    const tables = memoryTables();
    let who1 = "ejemplo";
    const kept = new OfflineCopy({
      tables,
      transport: {
        request: async (_m, path) => {
          if (path.includes("fallo")) return { ok: false, offline: true, message: "" };
          const q = copy.copyAsked(new URL(path, "http://boni.invalid").searchParams);
          return { ok: true, status: 200, body: JSON.stringify(copy.copyRead(s, q, who)) };
        },
      },
      whose: () => (who1 ? `https://boni.invalid|${who1}|personal` : null),
      user: () => who1,
      read: async (n) => files.get(n) ?? null,
      write: async (n, text) => void files.set(n, text),
      waiting: () => [],
      change: madeList(files),
      own: () => undefined,
      seen: () => true,
      upToDate: () => undefined,
    });
    await kept.look();
    kept.wake(0);
    await expect.poll(() => kept.get().ended).toBe("done");
    // The server took it as the window went: the file says so, and one of another account is not this one's.
    const row = data.updateRow(s, a, { f_titulo: "Dos" }, "portatil", "después");
    const one = (by: string, title: string) => ({
      kind: "sent",
      by,
      method: "PUT",
      path: `api/data/rows/${a}`,
      body: { values: { f_titulo: title }, body: "después" },
      answer: plain({ ok: true, row, seq: s.version() }),
    });
    const later = { kind: "new-row", id: "x" };
    files.set(
      "made-offline.json",
      JSON.stringify([one("ejemplo", "Dos"), one("otra", "No"), later]),
    );
    kept.takeSent();
    const read = async () => (await kept.transport.request("GET", `api/data/rows/${a}`)) as Any;
    const shown = await read();
    expect([shown.json.row.values.f_titulo, shown.json.row.body]).toEqual(["Dos", "después"]);
    // Only what it knows how to take leaves the file: the rest waits (part 2's rows made here).
    expect(JSON.parse(files.get("made-offline.json") as string)).toEqual([later]);
    who1 = "";
    await kept.clear();
    expect((await read()).ok).toBe(false);
    for (const store of TABLES)
      expect(await tables.read([store], (tx) => tx.all(store))).toEqual([]);
    s.close();
  });

  it("DT-43 · after a backup is put back, the copy is made again", async () => {
    const s = filled();
    add(s, "t_tarea", "De antes");
    const other = filled();
    add(other, "t_tarea", "De otra historia");
    let from = s;
    const d = device(() => from);
    await d.sync.run();
    from = other;
    await d.sync.run();
    await same(d, other, ["antes", "historia"]);
    s.close();
    other.close();
  });
});
