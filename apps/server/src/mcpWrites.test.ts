/**
 * What a connected assistant writes through the MCP ends up where and as it was said, or the assistant is told why not
 * (task 307, D-108): on the real server, over invented notes. How a tool's arguments are read is `mcpArgs.ts`.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueSession } from "@boni/identity";
import type { UserStore } from "@boni/store";
import { textMark } from "@boni/views";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { ROW_UI, TREE_UI } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { getPage } from "./pages.ts";
import { QUICK_UI } from "./quickForm.ts";
import { seed } from "./seed.test-util.ts";

type Args = Record<string, unknown>;

let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let store: UserStore;
let base = "";
const tokens = { ana: "", uno: "", otro: "" };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-writes-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", "una contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  seed(
    store,
    [
      { key: "proyecto", name: "Proyectos", folder: "proyectos/" },
      { key: "archivo", name: "Archivos", folder: "archivos/", files: true },
      {
        key: "tarea",
        name: "Tareas",
        folder: "",
        fields: {
          dia: "date",
          horas: "number",
          lugar: "text",
          hecha: "checkbox",
          estado: { type: "select", options: ["Abierta", "Hecha"] },
          temas: { type: "multiselect", options: ["Casa", "Bares, restaurantes"] },
          proyecto: { type: "relation", to: "proyecto" },
          proyectos: { type: "relation", to: "proyecto", many: true },
        },
      },
    ],
    { "proyectos/uno.md": "# Uno\n", "proyectos/dos.md": "# Dos\n" },
  );
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  for (const who of ["ana", "uno", "otro"] as const)
    tokens[who] = issueSession(db, "ana", who, { listener: "tailnet" })?.token as string;
});

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function send(method: string, path: string, body: unknown, who: keyof typeof tokens) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
async function tool(name: string, args: unknown = {}, who: "uno" | "otro" = "uno") {
  const params = { name, arguments: args };
  const { body } = await send(
    "POST",
    "/api/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params },
    who,
  );
  const text = body.result.content[0].text as string;
  return {
    error: body.result.isError as boolean,
    text,
    json: body.result.isError ? null : JSON.parse(text),
  };
}
/** One that has to be done. */
async function done(name: string, args: Args, who: "uno" | "otro" = "uno") {
  const r = await tool(name, args, who);
  expect([name, r.error, r.error ? r.text : ""]).toEqual([name, false, ""]);
  return r.json;
}
/** One that has to be refused, with these words, and leave everything as it was. */
async function refused(name: string, args: unknown, why: RegExp) {
  const before = store.version();
  const r = await tool(name, args);
  expect([name, args, r.error, r.text]).toEqual([name, args, true, expect.stringMatching(why)]);
  expect(store.version()).toBe(before);
}

const TEXT = "Primera línea.\n\nSegunda línea.\n\n- un punto\n- otro punto";
let id = "";
let count = 0;
const note = async (body = TEXT, properties: Args = {}) =>
  (await done("create", { collection: "Tareas", title: `Tarea ${++count}`, body, properties }))
    .id as string;
const body = (of = id) => store.get(of)?.entity.body;
const value = (key: string, of = id) => store.get(of)?.entity.values[`f_${key}`] ?? null;
const options = (key: string) =>
  Object.values(store.schema().types)
    .find((t) => t.key === "tarea")
    ?.fields.find((f) => f.key === key)
    ?.options?.map((o) => o.name);

beforeEach(async () => {
  id = await note(TEXT, { horas: 2, estado: "Abierta", lugar: "Aula" });
});

