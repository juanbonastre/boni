import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import { ACTION, type Automation, FORMAT, PAGE_SHOW_TYPE, START_FROM } from "@boni/automations";
import { label } from "@boni/entities";
import { measure, TIMED, under } from "@boni/pace";
import { SYS } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "../agent.ts";
import { addUser } from "../auth.ts";
import { type Db, openDb } from "../db.ts";
import { Feeds } from "../feeds.ts";
import { flowsCollection } from "../flowsCollection.ts";
import { type App, makeApp, serve } from "../http.ts";
import { LoginGuard } from "../limits.ts";
import { createPage, getPage, updatePage } from "../pages.ts";
import { pageButtons, pagesAndAutomations, shownOn } from "./pages.ts";
import { settled } from "./runs.ts";

/**
 * Pages and automations over HTTP (docs/automatizaciones.md §5.11, phase F17): a button that takes the month and the
 * category of two controls, starts an automation and its chart shows in the page. Collections shaped like a user's:
 * movements whose category is a relation and whose kind is an option, generated ids. Invented data.
 */
const PASSWORD = "una contraseña larga de ejemplo";
const CAT = "t_01kcat0000000000000000000a";
const MOV = "t_01kmov0000000000000000000b";
const CAFE = "e_01kcafe0000000000000000000";
const SUPER = "e_01ksvper000000000000000000";
const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
const outside = label("external", "personal", [{ kind: "mail", id: "m_ejemplo" }]);
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let base: string;
const servers: Server[] = [];
const tokens: Record<string, string> = {};

