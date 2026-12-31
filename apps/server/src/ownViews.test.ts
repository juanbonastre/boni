import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, readStore } from "@boni/agent";
import { type FieldDef, label, newId } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { undoHand } from "./audit.ts";
import { addUser } from "./auth.ts";
import { ROW_UI, rowUiOf } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { viewsTold } from "./ownViewActions.ts";
import { listViews } from "./ownViews.ts";
import { createPage, getPage } from "./pages.ts";
import { pageRead } from "./screen.ts";

/**
 * D-170: the views he builds by talking to Boni (docs/vistas.md §2), over HTTP with a scripted planner: drawn in the
 * conversation and saved by nobody but his hand, used by a tab or a page's table, and never telling of what is closed.
 */
const PASSWORD = "una contraseña larga de ejemplo";
const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let http: Server;
let base: string;
const tokens: Record<string, string> = {};
const plans: unknown[] = [];
/** What the planner was told, turn by turn. */
const asked: string[] = [];

const LIBROS = newId("t");
const DIARIO = newId("t");
const L = {
  titulo: newId("f"),
  paginas: newId("f"),
  estado: newId("f"),
  leido: newId("f"),
  sigue: newId("f"),
  portada: newId("f"),
};
const D = { titulo: newId("f"), animo: newId("f") };
const O = { leyendo: newId("o"), acabado: newId("o") };

type Turn = {
  run: string;
  status: string;
  error: string | null;
  pending: {
    id: string;
    view: { rows: { arg: string; value: string; detail?: string; empty?: boolean }[] };
  } | null;
  proposals: unknown[];
  reply: unknown;
};
const send = async (as: string, path: string, body: unknown = {}, method = "POST") =>
  (await (
    await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    })
  ).json()) as Record<string, unknown>;
/** The calls of one turn of his: each action with its arguments as they are. */
async function turn(...calls: [string, Record<string, unknown>][]): Promise<Turn> {
  plans.push({
    version: 1,
    steps: calls.map(([tool, args], i) => ({
      id: `s${i + 1}`,
      op: "call",
      tool,
      args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, { lit: v }])),
    })),
  });
  return (await send("personal", "/api/agent/turn", {
    text: "hazme una vista de mis libros",
  })) as unknown as Turn;
}
async function told(tool: string, args: unknown) {
  const r = (await send("claude", "/api/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: tool, arguments: args },
  })) as { result: { isError?: boolean; content: { text: string }[] } };
  return { error: !!r.result.isError, text: r.result.content[0]?.text ?? "" };
}
const field = (id: string, key: string, name: string, type: FieldDef["type"], more = {}) => ({
  id,
  key,
  name,
  type,
  label: own,
  ...more,
});
const collection = (id: string, key: string, name: string, fields: unknown[], titleField: string) =>
  host.store(1).applySchema(
    {
      op: "create_type",
      type: {
        id,
        key,
        name,
        fields,
        titleField,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    } as never,
    { actor: "user" },
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-vistas-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const planner = fakePlanner([]);
  planner.complete = async (req) => {
    asked.push(JSON.stringify(req));
    return { json: plans.shift(), usage: { input: 1, output: 1 }, model: "fake" };
  };
  host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: planner },
    tz: "Europe/Madrid",
  });
  const option = (id: string, name: string) => ({ id, name, label: own });
  collection(
    LIBROS,
    "libros",
    "Libros",
    [
      field(L.titulo, "titulo", "Título", "text"),
      field(L.paginas, "paginas", "Páginas", "number"),
      field(L.estado, "estado", "Estado", "select", {
        options: [option(O.leyendo, "Leyendo"), option(O.acabado, "Acabado")],
      }),
      field(L.portada, "portada", "Portada", "file"),
      field(L.leido, "leido", "Leído", "date"),
      field(L.sigue, "sigue", "Sigue a", "relation", { relation: { target: LIBROS, many: false } }),
    ],
    L.titulo,
  );
  collection(
    DIARIO,
    "diario",
    "Diario secreto",
    [
      field(D.titulo, "titulo", "Título", "text"),
      field(D.animo, "animo", "Ánimo", "select", { options: [option(newId("o"), "Bien")] }),
    ],
    D.titulo,
  );
  host.store(1).setAiAccess(DIARIO, "restricted", "prueba");
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write: true,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const session = (as: string, o: Record<string, unknown> = {}) => {
    tokens[as] = issueSession(db, "elena", as, { listener: "tailnet", ...o })?.token as string;
  };
  session("personal", { kind: "android" });
  session("claude");
  session("lector", { scope: ["read"] });
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const SPEC = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [
    { id: "portada", name: "Portada", kind: "image" },
    { id: "largo", name: "Largo", kind: "number" },
    { id: "como", name: "Cómo va", kind: "option" },
  ],
  pieces: [
    { type: "image", slot: "portada", height: "l" },
    { type: "title" },
    { type: "bar", slot: "largo", of: 500 },
    { type: "value", slot: "como", look: "small" },
  ],
};
const SLOTS = { portada: L.portada, largo: L.paginas, como: L.estado };
const id = () => newId("e");
const save = (more: Record<string, unknown> = {}, as = "personal") =>
  send(as, "/api/views", {
    id: id(),
    name: "Ficha con portada",
    spec: SPEC,
    type: LIBROS,
    slots: SLOTS,
    ...more,
  });