describe("what an assistant sends is taken whole or refused (D-108)", () => {
  it("D-156 · a done box is asked for by its op or by its value, one nobody has touched too, and never finds nothing in silence", async () => {
    const [ticked, unticked] = [
      await note(TEXT, { hecha: true }),
      await note(TEXT, { hecha: false }),
    ];
    const found = async (rule: Args) => {
      const rows = await done("query", {
        collection: "Tareas",
        filter: [{ property: "hecha", ...rule }],
        limit: 100,
      });
      const ids = (rows as { id: string }[]).map((x) => x.id);
      return [ticked, unticked, id].map((x) => ids.includes(x));
    };
    for (const no of [
      { op: "unchecked" },
      { op: "is", value: false },
      { op: "is", value: "false" },
      { op: "is", value: "unchecked" },
      { op: "is_not", value: true },
    ])
      expect([no, await found(no)]).toEqual([no, [false, true, true]]);
    for (const yes of [
      { op: "checked" },
      { op: "is", value: true },
      { op: "is_not", value: false },
    ])
      expect([yes, await found(yes)]).toEqual([yes, [true, false, false]]);
    for (const odd of [
      { op: "is", value: "pendiente" },
      { op: "contains", value: "false" },
    ])
      await refused(
        "query",
        { collection: "Tareas", filter: [{ property: "hecha", ...odd }] },
        /hecha is a checkbox: op checked or unchecked/,
      );
    const ask = (rule: Args) => ({ collection: "Tareas", filter: [rule] });
    await refused(
      "query",
      ask({ property: "hecha", op: "checked", value: false }),
      /takes no value/,
    );
    await refused(
      "query",
      ask({ property: "dia", op: "is", value: "octubre" }),
      /"octubre" is no date/,
    );
    await refused("query", ask({ property: "horas", op: "gt", value: "mucho" }), /is no number/);
  });

  it("D-108 · an argument that a tool does not take is refused by its name, with the one it takes, and nothing is done", async () => {
    await refused(
      "edit",
      { id, old_text: "Segunda línea.", text: "Otra." },
      /^edit has no "text" \(perhaps "new_text" for "text"\): it takes .*new_text.*Nothing was done$/,
    );
    await refused(
      "query",
      { collection: "Tareas", filters: [{ property: "horas", op: "gt", value: 99 }] },
      /^query has no "filters" \(perhaps "filter" for "filters"\)/,
    );
    await refused(
      "create",
      { collection: "Tareas", title: "x", text: "Su texto" },
      /no "text".*body/,
    );
    await refused(
      "create",
      { collection: "Tareas", title: "x", horas: 3 },
      /no "horas".*properties/,
    );
    await refused("set_properties", { id, horas: 3 }, /no "horas"/);
    await refused("set_description", { collection: "Tareas", text: "x" }, /no "text"/);
    await refused("move_note", { id, inside: "x" }, /no "inside": it takes id, type/);
    // What goes inside an argument too: a property of a new collection, a rule of a filter, a block, a view.
    const made = { name: "Recetas", description: "Las de casa" };
    await refused("create_collection", { ...made, fields: [{ name: "Raciones" }] }, /no "fields"/);
    await refused(
      "create_collection",
      { ...made, properties: [{ name: "Raciones", kind: "number" }] },
      /no "kind"/,
    );
    await refused(
      "query",
      { collection: "Tareas", filter: [{ field: "horas", op: "gt", value: 1 }] },
      /a rule has no "field": it takes property, op, value/,
    );
    const view = { layout: "table", filters: [{ field: "horas", op: "gt", value: 1 }] };
    await refused(
      "collection_view",
      { type: "tarea", name: "Largas", view },
      /bad-view: .*filters/,
    );
    const rule = (r: Args) => ({
      type: "tarea",
      name: "Largas",
      view: { layout: "table", sort: null, filter: [r] },
    });
    await refused("collection_view", rule({ property: "horas", op: "gt", value: 1 }), /"property"/);
    // One with no value filtered nothing: the tab showed every note.
    await refused("collection_view", rule({ field: "estado", op: "is" }), /has no value/);
    await refused("collection_view", { type: "tarea", name: "Largas" }, /give view, or remove/);
    await done("collection_view", rule({ field: "horas", op: "gt", value: 1 }));
    await done("collection_view", { type: "tarea", name: "Largas", remove: true });
  });

  it("D-108 · every tool of the list refuses what it does not take, whichever it is", async () => {
    const { body: listed } = await send(
      "POST",
      "/api/mcp",
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      "uno",
    );
    const names = (listed.result.tools as { name: string }[]).map((t) => t.name);
    expect(names.length).toBeGreaterThan(30);
    for (const name of names)
      await refused(name, { inventado: 1 }, /(no "inventado"|takes no arguments|takes only)/);
  });

  it("a value of another kind is refused, a number written as a text is that number, and a null is an argument not given", async () => {
    await refused(
      "query",
      { collection: "Tareas", filter: { property: "horas" } },
      /filter: expected a list, not an object/,
    );
    await refused(
      "set_properties",
      { id, properties: '{"horas":3}' },
      /properties: expected an object, not a text/,
    );
    await refused("set_properties", '{"id":"x"}', /arguments: expected an object/);
    await refused("append", { id }, /^text: missing/);
    expect(await done("query", { collection: "Tareas", limit: "1", offset: null })).toHaveLength(1);
  });

  it("what it says of the note beside its id has to be so: another title or collection is not ignored", async () => {
    const title = String(value("title"));
    const why = /not the title of the note with that id.*set_properties/;
    await refused("edit", { id, title: "Título nuevo", old_text: "Segunda", new_text: "2ª" }, why);
    await refused("append", { id, title: "Otra nota", text: "x" }, why);
    await refused("trash", { id, title: "Otra nota" }, why);
    await refused("trash", { id, ids: [await note()] }, /ids/);
    await refused("append", { id, collection: "Proyectos", text: "x" }, /not in Proyectos/);
    await done("append", { id, title, collection: "Tareas", text: "Fin." });
    expect(body()).toBe(`${TEXT}\nFin.`);
  });

  it("an edit never deletes for a text it was not given, nor picks one place among several", async () => {
    for (const x of [{}, { new_text: null }])
      await refused("edit", { id, old_text: "Segunda línea.", ...x }, /new_text/);
    await refused("edit", { id, body: null }, /^give body.*old_text and new_text/);
    await refused(
      "edit",
      { id, old_text: "Segunda", new_text: "2ª", body: "Todo", version: 1 },
      /not both/,
    );
    const twice = await note("- a\n- a\n- a");
    await refused("edit", { id: twice, old_text: "- a\n- a", new_text: "- b" }, /more than once/);
    // With an empty text it does say it: that one deletes.
    await done("edit", { id, old_text: "Segunda línea.\n\n", new_text: "" });
    expect(body()).toBe("Primera línea.\n\n- un punto\n- otro punto");
  });

  it("a note with the line ends of Windows is changed as the assistant read it", async () => {
    const crlf = await note("uno\r\ndos\r\ntres");
    await done("edit", { id: crlf, old_text: "uno\ndos", new_text: "uno y dos" });
    expect(body(crlf)?.replaceAll("\r", "")).toBe("uno y dos\ntres");
    await done("edit", { id: crlf, old_text: "tres", new_text: "tres\ncuatro" });
    await done("edit", { id: crlf, old_text: "dos\ntres\ncuatro", new_text: "dos y ya" });
    expect(body(crlf)).toBe("uno y dos y ya");
  });

  it("a value that is not one of its kind makes no option nor drops a part, and the options made are said", async () => {
    const before = [options("estado"), options("temas")];
    await refused("set_properties", { id, properties: { estado: { name: "Hecha" } } }, /estado/);
    await refused("set_properties", { id, properties: { estado: ["Hecha", "Abierta"] } }, /estado/);
    await refused("set_properties", { id, properties: { estado: true } }, /estado/);
    await refused("set_properties", { id, properties: { temas: "Casa, Trabajo" } }, /temas.*list/);
    await refused("set_properties", { id, properties: { proyecto: ["Uno", "Dos"] } }, /proyecto/);
    await refused("set_properties", { id, properties: { horas: "" } }, /horas.*null/);
    await refused("set_properties", { id, properties: {} }, /properties/);
    expect([options("estado"), options("temas")]).toEqual(before);
    const r = await done("set_properties", { id, properties: { temas: ["Casa", "Jardín"] } });
    expect(r.new_options).toEqual({ temas: ["Jardín"] });
    await done("undo", { run: r.run });
    expect(options("temas")).toEqual(before[1]);
  });

  it("a file whose content is not base64 is not kept broken", async () => {
    for (const content_base64 of ["hola, esto es texto", "data:text/csv;base64,aG9sYQ=="])
      await refused("upload_file", { path: "datos/a.csv", content_base64 }, /base64/);
    await done("upload_file", { path: "datos/a.csv", content_base64: "aG9sYQ==" });
    // The alphabet of addresses is base64 too.
    await done("upload_file", { path: "datos/c.bin", content_base64: "-_-_" });
  });

  it("a collection keeps its options, its place and its reminders when what was said of them is not clear", async () => {
    const field = { type: "tarea", field: "temas" };
    await refused("change_property", { ...field, options: "Casa, Otra" }, /options/);
    const some = { type: "tarea", field: "estado", options: ["Abierta", { name: "Hecha" }] };
    await refused("change_property", some, /^options-need-a-list: /);
    expect(options("temas")).toContain("Bares, restaurantes");
    await done("create_collection", {
      name: "Reuniones",
      description: "Las del trabajo",
      inside: "Proyectos",
    });
    await refused("move_collection", { type: "reuniones" }, /parent: missing/);
    await done("set_roles", { type: "tarea", roles: { date: "dia" } });
    const calendar = (await done("calendars_add", { type: "tarea" })).id;
    await done("calendars_reminders", { calendar, timed: "10m" });
    await refused(
      "calendars_reminders",
      { calendar, timed: "diez minutos antes" },
      /^bad-reminders: /,
    );
    await refused("calendars_split", { calendar }, /field: missing/);
  });

  it("a view filtered by the name of an option or a record is kept by its id, and one that is none is refused", async () => {
    const page = (await done("pages_create", { title: "Resumen" })).id;
    const table = (value: unknown, field = "estado") => ({
      page,
      block: {
        type: "database",
        collection: "tarea",
        view: { layout: "table", filter: [{ field, op: "is", value }] },
      },
    });
    await refused("pages_add_block", table("Aplazada"), /no-such-value: /);
    await done("pages_add_block", table("Hecha"));
    await done("pages_add_block", table("Uno", "proyecto"));
    const uno = store.list(
      Object.values(store.schema().types).find((t) => t.key === "proyecto")?.id as string,
    );
    const kept = JSON.stringify(getPage(store, page)?.spec);
    expect(kept).toContain('"value":"o_hecha"');
    expect(kept).toContain(
      `"value":"${uno.find((e) => e.entity.values.f_title === "Uno")?.entity.id}"`,
    );
    await refused(
      "pages_add_block",
      { page, block: { type: "text", content: "x" } },
      /^bad-block: a text block has text/,
    );
  });

  it("a refusal says what to do, and a message that is no call is answered as one", async () => {
    await refused("rename_collection", { type: "nada", name: "x" }, /^unknown-type: .*collections/);
    await refused("undo", { run: "otra" }, /only this server's runs/);
    const { status, body: answer } = await send("POST", "/api/mcp", [null], "uno");
    expect([status, answer[0].error.code]).toEqual([200, -32600]);
  });
});

/** Everything a write can change, to be compared: the notes that are not in the trash, the collections, the settings. */
function all() {
  const { types } = store.schema();
  const byKey = (x: object) => Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1));
  const notes = Object.values(types).flatMap((t) =>
    store
      .list(t.id)
      .map(({ entity: e, labels }) => [e.id, e.type, byKey(e.values), e.body, byKey(labels)]),
  );
  const kept = [
    "calendar/defs",
    ...Object.keys(types).flatMap((t) => [`${ROW_UI}${t}`, `${TREE_UI}${t}`, `${QUICK_UI}${t}`]),
  ];
  return {
    notes: notes.sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
    types: Object.values(types).map(({ schemaVersion: _, ...t }) => byKey(t)),
    settings: kept.map((k) => [k, store.setting(k)]),
  };
}

