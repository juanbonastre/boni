// A device's copy (docs/datos.md §11.4): a device that only follows `GET /api/data/copy` ends up with what the server has, whatever happened meanwhile, and with nothing it may not have.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import { label, type TypeDef, type Value } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { cpu, TIMED, under } from "@boni/pace";
import { BODY, type CopyRecord, openUserStore, type UserStore } from "@boni/store";
import type { CopyAnswer as Answer } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { recordCopy } from "./audit.ts";
import { addUser } from "./auth.ts";
import { type CopyAsked, copyRead, type NamedType } from "./copy.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { createPage, updatePage } from "./pages.ts";
import { ReadThreads } from "./readThreads.ts";

type CopyAnswer = Answer<NamedType>;

const L = label("user", "personal", [{ kind: "turn", id: "t1" }]);
const me = { actor: "user" as const, device: "portatil" };
const w = (value: Value) => ({ value, label: L });
const collection = (id: string, name: string, more: Partial<TypeDef> = {}): TypeDef => ({
  id,
  key: id.slice(2),
  name,
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: L,
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: L },
    { id: "f_minutos", key: "minutos", name: "Minutos", type: "text", label: L },
    {
      id: "f_proyecto",
      key: "proyecto",
      name: "Proyecto",
      type: "relation",
      relation: { target: "t_proyecto", many: false },
      label: L,
    },
  ],
  ...more,
});
/** One that points to no other. */
const plain = (id: string, name: string): TypeDef => {
  const t = collection(id, name);
  return { ...t, fields: t.fields.filter((f) => f.type !== "relation") };
};
const who = { device: "portatil", mailType: null, zone: "Europe/Madrid" };
const filled = () => {
  let at = 1_000;
  const store = openUserStore(":memory:", { now: () => (at += 10) });
  ensureSystemTypes(store);
  for (const type of [
    plain("t_proyecto", "Proyectos"),
    collection("t_tarea", "Tareas"),
    collection("t_correo", "Correos"),
  ])
    store.applySchema({ op: "create_type", type }, { actor: "user" });
  return store;
};
const add = (s: UserStore, type: string, title: string, more: Record<string, Value> = {}) =>
  s.create(
    type,
    {
      f_titulo: w(title),
      ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k === "text" ? BODY : k, w(v)])),
    },
    me,
  ).entity.id;

const FIRST: CopyAsked = { since: null, mark: "", look: "", types: [], whole: null, after: null };

/** A device: what it keeps, brought up to date by the answers alone, as the app does. */
class Device {
  since: number | null = null;
  mark = "";
  look = "";
  scope: Record<string, string> = {};
  rows = new Map<string, CopyRecord>();
  titles = new Map<string, string>();
  whole = new Set<string>();
  names: CopyAnswer["names"] | undefined;
  answers = 0;
  ask: (q: CopyAsked) => CopyAnswer | Promise<CopyAnswer>;
  keeps: string[];
  constructor(ask: Device["ask"], keeps: string[]) {
    this.ask = ask;
    this.keeps = keeps;
  }
  async one(whole: string | null = null, after: string | null = null): Promise<CopyAnswer> {
    this.answers++;
    const { since, mark, look } = this;
    const a = await this.ask({ since, mark, look, types: [...this.whole], whole, after });
    if (a.reset) {
      this.rows.clear();
      this.titles.clear();
      this.whole.clear();
    }
    for (const type of new Set([...Object.keys(this.scope), ...this.whole]))
      if (a.scope[type] !== this.scope[type]) {
        this.whole.delete(type);
        for (const [id, r] of this.rows) if (r.type === type) this.rows.delete(id);
      }
    this.scope = a.scope;
    this.since = a.version;
    this.mark = a.mark;
    this.look = a.look;
    if (a.names) this.names = a.names;
    for (const id of a.gone) {
      this.rows.delete(id);
      this.titles.delete(id);
    }
    for (const [id, t] of Object.entries(a.titles)) this.titles.set(id, t.title);
    for (const r of a.rows) this.rows.set(r.id, r);
    return a;
  }
  async sync() {
    if (this.since === null) await this.one();
    for (;;) {
      while ((await this.one()).next) {}
      const type = this.keeps.find((t) => this.scope[t] && !this.whole.has(t));
      if (!type) return;
      let after: string | null = null;
      do after = (await this.one(type, after)).next;
      while (after !== null);
      this.whole.add(type);
    }
  }
}
const onServer = (s: UserStore, types: string[]) =>
  types
    .flatMap((t) => (s.schema().types[t]?.archived ? [] : s.entities(t)))
    .map((e) => ({ id: e.id, type: e.type, values: e.values, body: e.body, version: e.version }))
    .sort((a, b) => a.id.localeCompare(b.id));
