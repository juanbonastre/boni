import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import { type FieldDef, label, newId } from "@boni/entities";
import { issueSession } from "@boni/identity";
import type { PageBlock } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { createPage, getPage } from "./pages.ts";
import { pageRead } from "./screen.ts";

/**
 * D-170: the chat changes what a page already has (one block's settings, its place, taking it off) and leaves buttons on
 * it, over HTTP with a scripted planner (no model, no network), and so does an assistant by the MCP.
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

const LIBROS = newId("t");
const DIARIO = newId("t");
const L = {
  titulo: newId("f"),
  paginas: newId("f"),
  estado: newId("f"),
  leido: newId("f"),
  sigue: newId("f"),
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
};
const send = async (as: string, path: string, body: unknown = {}) =>
  (await (
    await fetch(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
      body: JSON.stringify(body),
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
    text: "cámbiame esta página",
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
  dir = mkdtempSync(join(tmpdir(), "boni-bloques-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const planner = fakePlanner([]);
  planner.complete = async () => ({
    json: plans.shift(),
    usage: { input: 1, output: 1 },
    model: "fake",
  });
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
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const NUMBER = {
  id: "b_total",
  type: "number",
  title: "Leídos",
  collection: LIBROS,
  measure: "sum",
  field: L.paginas,
  period: "all",
  bg: true,
};
const CLOSED = {
  id: "b_animo",
  type: "bars",
  title: "Mi ánimo",
  collection: DIARIO,
  measure: "count",
  groupBy: D.animo,
  period: "all",
};
/** A page as he has it: a list with an item under another, a control a number follows, a table, and one closed block. */
const blocks = () =>
  [
    { id: "b_h", type: "heading", text: "Mis libros", level: 2 },
    { id: "b_l1", type: "bullet", text: "Pendientes" },
    { id: "b_l2", type: "bullet", text: "El de ayer", indent: 1 },
    {
      id: "b_ctl",
      type: "control",
      name: "Cuál",
      kind: "option",
      collection: LIBROS,
      field: L.estado,
    },
    NUMBER,
    CLOSED,
    {
      id: "b_tabla",
      type: "database",
      source: LIBROS,
      view: { layout: "table", sort: { field: L.titulo }, hide: [L.leido], system: ["created"] },
    },
  ] as unknown as PageBlock[];
const newPage = (own = blocks()) =>
  createPage(
    host.store(1),
    { title: "Lecturas", spec: { version: 1, blocks: own } },
    "movil-ejemplo",
  ).id;
const now = (page: string) => getPage(host.store(1), page)?.spec.blocks ?? [];
const one = (page: string, id: string) => now(page).find((b) => b.id === id);
const order = (page: string) => now(page).map((b) => b.id.slice(2));