describe("what an assistant wrote is taken back, and is there once (task 307)", () => {
  it("«Deshacer» of each tool that writes gives back what there was, and the second time says there is nothing", async () => {
    const other = await note("", { estado: "Hecha", temas: ["Casa"], proyectos: ["Uno", "Dos"] });
    await done("create_collection", { name: "Ideas", description: "Sueltas", inside: "Proyectos" });
    const page = (await done("pages_create", { title: "Portada" })).id;
    await done("collection_view", { type: "tarea", name: "Todas", view: { layout: "table" } });
    await done("set_roles", { type: "tarea", roles: { date: "dia" } });
    const listed = (await done("calendars", {})).calendars[0]?.id;
    const calendar = listed ?? (await done("calendars_add", { type: "tarea" })).id;
    const tarea = { type: "tarea" };
    const writes: [string, Args][] = [
      [
        "create",
        { collection: "Tareas", title: "z", properties: { estado: "Nueva", temas: ["X"] } },
      ],
      ["upload_file", { path: "datos/b.csv", content_base64: "aG9sYQ==" }],
      ["append", { id, text: "Más." }],
      ["edit", { id, old_text: "Segunda", new_text: "2ª" }],
      [
        "set_properties",
        { id: other, properties: { estado: "Otra", temas: [], proyectos: null, Título: "q" } },
      ],
      ["trash", { ids: [id, other] }],
      ["trash", { collection: "Proyectos", title: "Uno" }],
      ["set_description", { collection: "Tareas", description: "Lo que hay que hacer" }],
      ["create_collection", { name: "Citas", description: "d", inside: "Tareas" }],
      ["rename_collection", { ...tarea, name: "Quehaceres" }],
      ["move_collection", { type: "ideas", parent: null }],
      ["change_property", { ...tarea, field: "horas", kind: "text", name: "Tiempo" }],
      ["change_property", { ...tarea, field: "estado", options: ["Abierta", "Hecha", "En pausa"] }],
      ["change_property", { ...tarea, field: "temas", kind: "text" }],
      ["move_note", { id: other, type: "proyecto" }],
      ["collection_view", { ...tarea, name: "Todas", view: { layout: "gallery" } }],
      ["notes_in_tree", { ...tarea, on: true }],
      ["quick_form", { ...tarea, on: true, name: "Una tarea", skip: ["horas"] }],
      ["calendars_split", { calendar, field: "estado" }],
      ["calendars_color", { calendar, color: "#123456" }],
      ["calendars_reminders", { calendar, timed: "1h" }],
      ["pages_create", { title: "Otra" }],
      ["pages_add_block", { page, block: { type: "text", text: "Hola" } }],
      ["pages_update", { page, title: "Inicio" }],
    ];
    for (const [name, args] of writes) {
      const before = all();
      const { run } = await done(name, args);
      expect([name, all()]).not.toEqual([name, before]);
      expect((await done("undo", { run })).undone).toBeGreaterThan(0);
      expect([name, all()]).toEqual([name, before]);
      const again = await done("undo", { run });
      expect([name, again]).toEqual([
        name,
        { undone: 0, why: expect.stringContaining("undone already") },
      ]);
    }
  });

  it("an undo that cannot be says what stands in its way, but not a record hidden from it", async () => {
    const first = await done("append", { id, text: "Una." });
    await done("append", { id, text: "Dos." });
    const own = await tool("undo", { run: first.run });
    expect([own.error, own.text]).toEqual([
      true,
      expect.stringContaining(`"${id}" has changed since`),
    ]);
    // An option it made, put since on a note it may not see.
    const { run } = await done("set_properties", { id, properties: { estado: "Urgente" } });
    const type = store.get(id)?.entity.type as string;
    const hidden = await note("", { lugar: "Oculto" });
    const option = store
      .schema()
      .types[type]?.fields.find((f) => f.key === "estado")
      ?.options?.find((o) => o.name === "Urgente")?.id;
    const put = { values: { f_estado: option } };
    expect((await send("PUT", `/api/data/rows/${hidden}`, put, "ana")).status).toBe(200);
    const filter = [{ field: "f_lugar", op: "is", value: "Oculto" }];
    const part = store.access.setPart({ actor: "mcp:uno", type, filter, level: "none" }, "t");
    const r = await tool("undo", { run });
    store.access.removePart(part);
    expect([r.error, r.text]).toEqual([true, expect.stringContaining("has changed since")]);
    expect(r.text).not.toContain(hidden);
  });

  it("where a change only waits for the owner, no option is made on the way", async () => {
    const type = store.get(id)?.entity.type as string;
    const filter = [{ field: "f_lugar", op: "is", value: "Aula" }];
    const part = store.access.setPart({ actor: "mcp:uno", type, filter, level: "propose" }, "t");
    const before = options("estado");
    await refused("set_properties", { id, properties: { estado: "Aplazada" } }, /only waits/);
    expect(options("estado")).toEqual(before);
    const said = await done("set_properties", { id, properties: { estado: "Hecha" } });
    store.access.removePart(part);
    expect(said.waits_for).toContain("Bandeja");
  });

  it("a call sent again, as one whose answer was lost is, is told that now it is there twice", async () => {
    const first = await done("append", { id, text: "- 2026-12-25: hecho." });
    expect(first.twice).toBeUndefined();
    const again = await done("append", { id, text: "- 2026-12-25: hecho." });
    expect(again.twice).toContain("undo this run");
    await done("undo", { run: again.run });
    expect(body()?.split("hecho.")).toHaveLength(2);
    // The end of a longer line is not that text.
    expect((await done("append", { id, text: "hecho." })).twice).toBeUndefined();
    const args = { collection: "Tareas", title: "Comprar pan", body: "En la de siempre." };
    const made = await done("create", args);
    expect(made.twice).toBeUndefined();
    expect((await done("create", args)).twice).toContain(made.id);
    expect((await done("create", { ...args, body: "Integral." })).twice).toBeUndefined();
    // Another assistant's is its own.
    expect((await done("create", args, "otro")).twice).toBeUndefined();
  });

  it("two assistants and the app write the same note at once: what was taken is there once, and what was not was refused", async () => {
    let seedOf = 307;
    const any = (n: number) => {
      seedOf = (Math.imul(seedOf, 1103515245) + 12345) & 0x7fffffff;
      return (seedOf >> 8) % n;
    };
    let word = 0;
    const taken: string[] = [];
    for (let life = 0; life < 12; life++) {
      const at = await note();
      const mine: string[] = [];
      for (let step = 0; step < 6; step++) {
        const read = body(at) ?? "";
        const version = store.get(at)?.entity.version;
        const ways = [
          (w: string, who: "uno" | "otro") => tool("append", { id: at, text: w }, who),
          (w: string, who: "uno" | "otro") =>
            tool("edit", { id: at, old_text: "un punto", new_text: `un punto ${w}` }, who),
          (w: string, who: "uno" | "otro") =>
            tool("edit", { id: at, body: `${w}\n\n${read}`, version }, who),
        ];
        const calls = (["uno", "otro", "uno"] as const).map(async (who) => {
          const w = `palabra${++word}.`;
          const r = await (ways[any(3)] as (typeof ways)[0])(w, who);
          if (!r.error && !r.json.not_written) mine.push(w);
          else expect(r.error ? r.text : r.json.why).toMatch(/read (it )?again|Bandeja/);
        });
        const w = `palabra${++word}.`;
        const typed = read.replace("Segunda línea.", (x) => `${x} ${w}`);
        const app = send(
          "PUT",
          `/api/data/rows/${at}`,
          { values: {}, was: {}, body: typed, bodyWas: [textMark(read)] },
          "ana",
        ).then((r) => {
          expect(r.status).toBeLessThan(500);
          if (r.status === 200) mine.push(w);
        });
        await Promise.all([...calls, app]);
        const now = body(at) ?? "";
        const times = (x: string) => now.split(x).length - 1;
        expect(mine.filter((x) => times(x) !== 1)).toEqual([]);
        for (const line of ["Primera línea.", "Segunda línea.", "otro punto"])
          expect(times(line)).toBe(1);
      }
      taken.push(...mine);
    }
    expect(taken.length).toBeGreaterThan(60);
  });
});