const onDevice = (d: Device) =>
  [...d.rows.values()]
    .map((e) => ({ id: e.id, type: e.type, values: e.values, body: e.body, version: e.version }))
    .sort((a, b) => a.id.localeCompare(b.id));

/** The same lives each time: a failure is the same one again. */
const random = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

describe("a device's copy", () => {
  it.each([1, 2, 3, 4, 5, 6])(
    "DT-43 · after any life of the data, what the device follows is what the server has (%i)",
    async (seed) => {
      const s = filled();
      const next = random(seed * 7919);
      const pick = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)] as T;
      const keeps = ["t_tarea", "t_proyecto", "page"];
      const d = new Device((q) => copyRead(s, q, who), keeps);
      const types = ["t_tarea", "t_proyecto", "t_correo"];
      const all = () => types.flatMap((t) => s.list(t, { includeDeleted: true }));
      const live = () => all().filter((e) => e.entity.deleted === undefined);
      for (let turn = 0; turn < 12; turn++) {
        for (let i = 0; i < 15; i++) {
          const some = live().length ? pick(live()).entity : null;
          const n = next();
          if (n < 0.4 || !some) add(s, pick(types), `Uno ${turn}.${i}`, { text: "x".repeat(i) });
          else if (n < 0.6) s.update(some.id, { f_titulo: w(`Otro ${turn}.${i}`) }, me);
          else if (n < 0.7) s.remove(some.id, me);
          else if (n < 0.75) {
            s.remove(some.id, me);
            s.purge([some.id], me);
          } else if (n < 0.85) s.retype(some.id, pick(types), me);
          else if (n < 0.9) {
            const last = s.changes({ after: s.version() - 1, limit: 1 }).changes[0];
            if (last) s.undo(last.seq, me);
          } else if (n < 0.95) {
            const gone = all().filter((e) => e.entity.deleted !== undefined);
            if (gone.length) s.restore(pick(gone).entity.id, me);
          } else createPage(s, { title: `Página ${turn}.${i}` }, "portatil");
        }
        // Now and then it is cut before the end, or a column changes what the records hold.
        if (next() < 0.3) await d.one();
        else await d.sync();
        if (next() < 0.2) {
          const field = s.schema().types.t_tarea?.fields.find((f) => f.id === "f_minutos");
          const to = field?.type === "text" ? "number" : "text";
          s.applySchema({ op: "change_field_type", type: "t_tarea", field: "f_minutos", to }, me);
        }
      }
      await d.sync();
      expect(onDevice(d)).toEqual(onServer(s, keeps));
      s.close();
    },
  );

  it("DT-43 · each record comes once however many times it changed, and with no change nothing comes", async () => {
    const s = filled();
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea"]);
    const a = add(s, "t_tarea", "Una");
    await d.sync();
    for (let i = 0; i < 30; i++) s.update(a, { f_titulo: w(`Una ${i}`) }, me);
    expect((await d.one()).rows.map((r) => r.values.f_titulo)).toEqual(["Una 29"]);
    const still = await d.one();
    expect(still).toMatchObject({ rows: [], titles: {}, gone: [], next: null });
    expect(still.names).toBeUndefined();
    s.close();
  });

  it("DT-43 · a view or a name changed alone comes with no record", async () => {
    const s = filled();
    add(s, "t_tarea", "Una");
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea"]);
    await d.sync();
    s.setSetting("ui/row/t_tarea", JSON.stringify({ widths: { f_titulo: 300 } }));
    const view = await d.one();
    expect(view.rows).toEqual([]);
    expect(view.version).toBe(s.version());
    expect(view.names?.types.find((t) => t.id === "t_tarea")?.rowUi.widths).toEqual({
      f_titulo: 300,
    });
    const scope = { ...d.scope };
    s.applySchema(
      { op: "rename_type", type: "t_tarea", key: "tarea", name: "Pendientes", label: L },
      me,
    );
    const name = await d.one();
    expect(name.names?.types.find((t) => t.id === "t_tarea")?.name).toBe("Pendientes");
    expect([name.rows, name.scope]).toEqual([[], scope]);
    s.close();
  });

  it("DT-43 · a column made, or taken out, comes with the names and no record is brought again", async () => {
    const s = filled();
    add(s, "t_tarea", "Una");
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea"]);
    await d.sync();
    const scope = { ...d.scope };
    const field = { id: "f_lugar", key: "lugar", name: "Lugar", type: "text" as const, label: L };
    for (const op of [
      { op: "add_field", type: "t_tarea", field },
      { op: "archive_field", type: "t_tarea", field: "f_minutos", archived: true },
    ] as const) {
      s.applySchema(op, me);
      const a = await d.one();
      expect([a.rows, a.scope, !!a.names]).toEqual([[], scope, true]);
    }
    s.close();
  });

  it("DT-43 · what points to a collection the device does not keep says how it is called, also when that changes", async () => {
    const s = filled();
    const project = add(s, "t_proyecto", "Casa");
    const task = add(s, "t_tarea", "Pintar", { f_proyecto: project });
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea"]);
    await d.sync();
    expect([[...d.rows.keys()], d.titles.get(project)]).toEqual([[task], "Casa"]);
    s.update(project, { f_titulo: w("Casa nueva") }, me);
    await d.sync();
    expect([[...d.rows.keys()], d.titles.get(project)]).toEqual([[task], "Casa nueva"]);
    // In the trash it is still called so (what points to it says it); deleted for good, no more.
    s.remove(project, me);
    await d.sync();
    expect(d.titles.get(project)).toBe("Casa nueva");
    s.purge([project], me);
    await d.sync();
    expect(d.titles.has(project)).toBe(false);
    s.close();
  });

  it("DT-43 · a number of another history is said, and the copy is made again", async () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-copy-"));
    const s = openUserStore(join(dir, "a.db"));
    s.applySchema({ op: "create_type", type: plain("t_tarea", "Tareas") }, me);
    add(s, "t_tarea", "De antes");
    // The backup, and the store going on after it: the device follows that one.
    s.copyTo(join(dir, "b.db"));
    const back = openUserStore(join(dir, "b.db"));
    add(s, "t_tarea", "Después");
    let from = s;
    const d = new Device((q) => copyRead(from, q, who), ["t_tarea"]);
    await d.sync();
    from = back;
    // First with a number the backup has not got to, then written on to the very same one.
    expect(copyRead(back, asked(d), who).reset).toBe(true);
    add(back, "t_tarea", "Otra cosa");
    expect(back.version()).toBe(s.version());
    await d.sync();
    expect([...d.rows.values()].map((r) => r.values.f_titulo).sort()).toEqual([
      "De antes",
      "Otra cosa",
    ]);
    s.close();
    back.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("DT-44 · what the device may no longer read is out of `scope`; one closed to the models is not", async () => {
    const s = filled();
    for (const t of ["t_tarea", "t_correo"]) add(s, t, `En ${t}`);
    s.setAiAccess("t_tarea", "restricted", "portatil");
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea", "t_correo", "t_proyecto"]);
    await d.sync();
    expect(onDevice(d)).toHaveLength(2);
    // Today a person's level cannot be lowered (D6): what the store would say is said here.
    const granted = vi
      .spyOn(s.access, "granted")
      .mockImplementation((actors, type) =>
        actors.includes("user:portatil") && type === "t_correo" ? "know" : "admin",
      );
    const answer = await d.one();
    expect(Object.keys(answer.scope).sort()).toEqual(["page", "t_proyecto", "t_tarea"]);
    expect(answer.names?.types.map((t) => t.id)).not.toContain("t_correo");
    expect(onDevice(d).map((r) => r.type)).toEqual(["t_tarea"]);
    // Nor its records, nor how one of them is called, whatever is asked.
    const correo = s.entities("t_correo")[0]?.id as string;
    add(s, "t_tarea", "Que la nombra", { f_proyecto: null });
    s.update(correo, { f_titulo: w("Secreto") }, me);
    const both = copyRead(s, { ...asked(d), types: ["t_tarea", "t_correo"] }, who);
    expect(both.rows.map((r) => r.type)).toEqual(["t_tarea"]);
    expect(
      JSON.stringify([both, copyRead(s, { ...asked(d), whole: "t_correo" }, who)]),
    ).not.toMatch(/Secreto|En t_correo/);
    // Lowered but still to be read: its mark changes, and it is brought whole again.
    granted.mockImplementation((_, type) => (type === "t_tarea" ? "read" : "admin"));
    const was = d.scope.t_tarea;
    expect((await d.one()).scope.t_tarea).not.toBe(was);
    s.close();
  });

  it("DT-44 · a collection deleted leaves `scope`, with what the device had of it", async () => {
    const s = filled();
    add(s, "t_tarea", "Una");
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea", "t_proyecto"]);
    await d.sync();
    s.applySchema({ op: "archive_type", type: "t_tarea", archived: true }, me);
    await d.sync();
    expect([d.scope.t_tarea, d.rows.size]).toEqual([undefined, 0]);
    s.close();
  });

  it("DT-43 · DT-44 · a deleted collection is said apart, with how its rows are called, and only to whom may read it", async () => {
    const s = filled();
    const project = add(s, "t_proyecto", "Casa");
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea"]);
    await d.sync();
    expect(copyRead(s, asked(d), who).deleted).toBeUndefined();
    s.remove(project, me);
    s.applySchema({ op: "archive_type", type: "t_proyecto", archived: true }, me);
    const q = asked(d);
    const a = copyRead(s, q, who);
    expect([a.deleted, a.scope.t_proyecto, a.rows]).toEqual([["t_proyecto"], undefined, []]);
    expect(a.titles[project]).toMatchObject({ title: "Casa", trashed: true });
    vi.spyOn(s.access, "granted").mockReturnValue("know");
    const less = copyRead(s, q, who);
    expect([less.deleted, less.titles]).toEqual([undefined, {}]);
    s.close();
  });

  it("DT-44 · a series of what Boni records by itself is never in a copy", async () => {
    const s = filled();
    s.observations.open("location", {
      name: "Sitios",
      kind: "location",
      columns: [{ id: "lat", name: "Latitud", type: "number" }],
      roles: {},
      source: "user:movil",
      integrity: "own",
      sensitivity: "sensitive",
      thirdParty: false,
      keepMonths: null,
    });
    s.observations.putPlace({ id: "p1", name: "Sitio reservado", lat: 40, lon: -3, own: true });
    s.observations.append("location", [{ at: 1_000, n: 0, values: { lat: 41.234567 } }]);
    const d = new Device((q) => copyRead(s, q, who), ["t_tarea", "page"]);
    const all: CopyAnswer[] = [];
    const ask = d.ask;
    d.ask = async (q) => {
      const a = await ask(q);
      all.push(a);
      return a;
    };
    await d.sync();
    all.push(copyRead(s, { ...asked(d), whole: "location" }, who));
    expect(JSON.stringify(all)).not.toMatch(/location|Sitio|41\.23/);
    s.close();
  });

  it("DT-44 · a whole collection asked from halfway is in the audit too, once", () => {
    const s = filled();
    for (let i = 0; i < 5; i++) add(s, "t_tarea", `Una ${i}`);
    const line = (whole: string | null, after: string | null, now: number) =>
      recordCopy(s, "portatil", { ...FIRST, whole, after }, 5, now);
    const lines = () => s.audit.actions({ limit: 50 }).filter((a) => a.tool === "data.copy").length;
    line("t_tarea", "a", 1_000);
    expect(lines()).toBe(1);
    line("t_tarea", "b", 2_000);
    expect(lines()).toBe(1);
    // From the first each time it is; its next parts say no more, and another collection says its own.
    line("t_tarea", null, 3_000);
    line("t_tarea", "a", 4_000);
    expect(lines()).toBe(2);
    line("t_correo", "a", 5_000);
    expect(lines()).toBe(3);
    s.close();
  });
});
const asked = (d: Device): CopyAsked => ({
  since: d.since,
  mark: d.mark,
  look: d.look,
  types: [...d.whole],
  whole: null,
  after: null,
});