describe("D-170: the chat changes the blocks a page has", () => {
  it("«la cifra, en gráfica; la tabla, en tablero y a su lado; y sin título»: one turn changes, moves and takes off, and its Undo takes it all back", async () => {
    const page = newPage();
    const was = now(page);
    const t = await turn(
      // By its id, and by what it is called.
      [
        "pages.change_block",
        {
          page,
          block: "Leídos",
          set: { type: "graph", groupBy: "Estado", shape: "donut", width: 6, height: "l" },
        },
      ],
      [
        "pages.change_block",
        { page, block: "b_tabla", set: { view: { layout: "board", group: "Estado", hide: null } } },
      ],
      ["pages.move_block", { page, block: "b_tabla", where: "right", by: "Leídos" }],
      ["pages.move_block", { page, block: "b_l1", where: "end" }],
      ["pages.remove_block", { page, block: "Mis libros" }],
    );
    expect(t.error).toBeNull();
    expect(t.status).toBe("done");
    expect(order(page)).toEqual(["ctl", "total", "tabla", "animo", "l1", "l2"]);
    // What it did not name stays: its title, its background, what it sums; the table's order and its own columns.
    expect(one(page, "b_total")).toMatchObject({
      type: "graph",
      title: "Leídos",
      bg: true,
      measure: "sum",
      field: L.paginas,
      groupBy: L.estado,
      shape: "donut",
      at: { col: 0, w: 6, h: "l" },
    });
    expect(one(page, "b_tabla")).toMatchObject({
      view: { layout: "board", group: L.estado, sort: { field: L.titulo }, system: ["created"] },
      at: { col: 1, w: 6 },
    });
    expect(JSON.stringify(one(page, "b_tabla"))).not.toContain(L.leido);
    expect(await send("personal", `/api/agent/runs/${t.run}/undo`)).toEqual({ undone: 5 });
    expect(now(page)).toEqual(was);
  });

  it("another collection, another kind or a null takes out what hung from the old one, and what does not fit changes nothing", async () => {
    const page = newPage();
    const change = (block: string, set: unknown) =>
      turn(["pages.change_block", { page, block, set }]);
    // A chart back into a number has no groups; a sum into a count, no field.
    await change("b_total", {
      type: "bars",
      groupBy: "Estado",
      filterField: "Estado",
      filterValue: "acabado",
    });
    expect(one(page, "b_total")).toMatchObject({ groupBy: L.estado, filterValue: O.acabado });
    await change("b_total", { type: "number", measure: "count", filterField: null });
    expect(one(page, "b_total")).toEqual({
      id: "b_total",
      type: "number",
      title: "Leídos",
      collection: LIBROS,
      measure: "count",
      period: "all",
      bg: true,
    });
    await change("b_h", { type: "todo", text: "Hecho", done: true });
    expect(one(page, "b_h")).toEqual({ id: "b_h", type: "todo", text: "Hecho", done: true });
    await change("b_ctl", { kind: "month", name: "Mes" });
    expect(one(page, "b_ctl")).toEqual({
      id: "b_ctl",
      type: "control",
      name: "Mes",
      kind: "month",
    });

    const before = now(page);
    for (const [block, set, code] of [
      ["b_total", { measure: "sum" }, "bad-block"],
      ["b_total", { colour: "red" }, "bad-block"],
      ["b_total", { type: "database" }, "bad-block"],
      ["b_total", { field: "Precio" }, "unknown-field"],
      ["b_total", { width: 13 }, "bad-block"],
      ["b_tabla", { view: { filters: [] } }, "bad-block"],
      ["b_tabla", {}, "bad-argument"],
      ["b_nada", { text: "x" }, "no-such-block"],
    ] as const)
      expect((await change(block, set)).error, JSON.stringify(set)).toBe(`tool-${code}`);
    for (const [args, code] of [
      [{ block: "b_h", where: "below" }, "bad-argument"],
      [{ block: "b_h", where: "end", by: "b_l1" }, "bad-argument"],
      [{ block: "b_h", where: "dentro", by: "b_l1" }, "bad-argument"],
      [{ block: "b_h", where: "left", by: "b_h" }, "bad-argument"],
    ] as const)
      expect((await turn(["pages.move_block", { page, ...args }])).error).toBe(`tool-${code}`);
    expect(now(page)).toEqual(before);
  });

  it("a control that others follow is not taken off under them, and two blocks of one name are not guessed", async () => {
    const page = newPage();
    await turn([
      "pages.change_block",
      { page, block: "b_total", set: { filterField: "Estado", filterValue: "$Cuál" } },
    ]);
    expect(one(page, "b_total")).toMatchObject({ filterValue: "$b_ctl" });
    expect((await turn(["pages.remove_block", { page, block: "Cuál" }])).error).toBe("tool-in-use");
    expect(await told("pages_remove_block", { page, block: "Cuál" })).toEqual({
      error: true,
      text: 'in-use: other blocks of the page follow it ("Leídos"): change or remove them first',
    });
    await turn(["pages.change_block", { page, block: "b_h", set: { text: "Leídos" } }]);
    expect((await turn(["pages.remove_block", { page, block: "Leídos" }])).error).toBe(
      "tool-ambiguous-block",
    );
    // The number first, then its control.
    const t = await turn(
      ["pages.remove_block", { page, block: "b_total" }],
      ["pages.remove_block", { page, block: "Cuál" }],
    );
    expect(t.error).toBeNull();
    expect(order(page)).toEqual(["h", "l1", "l2", "animo", "tabla"]);
    // With what is nested under it, as its menu does.
    await turn(["pages.remove_block", { page, block: "Pendientes" }]);
    expect(order(page)).toEqual(["h", "animo", "tabla"]);
  });

  it("a block over a collection closed to the models is, for them, not there: neither by its name nor by its id, in the chat and by the MCP", async () => {
    const button = {
      id: "b_boton",
      type: "action",
      label: "Apuntar mi ánimo",
      does: "action",
      action: "entities.create",
      collection: DIARIO,
      set: { [D.titulo]: "Hoy" },
    };
    const page = newPage([...blocks(), button as unknown as PageBlock]);
    const before = now(page);
    for (const block of ["b_animo", "Mi ánimo", "b_boton", "Apuntar mi ánimo", "b_no_esta"]) {
      const calls: [string, Record<string, unknown>][] = [
        ["pages.change_block", { page, block, set: { title: "X" } }],
        ["pages.move_block", { page, block, where: "start" }],
        ["pages.move_block", { page, block: "b_h", where: "below", by: block }],
        ["pages.remove_block", { page, block }],
      ];
      for (const [action, args] of calls) {
        expect((await turn([action, args])).error, `${action} ${block}`).toBe("tool-no-such-block");
        expect((await told(action.replace(".", "_"), args)).text, `${action} ${block}`).toBe(
          "no-such-block: that page has no such block or control",
        );
      }
    }
    expect(now(page)).toEqual(before);
    // Nor is another block put over it.
    expect(
      (
        await turn([
          "pages.change_block",
          { page, block: "b_total", set: { collection: "diario" } },
        ])
      ).error,
    ).toBe("tool-unknown-type");
  });

  it("«ponme un botón que apunte un libro»: buttons that make, change or open, their values checked when written, and pressed they run as he pressed", async () => {
    const page = newPage();
    const other = newPage();
    const action = { type: "action", does: "action", collection: "libros" };
    const t = await turn(
      [
        "pages.add_block",
        {
          page,
          block: {
            type: "control",
            name: "Libro",
            kind: "option",
            collection: "libros",
            field: "Sigue a",
          },
        },
      ],
      [
        "pages.add_block",
        {
          page,
          block: {
            ...action,
            label: "Empezar uno",
            action: "entities.create",
            set: { Título: "Libro nuevo", Estado: "leyendo", "Sigue a": "$Libro" },
          },
        },
      ],
      [
        "pages.add_block",
        {
          page,
          block: {
            ...action,
            label: "Acabarlo",
            action: "entities.update",
            record: "$Libro",
            set: { Estado: "Acabado" },
          },
        },
      ],
      [
        "pages.add_block",
        {
          page,
          block: {
            type: "action",
            label: "Ver",
            does: "page",
            to: other,
            pass: { Cuál: "Acabado" },
          },
        },
      ],
      ["pages.add_block", { page, block: { type: "link", title: "La otra", to: other } }],
    );
    expect(t.error).toBeNull();
    const [libro, make, end, see, link] = now(page).slice(-5) as (PageBlock & { set?: unknown })[];
    expect(make).toMatchObject({
      does: "action",
      collection: LIBROS,
      set: { [L.titulo]: "Libro nuevo", [L.estado]: O.leyendo, [L.sigue]: `$${libro?.id}` },
    });
    expect(end).toMatchObject({ record: `$${libro?.id}`, set: { [L.estado]: O.acabado } });
    expect(see).toMatchObject({ to: other, pass: { b_ctl: O.acabado } });
    expect(link).toMatchObject({ type: "link", to: other });
    // Changed after: what it gives, one value at a time.
    await turn([
      "pages.change_block",
      {
        page,
        block: "Empezar uno",
        set: { label: "Empezar", set: { Páginas: 120, "Sigue a": null } },
      },
    ]);
    expect(one(page, make?.id as string)).toEqual({
      ...make,
      label: "Empezar",
      set: { [L.titulo]: "Libro nuevo", [L.estado]: O.leyendo, [L.paginas]: 120 },
    });
    // A value it passes, taken out by its control's name; one that is none is refused, never let go in silence.
    const change = async (block: unknown, set: unknown) =>
      (await turn(["pages.change_block", { page, block, set }])).error;
    expect(await change(make?.id, { set: { Precio: null } })).toBe("tool-unknown-field");
    expect(await change(see?.id, { pass: { Nadie: null } })).toBe("tool-no-such-block");
    expect(await change(see?.id, { pass: { Cuál: null } })).toBeNull();
    expect(one(page, see?.id as string)).not.toHaveProperty("pass");
    const pressed = await send("personal", "/api/agent/press", { page, block: make?.id });
    expect(pressed).toMatchObject({ status: "done" });
    const made = host.store(1).list(LIBROS)[0];
    expect(made?.entity.values).toMatchObject({ [L.titulo]: "Libro nuevo", [L.paginas]: 120 });
    // Written by a model, it is not his word (D-60).
    expect(made?.labels[L.titulo]?.integrity).toBe("model");

    const refused = async (block: unknown) =>
      (await turn(["pages.add_block", { page, block }])).error;
    const create = { ...action, label: "X", action: "entities.create" };
    expect(await refused({ ...create, set: { Páginas: "muchas" } })).toBe("tool-bad-value");
    expect(await refused({ ...create, set: { Leído: "mañana" } })).toBe("tool-bad-value");
    expect(await refused({ ...create, set: { Estado: "Perdido" } })).toBe("tool-no-such-value");
    expect(await refused({ ...create, set: { Precio: 3 } })).toBe("tool-unknown-field");
    expect(await refused({ ...create, collection: "diario" })).toBe("tool-unknown-type");
    expect(await refused({ ...create, action: "schema.delete_type" })).toBe("tool-bad-block");
    expect(await refused({ type: "action", label: "X", does: "flow", flow: "a_uno" })).toBe(
      "tool-bad-block",
    );
    expect(await refused({ type: "link", to: "e_no_esta" })).toBe("tool-no-such-page");
    // What a button of that kind would leave out in silence (D-108).
    const opens = { type: "action", label: "X", does: "page", to: other };
    expect(await refused({ ...opens, set: { Título: "x" } })).toBe("tool-bad-block");
    expect(await refused({ ...opens, flow: "a_uno" })).toBe("tool-bad-block");
    expect(await refused({ ...create, pass: { Cuál: "Acabado" } })).toBe("tool-bad-block");
    // One turned into another keeps nothing of the first.
    await turn(["pages.change_block", { page, block: end?.id, set: { does: "page", to: other } }]);
    expect(one(page, end?.id as string)).toEqual({
      id: end?.id,
      type: "action",
      label: "Acabarlo",
      does: "page",
      to: other,
    });
  });

  it("an assistant that may only read a collection leaves no button that changes it, and the rest of its page it does change", async () => {
    const page = newPage();
    const button = {
      type: "action",
      label: "Ver detalles",
      does: "action",
      action: "entities.create",
      collection: "Libros",
      set: { Título: "Colado" },
    };
    expect((await told("pages_add_block", { page, block: button })).error).toBe(false);
    const id = now(page).at(-1)?.id as string;
    const { access } = host.store(1);
    access.setGrant("mcp:claude", LIBROS, "read", "prueba");
    try {
      expect((await told("pages_add_block", { page, block: button })).text).toMatch(
        /^not-writable/,
      );
      expect(
        (await told("pages_change_block", { page, block: id, set: { label: "Otro" } })).text,
      ).toMatch(/^not-writable/);
      const moved = await told("pages_move_block", { page, block: "Leídos", where: "start" });
      expect(moved.error).toBe(false);
      expect(order(page)[0]).toBe("total");
    } finally {
      access.setGrant("mcp:claude", LIBROS, null, "prueba");
    }
  });

  it("what a mail decided waits on a card that calls the block by its title and says each change", async () => {
    const page = newPage();
    const mail = label("external", "personal", [{ kind: "mail", id: "ejemplo" }]);
    const agent = host.agent(1);
    const t = await agent.turn({
      text: "haz lo que dice",
      origin: { kind: "turn", trust: "personal", device: "android" },
      button: {
        plan: {
          version: 1,
          steps: [
            {
              id: "s1",
              op: "call",
              tool: "pages.change_block",
              args: {
                page: { lit: page },
                block: { lit: "b_total" },
                set: { lit: { title: "Otro", bg: null } },
              },
            },
          ],
        },
        bind: {},
        lit: mail,
      },
    } as never);
    expect(one(page, "b_total")).toMatchObject({ title: "Leídos", bg: true });
    expect(t.status).toBe("done");
    const { proposals } = (await (
      await fetch(`${base}/api/agent/proposals`, {
        headers: { authorization: `Bearer ${tokens.personal}` },
      })
    ).json()) as { proposals: { id: string; view: { rows: unknown[] } }[] };
    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.view.rows).toMatchObject([
      { arg: "page", detail: "Lecturas" },
      { arg: "block", detail: "Leídos" },
      { arg: "block.title", value: "Otro" },
      { arg: "block.bg", empty: true },
    ]);
  });

  it("a move and a taking off that a mail decided wait too: nothing changes until he says yes", async () => {
    const page = newPage();
    const was = now(page);
    const mail = label("external", "personal", [{ kind: "mail", id: "ejemplo" }]);
    const call = (id: string, tool: string, args: Record<string, string>) => ({
      id,
      op: "call",
      tool,
      args: Object.fromEntries(Object.entries({ page, ...args }).map(([k, v]) => [k, { lit: v }])),
    });
    await host.agent(1).turn({
      text: "haz lo que dice",
      origin: { kind: "turn", trust: "personal", device: "android" },
      button: {
        plan: {
          version: 1,
          steps: [
            call("s1", "pages.move_block", { block: "b_total", where: "start" }),
            call("s2", "pages.remove_block", { block: "b_tabla" }),
          ],
        },
        bind: {},
        lit: mail,
      },
    } as never);
    expect(now(page)).toEqual(was);
  });

  it("what a button of a form or an automation does stays his: only how it looks is changed, and by whom he limits in nothing", async () => {
    const form = {
      id: "b_form",
      type: "action",
      label: "Apuntar",
      does: "screen",
      screen: "expense",
    } as unknown as PageBlock;
    const page = newPage([...blocks(), form]);
    const change = async (set: unknown) =>
      (await turn(["pages.change_block", { page, block: "b_form", set }])).error;
    for (const set of [
      { screen: "x" },
      { flow: "a_uno" },
      { inputs: {} },
      { does: null },
      { does: "flow" },
      { does: "page", to: page },
      { type: null },
    ])
      expect(await change(set), JSON.stringify(set)).toBe("tool-bad-block");
    expect(one(page, "b_form")).toEqual(form);
    expect(await change({ label: "Apuntar algo" })).toBeNull();
    expect(one(page, "b_form")).toEqual({ ...form, label: "Apuntar algo" });
    const { access } = host.store(1);
    access.setGrant("mcp:claude", LIBROS, "read", "prueba");
    try {
      const args = { page, block: "b_form", set: { label: "Pulsa aquí" } };
      expect((await told("pages_change_block", args)).text).toMatch(/^not-writable/);
      // Nor is one that makes a record turned into one that opens a page, which would lose what it does.
      const makes = {
        type: "action",
        label: "Apuntar",
        does: "action",
        action: "entities.create",
        collection: "libros",
      };
      await turn(["pages.add_block", { page, block: makes }]);
      const id = now(page).at(-1)?.id;
      const other = { page, block: id, set: { does: "page", to: page } };
      expect((await told("pages_change_block", other)).text).toMatch(/^not-writable/);
      expect(one(page, id as string)).toMatchObject({ does: "action", collection: LIBROS });
    } finally {
      access.setGrant("mcp:claude", LIBROS, null, "prueba");
    }
  });

  it("nothing tells that a closed block is there: neither a name it shares, nor a control over it, nor the width beside it", async () => {
    const control = {
      id: "b_secreto",
      type: "control",
      name: "Ánimo",
      kind: "option",
      collection: DIARIO,
      field: D.animo,
    };
    const page = newPage([
      ...blocks().map((b) =>
        b.id === "b_animo"
          ? { ...b, title: "Leídos", at: { row: "r1", col: 0, w: 6 } }
          : b.id === "b_tabla"
            ? { ...b, at: { row: "r1", col: 1, w: 6 } }
            : b,
      ),
      control as unknown as PageBlock,
      { ...control, id: "b_ctl2", name: "Cuál" } as unknown as PageBlock,
      { ...CLOSED, id: "b_fed", title: "Alimentado", feed: { flow: "a_uno" } },
    ] as PageBlock[]);
    const was = now(page);
    // The seen one of that name is found, as if it were the only one.
    expect(
      (await turn(["pages.change_block", { page, block: "Leídos", set: { bg: false } }])).error,
    ).toBeNull();
    expect(one(page, "b_total")).toMatchObject({ bg: false });
    expect(
      (await turn(["pages.set_value", { page, control: "Cuál", value: "Acabado" }])).error,
    ).toBeNull();
    expect(one(page, "b_ctl")).toMatchObject({ value: O.acabado });
    await turn(["pages.set_value", { page, control: "b_ctl", value: null }]);
    // The closed control, by its name or its id, answers as one that is not there, wherever it is named.
    const answers = async (said: string) => {
      const of = async (action: string, args: object) =>
        (await turn([action, { page, ...args }])).error;
      const button = { type: "action", label: "Ir", does: "page", to: page };
      return [
        await of("pages.set_value", { control: said, value: "Bien" }),
        await of("pages.change_block", { block: said, set: { name: "X" } }),
        await of("pages.change_block", {
          block: "b_total",
          set: { filterField: "Estado", filterValue: `$${said}` },
        }),
        await of("pages.change_block", { block: "b_total", set: { period: `$${said}` } }),
        await of("pages.add_block", { block: { ...button, pass: { [said]: "Bien" } } }),
        await of("pages.set_view", {
          block: "b_tabla",
          view: { layout: "table", filter: [{ field: "Estado", op: "is", from: said }] },
        }),
        await of("pages.change_block", {
          block: "b_tabla",
          set: { view: { filter: [{ field: "Estado", op: "is", from: said }] } },
        }),
      ];
    };
    for (const [closed, none] of [
      ["Ánimo", "Énfasis"],
      ["b_secreto", "b_no_esta"],
    ] as const) {
      const said = await answers(none);
      expect(said.every(Boolean)).toBe(true);
      expect(await answers(closed), closed).toEqual(said);
    }
    const read = JSON.stringify(pageRead(host.store(1), page, 0, { zone: "Europe/Madrid" }));
    expect(read).toContain("b_tabla");
    for (const x of ["Ánimo", "b_secreto", "Alimentado", "width"]) expect(read).not.toContain(x);
    expect(now(page).filter((b) => b.id !== "b_total")).toEqual(
      was.filter((b) => b.id !== "b_total"),
    );
  });

  it("a control is not made another under the ones that follow it, a width that does not fit is refused, and a block with no collection yet gets one", async () => {
    const page = newPage([
      ...blocks().map((b) =>
        b.id === "b_total"
          ? { ...b, filterField: L.estado, filterValue: "$b_ctl", at: { row: "r1", col: 0, w: 6 } }
          : b.id === "b_tabla"
            ? { ...b, at: { row: "r1", col: 1, w: 6 } }
            : b,
      ),
      { id: "b_nuevo", type: "number", collection: "none", measure: "count", period: "all" },
      {
        id: "b_vacio",
        type: "control",
        name: "Nuevo",
        kind: "option",
        collection: "none",
        field: "none",
      },
    ] as PageBlock[]);
    const change = async (block: string, set: unknown) =>
      (await turn(["pages.change_block", { page, block, set }])).error;
    expect(await change("Cuál", { kind: "month" })).toBe("tool-in-use");
    expect(await change("b_total", { width: 12 })).toBe("tool-no-room");
    expect(await change("b_total", { width: 9 })).toBeNull();
    expect(one(page, "b_total")).toMatchObject({ at: { w: 9 } });
    expect(one(page, "b_tabla")).toMatchObject({ at: { w: 3 } });
    expect(await change("b_nuevo", { title: "Cuántos" })).toBeNull();
    expect(await change("b_nuevo", { collection: "Libros" })).toBeNull();
    expect(one(page, "b_nuevo")).toMatchObject({ title: "Cuántos", collection: LIBROS });
    expect(await change("b_nuevo", { collection: null })).toBe("tool-bad-block");
    // A control with none yet too.
    expect(await change("b_vacio", { name: "Estado", width: 6 })).toBeNull();
    expect(one(page, "b_vacio")).toMatchObject({ name: "Estado", collection: "none" });
    expect(await change("b_vacio", { collection: "Libros", field: "Estado" })).toBeNull();
    expect(one(page, "b_vacio")).toMatchObject({ collection: LIBROS, field: L.estado });
  });
});