const call = async (method: string, path: string, body?: unknown, device = "movil") => {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[device]}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // biome-ignore lint/suspicious/noExplicitAny: the answers of several routes, read by their tests
  return { status: r.status, body: (await r.json()) as any };
};
const store = () => host.store(1);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-pages-automations-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const planner = fakePlanner([]);
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  const s = serve(app, "tailnet");
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  for (const device of ["movil", "salon"]) {
    const r = await fetch(`${base}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "elena", password: PASSWORD, device: `${device}-ejemplo` }),
    });
    tokens[device] = ((await r.json()) as { token: string }).token;
  }
  db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'salon-ejemplo'").run();
  const type = (id: string, key: string, name: string, fields: { id: string }[]) =>
    store().applySchema(
      {
        op: "create_type",
        type: {
          id,
          key,
          name,
          fields,
          titleField: fields[0]?.id,
          sensitivity: "personal",
          schemaVersion: 1,
          label: own,
        } as never,
      },
      { actor: "user" },
    );
  const f = (id: string, key: string, name: string, kind: string, more: object = {}) => ({
    id,
    key,
    name,
    type: kind,
    label: own,
    ...more,
  });
  type(CAT, "categoria", "Categorías", [f("f_cat_nombre", "title", "Nombre", "text")]);
  type(MOV, "movimiento", "Movimientos", [
    f("f_mov_concepto", "title", "Concepto", "text"),
    f("f_mov_importe", "amount", "Importe", "money"),
    f("f_mov_dia", "day", "Día", "date"),
    f("f_mov_categoria", "category", "Categoría", "relation", {
      relation: { target: CAT, many: false },
    }),
    f("f_mov_tipo", "kind", "Tipo", "select", {
      options: [
        { id: "o_01kfijo", name: "Fijo", label: own },
        { id: "o_01kvario", name: "Variable", label: own },
      ],
    }),
  ]);
  const named = (id: string, name: string, l = own) =>
    store().create(CAT, { f_cat_nombre: { value: name, label: l } }, { actor: "user" }, id);
  named(CAFE, "Cafés");
  named(SUPER, "Supermercado", outside);
  const spent = (what: string, amount: number, day: string, cat: string, kind: string) =>
    store().create(
      MOV,
      {
        f_mov_concepto: { value: what, label: own },
        f_mov_importe: { value: { amount, currency: "EUR" }, label: own },
        f_mov_dia: { value: day, label: own },
        f_mov_categoria: { value: cat, label: own },
        f_mov_tipo: { value: kind, label: own },
      },
      { actor: "user" },
    );
  spent("Café", 2, "2026-11-03", CAFE, "o_01kvario");
  spent("Bono de cafés", 20, "2026-11-04", CAFE, "o_01kfijo");
  spent("Café", 3, "2026-11-20", CAFE, "o_01kvario");
  spent("Café", 9, "2026-10-20", CAFE, "o_01kvario");
  spent("Compra", 50, "2026-11-05", SUPER, "o_01kvario");
});

afterAll(async () => {
  await settled(store());
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const cite = (c: string) => ({ expr: `{{ ${c} }}` });
/** «Calcular»: of a month and a category, what was spent by kind, in the page's chart; and a text. */
const calculating = (page: string, over: { open?: boolean } = {}): Omit<Automation, "id"> =>
  ({
    format: FORMAT,
    name: "Gasto por tipo",
    version: 0,
    settings: {},
    steps: [
      {
        id: "s_inicio",
        name: "Inicio",
        type: "manual",
        params: {
          fields: [
            { key: "mes", name: "Mes", type: "text" },
            { key: "categoria", name: "Categoría", type: "text" },
          ],
          ...(over.open === false ? {} : { [START_FROM]: ["page"] }),
        },
      },
      {
        id: "s_suma",
        name: "Sumar",
        type: "collection",
        params: {
          collection: "movimiento",
          [ACTION]: "aggregate",
          measure: "sum",
          field: "amount",
          groupBy: "kind",
          where: [
            { field: "day", op: "is", value: cite("$json.mes") },
            { field: "category", op: "is", value: cite("$json.categoria") },
          ],
        },
      },
      {
        id: "s_grafica",
        name: "Mostrar",
        type: PAGE_SHOW_TYPE,
        params: { page, block: "b_grafica", as: "chart", label: "kind", value: "sum_amount" },
      },
      {
        id: "s_texto",
        name: "Decir",
        type: PAGE_SHOW_TYPE,
        params: {
          page,
          block: "b_texto",
          as: "text",
          text: { expr: "De {{ $('Inicio').first().categoria }}" },
        },
      },
    ],
    arrows: [
      ["s_inicio", "s_suma"],
      ["s_suma", "s_grafica"],
      ["s_inicio", "s_texto"],
    ].map(([a, b]) => ({ from: { step: a, output: "main" }, to: { step: b, input: "main" } })),
  }) as never;

const specOf = (automation: string, cat: string | null = CAFE, month = "2026-11") => ({
  version: 1,
  blocks: [
    { id: "b_mes", type: "control", name: "Mes", kind: "month", value: month },
    {
      id: "b_cat",
      type: "control",
      name: "Categoría",
      kind: "option",
      collection: MOV,
      field: "f_mov_categoria",
      ...(cat ? { value: cat } : {}),
    },
    {
      id: "b_calcular",
      type: "action",
      label: "Calcular",
      does: "flow",
      flow: automation,
      inputs: { mes: "$b_mes", categoria: "$b_cat" },
    },
    {
      id: "b_grafica",
      type: "graph",
      title: "Gasto",
      collection: MOV,
      shape: "bar",
      groupBy: "@month",
      measure: "count",
      period: "all",
    },
    { id: "b_texto", type: "text", text: "Lo que se gasta" },
  ],
});

/** A page with its button and its automation, published. */
async function connected(over: { open?: boolean; cat?: string | null } = {}) {
  const page = createPage(store(), { title: "Gastos" }, "movil-ejemplo").id;
  updatePage(store(), page, { spec: specOf("a_nada") }, "movil-ejemplo");
  const made = await call("POST", "/api/agent/automations", {
    automation: calculating(page, over),
    page,
  });
  expect(made.status).toBe(200);
  const id = made.body.id as string;
  updatePage(store(), page, { spec: specOf(id, over.cat) }, "movil-ejemplo");
  const published = await call("POST", `/api/agent/automations/${id}/publish`, {
    rev: made.body.rev,
  });
  expect(published.body).toMatchObject({ version: 1, enabled: true });
  return { page, id };
}
const press = (page: string, block = "b_calcular", device = "movil") =>
  call("POST", "/api/agent/press", { page, block }, device);
const shown = async (page: string) => (await call("GET", `/api/pages/${page}/shown`)).body;

describe("a page's button starts an automation, and its result shows in the page (F17)", () => {
  it("AU-131, AU-134 · «Calcular» takes the month and the category of two controls and its chart shows, in his words", async () => {
    const { page, id } = await connected();
    const r = await press(page);
    expect(r).toMatchObject({
      status: 200,
      body: { automation: { id, name: "Gasto por tipo" } },
    });
    await settled(store());
    const got = await shown(page);
    expect(got.names).toEqual({ [id]: "Gasto por tipo" });
    const by = Object.fromEntries(got.shown.map((s: { block: string }) => [s.block, s]));
    // Found by the category's name, summed by kind, each kind by its name; the values it was asked with go with it.
    expect(by.b_grafica).toMatchObject({
      automation: id,
      run: r.body.automation.run,
      values: { b_mes: "2026-11", b_cat: CAFE },
      content: {
        as: "chart",
        label: { key: "kind", name: "Tipo", type: "select" },
        value: { key: "sum_amount", name: "Importe", measure: "sum", type: "money" },
      },
    });
    expect([...by.b_grafica.content.points].sort((a, b) => a.value - b.value)).toEqual([
      { label: "Variable", value: 5 },
      { label: "Fijo", value: 20 },
    ]);
    expect(by.b_texto.content).toEqual({ as: "text", text: "De Cafés" });
    // The page itself is as it was: a result is beside it, so its text and its Undo know nothing of it.
    expect(getPage(store(), page)?.spec.blocks.find((b) => b.id === "b_texto")).toEqual({
      id: "b_texto",
      type: "text",
      text: "Lo que se gasta",
    });
  });

  it("AU-131 · a control that holds nothing is everything, and one with nothing to show leaves the block empty", async () => {
    const { page, id } = await connected({ cat: null });
    await press(page);
    await settled(store());
    const total = (await shown(page)).shown
      .find((s: { block: string }) => s.block === "b_grafica")
      .content.points.reduce((n: number, p: { value: number }) => n + p.value, 0);
    expect(total).toBe(75);
    updatePage(store(), page, { spec: specOf(id, CAFE, "2020-01") }, "movil-ejemplo");
    await press(page);
    await settled(store());
    expect(
      (await shown(page)).shown.find((s: { block: string }) => s.block === "b_grafica").content,
    ).toEqual({ as: "chart", points: [] });
  });

  it("AU-111 · one not open to pages, off or never published is not started, and the answer says which", async () => {
    const closed = await connected({ open: false });
    expect(await press(closed.page)).toEqual({ status: 409, body: { error: "not-for-pages" } });
    const { page, id } = await connected();
    expect(await press(page, "b_calcular", "salon")).toMatchObject({
      status: 409,
      body: { error: "not-personal" },
    });
    await call("PUT", `/api/agent/automations/${id}/enabled`, { enabled: false });
    expect(await press(page)).toEqual({ status: 409, body: { error: "off" } });
    await call("DELETE", `/api/agent/automations/${id}`);
    expect(await press(page)).toEqual({ status: 409, body: { error: "no-flow" } });
    expect(store().journal.pageShown(page)).toEqual([]);
  });

  it("AU-111 · the run says the button that started it, and what it passed keeps where it came from, retried too", async () => {
    const { page, id } = await connected({ cat: SUPER });
    const r = await press(page);
    await settled(store());
    const run = r.body.automation.run as string;
    const kept = JSON.parse(store().journal.automationRun(run)?.page ?? "null");
    expect(kept).toMatchObject({ page, title: "Gastos", button: "Calcular" });
    // The category's title came from outside: so does what is shown with it, whoever pressed.
    expect(kept.fields.categoria.label.integrity).toBe("external");
    const from = () =>
      JSON.parse(
        store()
          .journal.pageShown(page)
          .find((x) => x.block === "b_texto")?.label ?? "{}",
      ).integrity;
    expect(from()).toBe("external");
    const runs = await call("GET", `/api/agent/automations/${id}/runs`);
    expect(runs.body.runs[0].page).toEqual({
      page,
      title: "Gastos",
      block: "b_calcular",
      button: "Calcular",
    });
    const again = await call("POST", `/api/agent/automations/${id}/runs/${run}/retry`, {});
    await settled(store());
    expect(again.body.run.page).toMatchObject({ button: "Calcular" });
    expect(from()).toBe("external");
  });

  it("AU-134 · a result is put away, and one whose block became something else is not shown", async () => {
    const { page, id } = await connected();
    // The one question of a page back in front says it changed, whichever way (A-15).
    const mark = async () =>
      (await call("GET", `/api/data/changes?types=&since=${store().version()}`)).body.shown;
    const before = await mark();
    await press(page);
    await settled(store());
    const both = await mark();
    expect(both).toEqual(expect.any(String));
    expect(both).not.toBe(before);
    expect(await mark()).toBe(both);
    expect((await call("DELETE", `/api/pages/${page}/shown/b_texto`)).status).toBe(200);
    expect(await mark()).not.toBe(both);
    expect((await call("DELETE", `/api/pages/${page}/shown/b_texto`)).status).toBe(404);
    expect((await shown(page)).shown.map((s: { block: string }) => s.block)).toEqual(["b_grafica"]);
    const spec = specOf(id);
    spec.blocks = spec.blocks.filter((b) => b.id !== "b_grafica");
    updatePage(store(), page, { spec }, "movil-ejemplo");
    expect((await shown(page)).shown).toEqual([]);
    // Another device that is not his own reads no rows; a page that is not there says so.
    expect((await call("GET", `/api/pages/${page}/shown`, undefined, "salon")).status).toBe(403);
    expect((await call("GET", "/api/pages/e_nada/shown")).status).toBe(404);
    // Its block gone, the automation no longer starts: the answer says it, and nothing is left half done.
    expect(await press(page)).toMatchObject({
      status: 409,
      body: { error: "invalid", problems: [{ code: "block.unknown", step: "s_grafica" }] },
    });
  });

  it("AU-134 · «Probar» shows nothing in the page: the step says what it would show, in his words", async () => {
    const { page, id } = await connected();
    const t = await call("POST", `/api/agent/automations/${id}/test`, {
      trigger: "s_inicio",
      fields: { mes: "2026-11", categoria: "Cafés" },
    });
    expect(t.body.tests.s_grafica.shown).toMatchObject({ shown: false, block: "b_grafica" });
    expect(
      t.body.tests.s_grafica.shown.content.points.map((p: { label: string }) => p.label).sort(),
    ).toEqual(["Fijo", "Variable"]);
    expect((await shown(page)).shown).toEqual([]);
  });

  it("AU-133 · one made from a page says it in «De», and in «Se inicia» the button that starts it", async () => {
    const { page, id } = await connected();
    const list = flowsCollection(store());
    const row = list.rows.find((r) => r.id === SYS.flows.automation + id);
    const said = (field: string) =>
      list.type.fields
        .find((f) => f.id === field)
        ?.options?.find((o) => o.id === row?.values[field])?.name;
    expect(said(SYS.flows.by)).toBe("Página «Gastos»");
    expect(said(SYS.flows.trigger)).toBe("Botón «Calcular» de «Gastos»");
    const two = specOf(id);
    two.blocks.push({ ...(two.blocks[2] as object), id: "b_otro", label: "Otra vez" } as never);
    updatePage(store(), page, { spec: two }, "movil-ejemplo");
    const again = flowsCollection(store());
    expect(again.type.fields.flatMap((f) => (f.options ?? []).map((o) => o.name))).toContain(
      "Botón «Calcular» de «Gastos» y 1 más",
    );
  });

  it("AU-116, AU-132 · the app reads which automations a button may start, on what they act, and which buttons start each", async () => {
    const { page, id } = await connected();
    const closed = await connected({ open: false });
    const got = (await call("GET", "/api/agent/automations/pages")).body;
    expect(got.startable.find((a: { id: string }) => a.id === id)).toEqual({
      id,
      name: "Gasto por tipo",
      enabled: true,
      inputs: [
        { key: "mes", name: "Mes", type: "text" },
        { key: "categoria", name: "Categoría", type: "text" },
      ],
      shows: [
        { page, block: "b_grafica" },
        { page, block: "b_texto" },
      ],
    });
    expect(got.startable.some((a: { id: string }) => a.id === closed.id)).toBe(false);
    expect(got.buttons[id]).toEqual([
      { page, title: "Gastos", block: "b_calcular", button: "Calcular" },
    ]);
  });

  it(
    "A-15 · with his pages, what a page and the button's panel ask is quick, and the buttons are read once",
    TIMED,
    async () => {
      const { page } = await connected();
      for (let i = 0; i < 60; i++) {
        const p = createPage(store(), { title: `Página ${i}` }, "movil-ejemplo").id;
        updatePage(store(), p, { spec: specOf("a_nada") }, "movil-ejemplo");
      }
      under(
        measure(() => pagesAndAutomations(store()), { on: "cpu" }),
        100,
        "the button's panel",
      );
      under(
        measure(() => shownOn(store(), page), { on: "cpu" }),
        10,
        "a page's results",
      );
      expect(pageButtons(store())).toBe(pageButtons(store()));
    },
  );
});