type Saved = { view: { id: string; version: number; name: string }; tab: { id: string } };
const tabs = () => rowUiOf(host.store(1), LIBROS).views;
beforeEach(() => {
  const store = host.store(1);
  for (const v of listViews(store)) store.remove(v.id, { actor: "user" });
  store.setSetting(`${ROW_UI}${LIBROS}`, "{}");
});

describe("D-170: a view of his own is drawn, saved by his hand and used", () => {
  it("«hazme una vista de mis libros»: it is shown with its slots filled, and nothing is saved", async () => {
    const t = await turn([
      "screen.draft_view",
      { collection: "libros", name: "Ficha", view: SPEC, slots: { lit: { Largo: "paginas" } } },
    ]);
    expect(t.error).toBeNull();
    const said = JSON.stringify(t);
    expect(said).toContain("draft_view");
    expect(said).toContain(L.portada);
    expect(listViews(host.store(1))).toEqual([]);
    expect(tabs()).toEqual([]);
  });

  it("a drawing with a piece Boni has not, a slot it has not or a column that does not fit is refused, saying so", async () => {
    for (const [args, code] of [
      [{ view: { ...SPEC, pieces: [{ type: "html", text: "<b>" }] } }, "tool-bad-view"],
      [{ view: SPEC, slots: { portada: "paginas" } }, "tool-bad-view"],
      [{ view: SPEC, slots: { nada: "paginas" } }, "tool-bad-view"],
      [{ view: SPEC, slots: { largo: "nada" } }, "tool-unknown-field"],
      [{ from: "Una que no hay" }, "tool-no-such-view"],
      [{ view: SPEC, collection: "diario" }, "tool-unknown-type"],
    ] as const) {
      const t = await turn(["screen.draft_view", { collection: "libros", name: "Ficha", ...args }]);
      expect(t.error, JSON.stringify(args)).toBe(code);
    }
  });

  it("D-176 · in a turn that looks first: his views are told beside the message, a drawing that does not fit goes back with why, and it is mended", async () => {
    await save();
    asked.length = 0;
    const draw = (view: unknown) => ({
      text: "",
      calls: [
        {
          id: "t0",
          name: "screen_draft_view",
          args: { collection: "libros", name: "Otra", view, slots: { largo: "paginas" } },
        },
      ],
    });
    plans.push(draw({ ...SPEC, pieces: [{ type: "html", text: "<b>" }] }), draw(SPEC), {
      text: "Aquí la tienes.",
      calls: [],
    });
    const t = await host.agent(1).turn({
      text: "hazme otra vista de mis libros",
      origin: { kind: "turn", trust: "personal" },
      looks: true,
    });
    expect([t.status, t.error]).toEqual(["done", null]);
    expect(t.replies.map((r) => r.component)).toEqual(["draft_view", "text"]);
    expect(asked[0]).toContain("his_views");
    expect(asked[0]).toContain("Ficha con portada");
    expect(asked[1]).toMatch(/tool-bad-view[^}]*why/);
    expect(listViews(host.store(1))).toHaveLength(1);
  });

  it("his hand saves it and its tab, once however many times it is sent; a session that only reads does not", async () => {
    const mine = id();
    const a = (await save({ id: mine })) as unknown as Saved;
    const b = (await save({ id: mine })) as unknown as Saved;
    expect(a.view.id).toBe(mine);
    expect(b.tab.id).toBe(a.tab.id);
    // Beside the table the collection showed, which was kept nowhere yet: that one is not lost.
    expect(tabs()).toEqual([
      { id: "v_inicio", name: "Tabla", layout: "table" },
      { id: a.tab.id, name: "Ficha con portada", layout: "own", own: { view: mine, slots: SLOTS } },
    ]);
    expect((await send("personal", "/api/views", {}, "GET")).views).toMatchObject([
      { id: mine, name: "Ficha con portada", spec: SPEC, uses: 1 },
    ]);
    expect((await save({}, "lector")).error).toBeTruthy();
    // «Guardar como otra» with the name of one he has: it is told apart, as the chat finds them by their names.
    expect(((await save({ name: "ficha con PORTADA" })) as unknown as Saved).view.name).toBe(
      "ficha con PORTADA 2",
    );
  });

  it("what does not fit saves neither the view nor its tab", async () => {
    for (const [more, code] of [
      [{ name: "" }, "bad-name"],
      [{ name: "a".repeat(61) }, "bad-name"],
      [{ spec: { ...SPEC, script: "x" } }, "bad-view"],
      [{ slots: { portada: L.paginas } }, "bad-slots"],
      [{ slots: { portada: D.animo } }, "bad-slots"],
      [{ type: "t_nada" }, "not-found"],
      [{ id: "otro" }, "bad-id"],
    ] as const)
      expect((await save(more)).error, JSON.stringify(more)).toBe(code);
    expect(listViews(host.store(1))).toEqual([]);
    expect(tabs()).toEqual([]);
  });

  it("«Guardar cambios» changes it where it is used; over one changed meanwhile it is refused with the one there is", async () => {
    const { view } = (await save()) as unknown as Saved;
    const other = { ...SPEC, shape: "rows" };
    const put = (body: unknown) => send("personal", `/api/views/${view.id}`, body, "PUT");
    const next = (await put({ spec: other, base: view.version })) as unknown as Saved;
    expect(next.view).toMatchObject({ spec: other, name: "Ficha con portada" });
    expect(await put({ name: "Otra", base: view.version })).toMatchObject({
      error: "stale",
      view: { version: next.view.version },
    });
    expect((await put({ name: "Otra" })).error).toBe("bad-base");
    // Its own name is its own; another's gets a number, as a new one does.
    await save({ name: "Otra" });
    for (const [name, is] of [
      ["Ficha con portada", "Ficha con portada"],
      ["otra", "otra 2"],
    ]) {
      const base = listViews(host.store(1)).find((v) => v.id === view.id)?.version;
      expect(((await put({ name, base })) as unknown as Saved).view.name).toBe(is);
    }
  });

  it("the chat reads the ones he has and uses one in a tab and in a page's table, by its name", async () => {
    const { view } = (await save()) as unknown as Saved;
    host.store(1).setSetting(`${ROW_UI}${LIBROS}`, "{}");
    const page = createPage(
      host.store(1),
      {
        title: "Lecturas",
        spec: {
          version: 1,
          blocks: [{ id: "b_tabla", type: "database", source: LIBROS, view: { layout: "table" } }],
        },
      },
      "movil-ejemplo",
    ).id;
    const own = { view: "ficha con portada", slots: { como: "estado" } };
    const t = await turn(
      ["views.list", {}],
      ["schema.set_view", { type: "libros", name: "Fichas", view: { layout: "own", own } }],
      ["pages.change_block", { page, block: "b_tabla", set: { view: { layout: "own", own } } }],
    );
    expect(t.error).toBeNull();
    expect(tabs()).toMatchObject([
      { name: "Tabla", layout: "table" },
      { name: "Fichas", own: { view: view.id, slots: SLOTS } },
    ]);
    const block = () => getPage(host.store(1), page)?.spec.blocks[0];
    expect(block()).toMatchObject({
      view: { layout: "own", own: { view: view.id, slots: SLOTS } },
    });
    // Another setting of the block, or one slot, leaves the rest as it was.
    const u = await turn(
      [
        "pages.change_block",
        { page, block: "b_tabla", set: { view: { sort: { field: "titulo" } } } },
      ],
      [
        "pages.change_block",
        { page, block: "b_tabla", set: { view: { own: { slots: { largo: null } } } } },
      ],
    );
    expect(u.error).toBeNull();
    expect(block()).toMatchObject({
      view: {
        sort: { field: L.titulo },
        own: { view: view.id, slots: { portada: L.portada, como: L.estado } },
      },
    });
    expect(JSON.stringify(block())).not.toContain("largo");
    const said = JSON.stringify(pageRead(host.store(1), page, 0, { zone: "Europe/Madrid" }));
    expect(said).toContain("Ficha con portada");
    // An assistant too, and it is told what is wrong.
    expect(
      (await told("pages_set_view", { page, block: "b_tabla", view: { layout: "own" } })).error,
    ).toBe(false);
    const bad = await told("pages_set_view", {
      page,
      block: "b_tabla",
      view: { layout: "own", own: { view: "ficha con portada", slots: { largo: "titulo" } } },
    });
    expect(bad.text).toContain("does not fit");
  });

  it("«Guardar cambios» from a drawing over another collection gives it its tab too, or changes nothing", async () => {
    const { view } = (await save()) as unknown as Saved;
    const put = (body: object) => send("personal", `/api/views/${view.id}`, body, "PUT");
    const less = { portada: L.portada, como: L.estado };
    const bad = await put({
      spec: { ...SPEC, size: "s" },
      base: view.version,
      type: LIBROS,
      slots: { como: L.paginas },
    });
    expect(bad.error).toBe("bad-slots");
    expect(listViews(host.store(1))[0]).toMatchObject({ version: view.version, spec: SPEC });
    const ok = await put({
      spec: { ...SPEC, size: "s" },
      base: view.version,
      type: LIBROS,
      slots: less,
    });
    expect(ok.tab).toMatchObject({ own: { view: view.id, slots: less } });
    expect(tabs()).toHaveLength(2);
  });

  it("his turn is told the views he has, whole when there are few or he names one, and never one it cannot read", async () => {
    const store = host.store(1);
    for (const n of ["Una", "Dos", "Tres", "Cuatro"]) await save({ name: `Ficha ${n}` });
    const ro = readStore(store);
    const told = viewsTold(ro, ["ponme los juegos como la ficha DOS"]);
    expect(told[0]?.name).toBe("Ficha Dos");
    expect(told).toHaveLength(4);
    expect(told.map((v) => "view" in v)).toEqual([true, false, false, false]);
    expect(told[1]?.slots[0]).toEqual({ slot: "portada", name: "Portada", takes: "image" });
    for (const v of listViews(store).slice(1)) store.remove(v.id, { actor: "user" });
    expect(viewsTold(ro, ["hola"])).toMatchObject([{ view: SPEC }]);
  });

  it("one he has goes to another collection as a tab beside its table; and Undo of its making takes it away", async () => {
    const { view } = (await save()) as unknown as Saved;
    const store = host.store(1);
    const JUEGOS = newId("t");
    const j = { nombre: newId("f"), horas: newId("f") };
    collection(
      JUEGOS,
      "juegos",
      "Juegos",
      [field(j.nombre, "nombre", "Nombre", "text"), field(j.horas, "horas", "Horas", "number")],
      j.nombre,
    );
    const put = (slots: unknown) =>
      send("personal", `/api/views/${view.id}/tab`, { type: JUEGOS, slots });
    expect((await put({ portada: j.horas })).error).toBe("bad-slots");
    for (const slots of [{}, { largo: j.horas }])
      expect((await put(slots)).tab).toMatchObject({ own: { view: view.id, slots } });
    expect(rowUiOf(store, JUEGOS).views.map((v) => v.name)).toEqual(["Tabla", "Ficha con portada"]);
    expect((await send("personal", "/api/views", {}, "GET")).views).toMatchObject([{ uses: 2 }]);
    // By his hand, so «Auditoría» has it and takes it back.
    const seqs = store
      .handOps({ limit: 50 })
      .filter((o) => o.target === view.id)
      .map((o) => o.seq);
    expect(undoHand(store, "movil-ejemplo", { seqs })).toBe(1);
    expect(listViews(store)).toEqual([]);
  });

  it("a view made for a collection says nothing of it once that is closed, and what is closed does not become its name", async () => {
    const store = host.store(1);
    const SESIONES = newId("t");
    const f = { titulo: newId("f"), nota: newId("f") };
    collection(
      SESIONES,
      "sesiones",
      "Sesiones",
      [field(f.titulo, "titulo", "Título", "text"), field(f.nota, "nota", "Nota", "number")],
      f.titulo,
    );
    store.create(
      SESIONES,
      { [f.titulo]: { value: "Palabra cerrada", label: own } },
      { actor: "user" },
    );
    const spec = {
      version: 1,
      shape: "cards",
      slots: [{ id: "a", name: "Angustia", kind: "number" }],
      pieces: [{ type: "title" }, { type: "stars", slot: "a" }],
    };
    const { view } = (await save({
      name: "Terapia en estrellas",
      spec,
      type: SESIONES,
      slots: { a: f.nota },
    })) as unknown as Saved;
    const says = async () => {
      asked.length = 0;
      await turn(["views.list", {}]);
      return `${asked.join("")}${(await told("search", { query: "terapia" })).text}${(await told("read", { id: view.id })).text}`;
    };
    expect(await says()).toContain("Angustia");
    store.setAiAccess(SESIONES, "restricted", "prueba");
    expect(await says()).not.toMatch(/Angustia|Terapia/);
    expect((await turn(["screen.draft_view", { collection: "libros", from: view.id }])).error).toBe(
      "tool-no-such-view",
    );
    // Known only to exist: its titles pass through a plan, and end where he sees them, never in what is told later.
    store.setAiAccess(SESIONES, "opaque", "prueba");
    plans.push({
      version: 1,
      steps: [
        { id: "q", op: "call", tool: "entities.query", args: { type: { lit: "sesiones" } } },
        {
          id: "s",
          op: "call",
          tool: "screen.draft_view",
          args: {
            collection: { lit: "libros" },
            view: { lit: SPEC },
            name: { ref: "$q.items[0].titulo" },
          },
        },
      ],
    });
    const t = (await send("personal", "/api/agent/turn", { text: "ponle ese nombre" })) as unknown;
    expect((t as Turn).error).toBe("tool-bad-view");
    store.setAiAccess(SESIONES, "restricted", "prueba");
  });

  it("only his hand takes one away: a connected assistant is told so, and nothing goes", async () => {
    const { view } = (await save()) as unknown as Saved;
    for (const ref of [{ id: view.id }, { ids: [view.id] }]) {
      const r = await told("trash", ref);
      expect(r.error).toBe(true);
      expect(r.text).toContain("his to take away");
    }
    expect(listViews(host.store(1))).toHaveLength(1);
  });

  it("changing something else of where it is used leaves its slots, also one the model cannot judge, and one that is gone", async () => {
    const store = host.store(1);
    const FOTOS = newId("t");
    const foto = { titulo: newId("f"), archivo: newId("f"), de: newId("f") };
    collection(
      FOTOS,
      "fotos_mias",
      "Fotos mías",
      [
        field(foto.titulo, "titulo", "Título", "text"),
        field(foto.archivo, "archivo", "Archivo", "file"),
      ],
      foto.titulo,
    );
    store.applySchema(
      {
        op: "add_field",
        type: LIBROS,
        field: field(foto.de, "foto", "Foto", "relation", {
          relation: { target: FOTOS, many: false },
        }),
      } as never,
      { actor: "user" },
    );
    const slots = { ...SLOTS, portada: foto.de };
    const { view } = (await save({ slots })) as unknown as Saved;
    store.setAiAccess(FOTOS, "restricted", "prueba");
    const page = createPage(
      store,
      {
        title: "Lecturas",
        spec: {
          version: 1,
          blocks: [
            {
              id: "b_tabla",
              type: "database",
              source: LIBROS,
              view: { layout: "own", own: { view: view.id, slots } },
            },
          ],
        },
      },
      "movil-ejemplo",
    ).id;
    const sorted = { view: { sort: { field: "titulo" } } };
    const change = () => turn(["pages.change_block", { page, block: "b_tabla", set: sorted }]);
    expect((await change()).error).toBeNull();
    const now = () => getPage(store, page)?.spec.blocks[0];
    expect(now()).toMatchObject({ view: { sort: {}, own: { view: view.id, slots } } });
    const t = await turn([
      "schema.set_view",
      { type: "libros", name: "Ficha con portada", view: { layout: "own" } },
    ]);
    expect(t.error).toBeNull();
    expect(tabs().at(-1)?.own).toEqual({ view: view.id, slots });
    store.remove(view.id, { actor: "user" });
    expect((await change()).error).toBeNull();
    expect(now()).toMatchObject({ view: { own: { view: view.id, slots } } });
  });

  it("a body that is no drawing at all is refused as one, and a slot called as something every object has is filled as any", async () => {
    let deep: unknown = { type: "line" };
    for (let n = 0; n < 500; n++) deep = { type: "row", pieces: [deep] };
    for (const piece of [{ type: { toString: 1 } }, [], null, deep])
      expect((await save({ spec: { ...SPEC, pieces: [piece] } })).error).toBe("bad-view");
    const spec = {
      version: 1,
      shape: "rows",
      slots: [{ id: "constructor", name: "Estado", kind: "any" }],
      pieces: [{ type: "title" }, { type: "value", slot: "constructor" }],
    };
    const t = await turn(["screen.draft_view", { collection: "libros", name: "F", view: spec }]);
    expect(JSON.stringify(t)).toContain(`constructor\\":\\"${L.estado}`);
  });

  it("one a newer Boni wrote is not read as one, nor written over", async () => {
    const store = host.store(1);
    const { view } = (await save()) as unknown as Saved;
    const by = label("own", "personal", [{ kind: "code", id: "views" }]);
    store.update(view.id, { f_spec: { value: '{"version":2}', label: by } }, { actor: "system" });
    const [now] = listViews(store);
    expect(now?.spec).toBeNull();
    const put = await send(
      "personal",
      `/api/views/${view.id}`,
      { name: "Otra", base: now?.version },
      "PUT",
    );
    expect(put.error).toBe("unreadable");
    const t = await turn([
      "screen.draft_view",
      { collection: "libros", from: "Ficha con portada" },
    ]);
    expect(t.error).toBe("tool-no-such-view");
  });
});