describe("GET /api/data/copy", () => {
  let dir: string;
  let db: Db;
  let host: AgentHost;
  let store: UserStore;
  let reads: ReadThreads;
  let s: Server;
  let base: string;
  let token: string;
  const get = (path: string, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/data/${path}`, {
      headers: { authorization: `Bearer ${token}`, ...headers },
    });
  const ask = async (q: CopyAsked) => {
    const p = new URLSearchParams({ mark: q.mark, look: q.look, types: q.types.join(",") });
    if (q.since !== null) p.set("since", String(q.since));
    if (q.whole !== null) p.set("whole", q.whole);
    if (q.after !== null) p.set("after", q.after);
    return (await (await get(`copy?${p}`)).json()) as CopyAnswer;
  };
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "boni-copy-"));
    db = openDb(join(dir, "system.db"));
    addUser(db, "ana", "una contraseña larga de ejemplo");
    host = new AgentHost({ dataDir: dir, providers: null });
    store = host.store(1);
    store.applySchema({ op: "create_type", type: plain("t_tarea", "Tareas") }, me);
    // His volume and the size of his notes (docs/datos.md §2): 6,000 records.
    store.batch(() => {
      for (let i = 0; i < 6_000; i++)
        add(store, "t_tarea", `Tarea ${i}`, {
          f_minutos: String(i),
          text: `Lo que hay que hacer en la tarea ${i}. `.repeat(i % 50),
        });
    });
    const page = createPage(store, { title: "Casa" }, "portatil");
    updatePage(store, page.id, { icon: "🏠" }, "portatil");
    reads = new ReadThreads(host, () => {});
    s = makeServer({
      db,
      key: randomBytes(32),
      feeds: new Feeds(async () => ""),
      agent: host,
      reads,
    });
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    token = issueSession(db, "ana", "portatil", { listener: "tailnet" })?.token as string;
    reads.start();
    await vi.waitFor(
      async () =>
        expect(await reads.ask(1, { read: "rows", type: "page", after: null })).toBeNull(),
      { timeout: 30_000 },
    );
    await vi.waitFor(
      async () =>
        expect(
          await reads.ask(1, {
            read: "copy",
            asked: { since: null, mark: "", look: "", types: [], whole: null, after: null },
            who,
            gzip: false,
          }),
        ).toBeTruthy(),
      { timeout: 30_000, interval: 50 },
    );
  }, 60_000);
  afterAll(async () => {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
    await reads.close();
    host.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("DT-43 · 6,000 records come whole in parts, compressed, read by the thread and never by the server", async () => {
    const spies = [vi.spyOn(store, "list"), vi.spyOn(store, "entities"), vi.spyOn(store, "get")];
    const d = new Device(ask, ["t_tarea", "page"]);
    await d.sync();
    expect(d.rows.size).toBe(6_001);
    expect(d.answers).toBeLessThan(25);
    expect(spies.map((x) => x.mock.calls.length)).toEqual([0, 0, 0]);
    const zipped = await get("copy?since=0&mark=", { "accept-encoding": "gzip" });
    expect(zipped.headers.get("content-encoding")).toBe("gzip");
    // The audit has a line for each collection brought, and none for each record.
    const lines = store.audit.actions({ limit: 50 }).filter((a) => a.tool === "data.copy");
    expect(lines.map((a) => a.target).filter((t) => JSON.stringify(t) !== "{}")).toEqual([
      { collection: "page" },
      { collection: "t_tarea" },
    ]);
    expect([...store.audit.accessOf(lines.map((a) => a.seq)).values()].flat()).toEqual([]);
    for (const x of spies) x.mockRestore();
  });

  it(
    "A-15 · asked with no change it reads no record and answers in a few milliseconds",
    TIMED,
    () => {
      const first = copyRead(
        store,
        { since: null, mark: "", look: "", types: [], whole: null, after: null },
        who,
      );
      const q = {
        since: first.version,
        mark: first.mark,
        look: first.look,
        types: ["t_tarea", "page"],
        whole: null,
        after: null,
      };
      const read = [vi.spyOn(store, "get"), vi.spyOn(store, "entities"), vi.spyOn(store, "list")];
      const t0 = cpu();
      for (let i = 0; i < 20; i++) copyRead(store, q, who);
      under((cpu() - t0) / 20, 15, "cpu", "a copy with no change");
      expect(read.map((x) => x.mock.calls.length)).toEqual([0, 0, 0]);
      for (const x of read) x.mockRestore();
    },
  );

  it("DT-45 · what the server takes says its number, and what comes back or is doubled comes whole, with its text", async () => {
    const send = async (method: string, path: string, body: unknown = {}) =>
      (await (
        await fetch(`${base}/api/${path}`, {
          method,
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      ).json()) as { seq?: number; row?: Record<string, unknown>; page?: { id: string } };
    const rows = "data/types/t_tarea/rows";
    const made = await send("POST", rows, { values: { f_titulo: "Pintar" } });
    const id = String(made.row?.id);
    const put = await send("PUT", `data/rows/${id}`, { values: {}, body: "de blanco" });
    const gone = await send("DELETE", `data/rows/${id}`);
    const back = await send("POST", `data/rows/${id}/restore`);
    expect(back.row).toMatchObject({
      id,
      type: "t_tarea",
      values: { f_titulo: "Pintar" },
      body: "de blanco",
      created: store.get(id)?.entity.created,
    });
    const twin = await send("POST", rows, { copy: id, title: "Pintar (copia)" });
    expect(twin.row).toMatchObject({ values: { f_titulo: "Pintar (copia)" }, body: "de blanco" });
    const page = await send("POST", "pages", { title: "Casa" });
    const pageGone = await send("DELETE", `pages/${page.page?.id}`);
    const pageBack = await send("POST", `pages/${page.page?.id}/restore`);
    expect(pageBack.page).toEqual(page.page && expect.objectContaining({ id: page.page.id }));
    const seqs = [made, put, gone, back, twin, page, pageGone, pageBack].map((x) => x.seq ?? 0);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(seqs.at(-1)).toBe(store.version());
  });

  it("DT-42 · a shared device gets none, nor does one signed out; a request that makes no sense is refused", async () => {
    expect((await get("copy?since=x")).status).toBe(400);
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'portatil'").run();
    const shared = await get("copy");
    expect([shared.status, await shared.json()]).toEqual([403, { error: "personal-device-only" }]);
    db.prepare("UPDATE devices SET trust = 'personal' WHERE name = 'portatil'").run();
    expect((await get("copy", { authorization: "Bearer nada" })).status).toBe(401);
  });
});
