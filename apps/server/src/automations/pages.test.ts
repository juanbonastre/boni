import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import {
  ACTION,
  type Automation,
  FORMAT,
  PAGE_OPEN_TYPE,
  PAGE_READ_TYPE,
  PAGE_SET_TYPE,
  PAGE_SHOW_TYPE,
  START_FROM,
} from "@boni/automations";
import { label, newId } from "@boni/entities";
import { measure, measureAsync, TIMED, under } from "@boni/pace";
import { controlsOf, MAX_FEEDS, pressedAs, SYS } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "../agent.ts";
import { addUser } from "../auth.ts";
import { automationsCollection } from "../automationsCollection.ts";
import { boniMap } from "../boniMap.ts";
import { type Db, openDb } from "../db.ts";
import { Feeds } from "../feeds.ts";
import { type App, makeApp, serve } from "../http.ts";
import { LoginGuard } from "../limits.ts";
import { copyPage, createPage, getPage, updatePage } from "../pages.ts";
import { controlsPort, passLabel } from "./controls.ts";
import { EVENT_STARTS, startEvent } from "./pageEvents.ts";
import { feedPage } from "./pageFeed.ts";
import { pageButtons, pagesAndAutomations, shownOn } from "./pages.ts";
import { publish, setEnabled } from "./publish.ts";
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
  // The thousands of movements below are written in one go, and on a slow machine that lasts past Node's keep-alive:
  // the server closes the connection as fetch sends on it (ECONNRESET, task 116). Its idle limit is not tested here.
  s.keepAliveTimeout = 120_000;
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

  it("AU-111 · a press sent twice with the same word, its answer lost, is one run, and so is «Ejecutar»; a new word, or none, is another", async () => {
    const { page, id } = await connected();
    const press = async (once?: string) =>
      (await call("POST", "/api/agent/press", { page, block: "b_calcular", once })).body.automation
        .run as string;
    const first = await press("e_01pulsado0000000000000");
    expect(await press("e_01pulsado0000000000000")).toBe(first);
    await settled(store());
    // Also once it has ended: what he presses again is what he saw no answer to.
    expect(await press("e_01pulsado0000000000000")).toBe(first);
    const second = await press("e_01pulsado0000000000001");
    const old = [await press(), await press()];
    expect(new Set([first, second, ...old]).size).toBe(4);
    const run = async (once: string, fields: unknown = { mes: null, categoria: null }) =>
      (
        await call("POST", `/api/agent/automations/${id}/run`, {
          trigger: "s_inicio",
          fields,
          once,
        })
      ).body;
    // A start that was refused is not kept: the same word starts it once it can.
    expect((await run("e_01ejecutar000000000000", 7)).run).toBeUndefined();
    const { run: started } = await run("e_01ejecutar000000000000");
    expect((await run("e_01ejecutar000000000000")).run.id).toBe(started.id);
    // A word that is not one is as none.
    expect((await run("a b")).run.id).not.toBe((await run("a b")).run.id);
    await settled(store());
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

  it("AU-131 · a button pressed on a page that changed since he saw it starts nothing; an app that does not say what it saw starts it (task 252)", async () => {
    const { page, id } = await connected();
    const asSeen = () => {
      const blocks = getPage(store(), page)?.spec.blocks ?? [];
      const b = blocks.find((x) => x.id === "b_calcular");
      return b?.type === "action" ? pressedAs(b, controlsOf(blocks)) : "";
    };
    const seen = asSeen();
    const send = (as?: string) =>
      call("POST", "/api/agent/press", { page, block: "b_calcular", ...(as ? { as } : {}) });
    expect((await send(seen)).status).toBe(200);
    await settled(store());
    // Another device, or an automation, put another month: what he is looking at is not what would be calculated.
    updatePage(store(), page, { spec: specOf(id, CAFE, "2026-10") }, "salon-ejemplo");
    const before = (await runsOf(id)).length;
    expect(await send(seen)).toEqual({ status: 409, body: { error: "page-changed" } });
    expect(await runsOf(id)).toHaveLength(before);
    expect((await send(asSeen())).status).toBe(200);
    expect((await send()).status).toBe(200);
    await settled(store());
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
    const asked = () => call("GET", `/api/data/changes?types=&since=${store().version()}`);
    const mark = async () => (await asked()).body.shown;
    // And which names the automations have, which no version says either (task 335).
    expect((await asked()).body.names).toBe(store().journal.automationNamesMark());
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
    const list = automationsCollection(store());
    const row = list.rows.find((r) => r.id === SYS.automations.automation + id);
    const said = (field: string) =>
      list.type.fields
        .find((f) => f.id === field)
        ?.options?.find((o) => o.id === row?.values[field])?.name;
    expect(said(SYS.automations.by)).toBe("Página «Gastos»");
    expect(said(SYS.automations.trigger)).toBe("Botón «Calcular» de «Gastos»");
    const two = specOf(id);
    two.blocks.push({ ...(two.blocks[2] as object), id: "b_otro", label: "Otra vez" } as never);
    updatePage(store(), page, { spec: two }, "movil-ejemplo");
    const again = automationsCollection(store());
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
      sets: [],
      opens: [],
      feeds: false,
      does: [],
      trigger: "s_inicio",
    });
    expect(got.events).toBe(true);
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

/** A page's automation of these steps, one after another, open to pages, published. */
async function made(
  page: string,
  steps: [name: string, type: string, params: Record<string, unknown>][],
  enabled = true,
  fields: Record<string, unknown>[] = [{ key: "mes", name: "Mes", type: "text" }],
): Promise<string> {
  const ids = steps.map((_, i) => `s_paso${i}`);
  const r = await call("POST", "/api/agent/automations", {
    automation: {
      format: FORMAT,
      name: "Sola",
      version: 0,
      settings: {},
      steps: [
        {
          id: "s_inicio",
          name: "Inicio",
          type: "manual",
          params: {
            fields,
            [START_FROM]: ["page"],
          },
        },
        ...steps.map(([name, type, params], i) => ({ id: ids[i], name, type, params })),
      ],
      arrows: ids.map((id, i) => ({
        from: { step: i ? ids[i - 1] : "s_inicio", output: "main" },
        to: { step: id, input: "main" },
      })),
    },
    page,
  });
  const p = await call("POST", `/api/agent/automations/${r.body.id}/publish`, { rev: r.body.rev });
  expect(p.body).toMatchObject({ version: 1 });
  if (!enabled)
    await call("PUT", `/api/agent/automations/${r.body.id}/enabled`, { enabled: false });
  return r.body.id;
}
/** The page with an automation on «Mes», or as it opens; what it passes is the month. */
const eventful = (page: string, over: Record<string, unknown>, month = "2026-11") => {
  const spec = specOf("a_nada", CAFE, month) as { blocks: Record<string, unknown>[] };
  const { onChange, ...rest } = over;
  if (onChange) (spec.blocks[0] as Record<string, unknown>).onChange = onChange;
  return updatePage(store(), page, { spec: { ...spec, ...rest } }, "movil-ejemplo");
};
const INPUTS = { mes: "$b_mes" };
const event = (page: string, block?: string, device = "movil") =>
  call(
    "POST",
    "/api/agent/press",
    { page, event: block ? "change" : "open", ...(block ? { block } : {}) },
    device,
  );
const runsOf = async (id: string) =>
  (await call("GET", `/api/agent/automations/${id}/runs`)).body.runs as {
    id: string;
    page?: Record<string, unknown>;
  }[];
const held = (page: string, id: string) =>
  (getPage(store(), page)?.spec.blocks.find((b) => b.id === id) as { value?: unknown } | undefined)
    ?.value;
const fresh = () => {
  const { id } = createPage(store(), { title: "Gastos" }, "movil-ejemplo");
  updatePage(store(), id, { spec: specOf("a_nada") }, "movil-ejemplo");
  return id;
};
const SAY = (page: string): [string, string, Record<string, unknown>] => [
  "Decir",
  PAGE_SHOW_TYPE,
  { page, block: "b_texto", as: "text", text: cite("$('Inicio').first().mes") },
];
const CREATES = {
  type: "collection",
  params: { collection: "categoria", [ACTION]: "create", permission: "yes", fields: [] },
};

describe("a control that changes, or a page that opens, starts an automation (F17)", () => {
  it("AU-116, AU-131 · a control's change starts its automation with the values the page holds then, and the run says what started it", async () => {
    const page = fresh();
    const id = await made(page, [SAY(page)]);
    eventful(page, { onChange: { flow: id, inputs: INPUTS } });
    expect(await event(page, "b_mes")).toMatchObject({ status: 200, body: { automation: { id } } });
    await settled(store());
    expect((await shown(page)).shown).toMatchObject([
      { block: "b_texto", content: { text: "2026-11" }, values: { b_mes: "2026-11" } },
    ]);
    const [run] = await runsOf(id);
    expect(run?.page).toEqual({
      page,
      title: "Gastos",
      block: "b_mes",
      button: "Mes",
      event: "change",
    });
    const got = (await call("GET", "/api/agent/automations/pages")).body;
    expect(got.buttons[id]).toEqual([run?.page]);
    const list = automationsCollection(store());
    expect(list.type.fields.flatMap((f) => (f.options ?? []).map((o) => o.name))).toContain(
      "Control «Mes» de «Gastos»",
    );
  });

  it("AU-116 · a page that opens starts its automation once: with nothing changed, opening it again does not", async () => {
    const page = fresh();
    const id = await made(page, [SAY(page)]);
    eventful(page, { onOpen: { flow: id, inputs: INPUTS } });
    expect((await event(page)).body.automation).toMatchObject({ id });
    await settled(store());
    expect(await event(page)).toEqual({ status: 200, body: { automation: null } });
    // Another month is another page to its eyes, and so is a row written since.
    eventful(page, { onOpen: { flow: id, inputs: INPUTS } }, "2026-10");
    expect((await event(page)).body.automation).toMatchObject({ id });
    await settled(store());
    store().create(CAT, { f_cat_nombre: { value: "Otra", label: own } }, { actor: "user" });
    expect((await event(page)).body.automation).toMatchObject({ id });
    await settled(store());
    expect(await runsOf(id)).toHaveLength(3);
    expect((await runsOf(id))[0]?.page).toMatchObject({ event: "open", block: "" });
    const list = automationsCollection(store());
    expect(list.type.fields.flatMap((f) => (f.options ?? []).map((o) => o.name))).toContain(
      "Al abrir «Gastos»",
    );
  });

  it("AU-116 · D-79 · one that writes his data starts by itself only with his word; without it nothing runs and the answer says what it does", async () => {
    const page = fresh();
    const id = await made(page, [["Crear", CREATES.type, CREATES.params]]);
    const before = store().list(CAT).length;
    for (const over of [
      { onChange: { flow: id, inputs: INPUTS } },
      { onOpen: { flow: id, inputs: INPUTS } },
    ]) {
      eventful(page, over);
      expect(await event(page, "onChange" in over ? "b_mes" : undefined)).toEqual({
        status: 409,
        body: { error: "needs-word", automation: id, does: ["writes"] },
      });
    }
    expect(await runsOf(id)).toEqual([]);
    expect(store().list(CAT)).toHaveLength(before);
    eventful(page, { onOpen: { flow: id, inputs: INPUTS, acts: true } });
    expect((await event(page)).status).toBe(200);
    await settled(store());
    expect(await runsOf(id)).toHaveLength(1);
    // Its own row is a change of the data, and no reason to write another.
    expect(await event(page)).toEqual({ status: 200, body: { automation: null } });
    expect(await runsOf(id)).toHaveLength(1);
    // On another's device nothing is said of what he would have to tick.
    eventful(page, { onOpen: { flow: id, inputs: INPUTS } });
    expect(await event(page, undefined, "salon")).toEqual({
      status: 409,
      body: { error: "not-personal" },
    });
  });

  it("AU-116 · D-79 · a version that begins to write while its start waits its turn does not run without his word; his own press of it does", async () => {
    const busy = fresh();
    eventful(busy, { onOpen: { flow: await made(busy, [SAY(busy)]) } });
    const page = fresh();
    const id = await made(page, [SAY(page)]);
    eventful(page, { onOpen: { flow: id, inputs: INPUTS } });
    const now = (await call("GET", `/api/agent/automations/${id}`)).body;
    now.automation.steps.push({ id: "s_crear", name: "Crear", ...CREATES });
    now.automation.arrows.push({
      from: { step: "s_paso0", output: "main" },
      to: { step: "s_crear", input: "main" },
    });
    const draft = await call("PUT", `/api/agent/automations/${id}/draft`, now);
    const before = store().list(CAT).length;
    const hand = {
      device: "movil-ejemplo",
      now: Date.now(),
      trust: "personal" as const,
      zone: "Europe/Madrid",
    };
    // Behind another run; published before its turn.
    const starts = [busy, page].map((of) => startEvent(store(), { page: of, event: "open" }, hand));
    expect(publish(store(), id, { rev: draft.body.rev }, hand)).toMatchObject({ version: 2 });
    await Promise.all(starts);
    await settled(store());
    const [run] = await runsOf(id);
    expect(run).toMatchObject({ state: "failed" });
    expect(store().list(CAT)).toHaveLength(before);
    expect((await event(page)).body.error).toBe("needs-word");
    const again = await call("POST", `/api/agent/automations/${id}/runs/${run?.id}/retry`, {});
    expect(again.status).toBe(200);
    await settled(store());
    expect(store().list(CAT)).toHaveLength(before + 1);
  });

  it("AU-116 · D-79 · a copy of a page keeps what it starts, without the word he gave for the other", async () => {
    const page = fresh();
    const start = { flow: await made(page, [SAY(page)]), inputs: INPUTS };
    eventful(page, { onOpen: { ...start, acts: true }, onChange: { ...start, acts: true } });
    const copy = getPage(store(), copyPage(store(), page, "movil-ejemplo")[0] as string);
    expect(copy?.spec.onOpen).toEqual(start);
    expect(copy?.spec.blocks[0]).toMatchObject({ name: "Mes", onChange: start });
    expect(copy?.spec.blocks[0]).not.toHaveProperty("onChange.acts");
    expect(getPage(store(), page)?.spec.onOpen?.acts).toBe(true);
  });

  it("AU-116 · D-79 · nothing starts from another device, with the automation off, for an event nobody set or that is none; past 30 in a minute it stops", async () => {
    const page = fresh();
    const id = await made(page, [SAY(page)]);
    eventful(page, { onChange: { flow: id, inputs: INPUTS } });
    expect(await event(page, "b_mes", "salon")).toMatchObject({ body: { error: "not-personal" } });
    // Nothing set in this control, nor as the page opens: nothing to do, and nothing to say.
    for (const block of ["b_cat", undefined])
      expect(await event(page, block)).toEqual({ status: 200, body: { automation: null } });
    for (const body of [
      { page, event: "press", block: "b_mes" },
      { page, event: "change" },
      { page, event: "open", block: "b_mes" },
    ])
      expect((await call("POST", "/api/agent/press", body)).status).toBe(400);
    expect((await event("e_nada", "b_mes")).status).toBe(404);
    // A field filled from a control that went is said, never passed as nothing.
    eventful(page, { onChange: { flow: id, inputs: { mes: "$b_ido" } } });
    expect(await event(page, "b_mes")).toMatchObject({
      status: 409,
      body: { error: "bad-value", name: "Mes" },
    });
    eventful(page, { onChange: { flow: id, inputs: INPUTS } });
    await call("PUT", `/api/agent/automations/${id}/enabled`, { enabled: false });
    expect(await event(page, "b_mes")).toEqual({ status: 409, body: { error: "off" } });
    await call("PUT", `/api/agent/automations/${id}/enabled`, { enabled: true });
    expect(await runsOf(id)).toEqual([]);
    for (let i = 0; i < EVENT_STARTS; i++) {
      expect((await event(page, "b_mes")).status).toBe(200);
      await settled(store());
    }
    expect(await event(page, "b_mes")).toEqual({ status: 429, body: { error: "too-often" } });
  });
});

describe("«Leer valores» and «Poner valor» over his pages (F17)", () => {
  const set = (page: string, control: string, value: unknown) =>
    ["Poner", PAGE_SET_TYPE, { page, control, value }] as [string, string, Record<string, unknown>];

  it("AU-134 · «Leer valores» gives each control as he reads it, and what it shows is of what it read", async () => {
    const page = fresh();
    const id = await made(page, [
      ["Leer", PAGE_READ_TYPE, { page }],
      [
        "Decir",
        PAGE_SHOW_TYPE,
        {
          page,
          block: "b_texto",
          as: "text",
          text: { expr: "{{ $('Leer').first().b_cat }} en {{ $('Leer').first().b_mes }}" },
        },
      ],
    ]);
    eventful(page, { onChange: { flow: id } });
    await event(page, "b_mes");
    await settled(store());
    expect((await shown(page)).shown).toMatchObject([
      { content: { text: "Cafés en 2026-11" }, values: { b_mes: "2026-11", b_cat: CAFE } },
    ]);
  });

  it("AU-134 · D-79 · «Poner valor» changes the control that started it and nothing starts again; the result is of the value it put", async () => {
    const page = fresh();
    const id = await made(page, [set(page, "b_mes", "2026-12"), SAY(page)]);
    eventful(page, { onChange: { flow: id, inputs: INPUTS } });
    await event(page, "b_mes");
    await settled(store());
    expect(held(page, "b_mes")).toBe("2026-12");
    expect(await runsOf(id)).toHaveLength(1);
    // What the page holds is what the result is of: it is not «Con otros valores».
    expect((await shown(page)).shown[0].values).toEqual({ b_mes: "2026-12" });
    // The setting stays in the control, and so does all the rest of the page.
    expect(getPage(store(), page)?.spec.blocks[0]).toMatchObject({ onChange: { flow: id } });
    const got = (await call("GET", "/api/agent/automations/pages")).body;
    expect(got.startable.find((a: { id: string }) => a.id === id).sets).toEqual([
      { page, block: "b_mes" },
    ]);
  });

  it("AU-134 · a control takes only what is of its kind, by the name he reads it; nothing empties it, and in «Probar» it stays", async () => {
    const page = fresh();
    eventful(page, {});
    const port = controlsPort(store(), null, "movil-ejemplo");
    const put = (control: string, value: unknown, l = own, o = {}) =>
      port.set({ page, control, value: value as never }, l, { test: false, ...o });
    expect(put("b_cat", "supermercado")).toEqual({ held: SUPER, said: "Supermercado" });
    expect(held(page, "b_cat")).toBe(SUPER);
    expect(put("b_mes", "noviembre")).toEqual({ refused: "value" });
    expect(put("b_mes", ["2026-10"])).toEqual({ refused: "value" });
    expect(put("b_cat", "Nada así")).toEqual({ refused: "value" });
    expect(put("b_texto", "2026-10")).toEqual({ refused: "noControl" });
    expect(put("b_mes", "2026-10", own, { test: true })).toEqual({
      held: "2026-10",
      said: "2026-10",
    });
    expect(held(page, "b_mes")).toBe("2026-11");
    expect(put("b_mes", null)).toEqual({ held: "", said: "" });
    expect(held(page, "b_mes")).toBeUndefined();
    // The page says where what it holds came from, so a button that passes it does too.
    put("b_mes", "2026-09", outside);
    expect(store().get(page)?.labels.f_spec?.integrity).toBe("external");
  });

  it("AU-134 · a text from outside goes into no control of text", () => {
    const page = fresh();
    const spec = {
      version: 1,
      blocks: [{ id: "b_t", type: "control", name: "Busca", kind: "text" }],
    };
    updatePage(store(), page, { spec }, "movil-ejemplo");
    const port = controlsPort(store(), null, null);
    const put = (l: typeof own) =>
      port.set({ page, control: "b_t", value: "café" }, l, { test: false });
    expect(put(outside)).toEqual({ refused: "outside" });
    expect(put(own)).toEqual({ held: "café", said: "café" });
  });

  it("AU-134, AU-166 · nothing he keeps from the models goes into a control but the record itself, whose title comes out closed (task 252)", () => {
    const page = fresh();
    const spec = specOf("a_nada");
    const blocks = [...spec.blocks, { id: "b_t", type: "control", name: "Busca", kind: "text" }];
    updatePage(store(), page, { spec: { ...spec, blocks } }, "movil-ejemplo");
    const shut = { ...own, noModel: true as const };
    const port = controlsPort(store(), null, "movil-ejemplo");
    const put = (control: string, value: unknown) =>
      port.set({ page, control, value: value as never }, shut, { test: false });
    expect(put("b_t", "lo que nadie más lee")).toEqual({ refused: "closed" });
    expect(put("b_mes", "2026-10")).toEqual({ refused: "closed" });
    expect(held(page, "b_mes")).toBe("2026-11");
    store().setAiAccess(CAT, "opaque", "movil-ejemplo");
    try {
      expect(put("b_cat", "Supermercado")).toEqual({ held: SUPER, said: "Supermercado" });
      // The page is no more closed than it was; what it says of the record is.
      expect(passLabel(store(), page).noModel).toBeUndefined();
      expect(port.read(page)?.fields.b_cat?.label.noModel).toBe(true);
      expect(put("b_mes", null)).toEqual({ held: "", said: "" });
    } finally {
      store().setAiAccess(CAT, "visible", "movil-ejemplo");
    }
    expect(port.read(page)?.fields.b_cat?.label.noModel).toBeUndefined();
  });

  it("AU-166 · the name of an option a control holds is closed with a collection the models do not know is there, and not with one they only know the shape of (task 252)", () => {
    const page = fresh();
    const kind = {
      id: "b_tipo",
      type: "control",
      name: "Tipo",
      kind: "option",
      collection: MOV,
      field: "f_mov_tipo",
      value: "o_01kfijo",
    };
    updatePage(store(), page, { spec: { version: 1, blocks: [kind] } }, "movil-ejemplo");
    const port = controlsPort(store(), null, "movil-ejemplo");
    try {
      for (const [level, shut] of [
        ["visible", undefined],
        ["opaque", undefined],
        ["restricted", true],
      ] as const) {
        store().setAiAccess(MOV, level, "movil-ejemplo");
        const read = port.read(page);
        expect([
          read?.json.b_tipo,
          read?.label.noModel,
          read?.fields.b_tipo?.label.noModel,
        ]).toEqual(["Fijo", undefined, shut]);
      }
    } finally {
      store().setAiAccess(MOV, "visible", "movil-ejemplo");
    }
  });

  it("AU-134 · what he changed after the run began stays as he left it; what the run itself put does not count as his", () => {
    const page = fresh();
    eventful(page, {}, "2026-10");
    const port = controlsPort(store(), { page, now: { b_mes: "2026-11" } }, null);
    const put = (value: string, o = {}) =>
      port.set({ page, control: "b_mes", value }, own, { test: false, ...o });
    expect(put("2026-12")).toEqual({ held: "2026-10", said: "2026-10", kept: true });
    expect(held(page, "b_mes")).toBe("2026-10");
    expect(put("2026-12", { mine: "2026-10" })).toEqual({ held: "2026-12", said: "2026-12" });
    expect(held(page, "b_mes")).toBe("2026-12");
    // In a page that did not start it, what counts is what the run read there.
    const elsewhere = controlsPort(store(), { page: "e_otra", now: {} }, null);
    const set = (o: object) =>
      elsewhere.set({ page, control: "b_mes", value: "2026-09" }, own, { test: false, ...o });
    expect(set({ read: "2026-10" })).toMatchObject({ held: "2026-12", kept: true });
    expect(set({ read: "2026-12" })).toEqual({ held: "2026-09", said: "2026-09" });
  });

  it("AU-134 · setting one control does not make his own what another holds from outside", () => {
    const page = fresh();
    const spec = getPage(store(), page)?.spec;
    updatePage(store(), page, { spec }, { meta: { actor: "agent" }, label: outside });
    const port = controlsPort(store(), null, null);
    port.set({ page, control: "b_mes", value: "2026-09" }, own, { test: false });
    expect(held(page, "b_mes")).toBe("2026-09");
    expect(passLabel(store(), page).integrity).toBe("external");
  });

  it("AU-134 · «Deshacer lo que hizo» takes its rows back and leaves the control as it is", async () => {
    const page = fresh();
    const id = await made(page, [
      ["Crear", CREATES.type, CREATES.params],
      set(page, "b_mes", "2026-12"),
    ]);
    const before = store().list(CAT).length;
    await call("POST", `/api/agent/automations/${id}/run`, {
      trigger: "s_inicio",
      fields: { mes: null },
    });
    await settled(store());
    expect(store().list(CAT)).toHaveLength(before + 1);
    const [run] = await runsOf(id);
    const r = await call("POST", `/api/agent/automations/${id}/runs/${run?.id}/undo`, {});
    expect(r.status).toBe(200);
    expect(store().list(CAT)).toHaveLength(before);
    expect(held(page, "b_mes")).toBe("2026-12");
  });
});

/** A movement of the user's, by the menu of whose row an automation starts (AU-138). */
const ROW = [{ key: "gasto", name: "Gasto", type: "row", collection: "movimiento" }];
const TICKS: [string, string, Record<string, unknown>][] = [
  [
    "Leer",
    "collection",
    { collection: "movimiento", [ACTION]: "get", row: cite("$('Inicio').first().gasto") },
  ],
  [
    "Marcar",
    "collection",
    {
      collection: "movimiento",
      [ACTION]: "update",
      target: "incoming",
      permission: "yes",
      fields: [{ field: "kind", value: "o_01kfijo" }],
    },
  ],
];

describe("an automation started with a table's row (F17)", () => {
  const movement = () =>
    store().create(
      MOV,
      {
        f_mov_concepto: { value: "Pan", label: own },
        f_mov_tipo: { value: "o_01kvario", label: own },
      },
      { actor: "user" },
    ).entity.id;
  const run = (id: string, gasto: unknown) =>
    call("POST", `/api/agent/automations/${id}/run`, { trigger: "s_inicio", fields: { gasto } });

  it("AU-138 · it is offered with the collection its field asks for, and its steps read and change that row and no other", async () => {
    const id = await made(fresh(), TICKS, true, ROW);
    const links = (await call("GET", "/api/agent/automations/pages")).body;
    expect(links.knows).toContain("rows");
    expect(links.startable.find((a: { id: string }) => a.id === id).inputs).toEqual(ROW);
    const [mine, other] = [movement(), movement()];
    expect((await run(id, mine)).status).toBe(200);
    await settled(store());
    expect(await runsOf(id)).toMatchObject([{ state: "done" }]);
    expect(store().get(mine)?.entity.values.f_mov_tipo).toBe("o_01kfijo");
    expect(store().get(other)?.entity.values.f_mov_tipo).toBe("o_01kvario");
  });

  it("AU-139 D-170 · a page's table drawn with a view of his own says which of its buttons starts it", async () => {
    const id = await made(fresh(), TICKS, true, ROW);
    const spec = {
      version: 1,
      shape: "cards",
      slots: [{ id: "marca", name: "Marcar", kind: "automation" }],
      pieces: [{ type: "title" }, { type: "button", label: "Marcar fijo", run: "marca" }],
    };
    const view = { id: newId("e"), name: "Con botón", spec, type: MOV, slots: { marca: id } };
    expect((await call("POST", "/api/views", view)).status).toBe(200);
    const own = { view: view.id, slots: view.slots };
    const table = { id: "b_t", type: "database", source: MOV, view: { layout: "own", own } };
    // Kept for a slot the drawing has not: nothing of that table starts it.
    const old = {
      ...table,
      id: "b_v",
      view: { layout: "own", own: { ...own, slots: { otra: id } } },
    };
    const page = await call("POST", "/api/pages", {
      title: "Gastos con botón",
      spec: { version: 1, blocks: [table, old] },
    });
    expect(page.status).toBe(200);
    const links = (await call("GET", "/api/agent/automations/pages")).body;
    expect(links.buttons[id]).toMatchObject([
      { title: "Gastos con botón", block: "b_t", button: "Marcar fijo" },
    ]);
  });

  it("AU-138 · a row of another collection, or one that went to the trash since, starts nothing and says why", async () => {
    const id = await made(fresh(), TICKS, true, ROW);
    const gone = movement();
    store().remove(gone, { actor: "user" });
    for (const row of [CAFE, gone, "e_nada"])
      expect(await run(id, row)).toMatchObject({ body: { refused: "no-row" } });
    expect(await runsOf(id)).toEqual([]);
  });

  it("AU-138 · a control that holds a row of that collection passes it to the field, by itself and not by its title", async () => {
    const page = fresh();
    const field = { key: "cual", name: "Cuál", type: "row", collection: "categoria" };
    const id = await made(
      page,
      [
        [
          "Leer",
          "collection",
          { collection: "categoria", [ACTION]: "get", row: cite("$('Inicio').first().cual") },
        ],
        [
          "Decir",
          PAGE_SHOW_TYPE,
          { page, block: "b_texto", as: "text", text: cite("$('Leer').first().title") },
        ],
      ],
      true,
      [field],
    );
    const wired = (from: string) => {
      const spec = specOf(id) as { blocks: Record<string, unknown>[] };
      Object.assign(spec.blocks[2] as object, { inputs: { cual: from } });
      updatePage(store(), page, { spec }, "movil-ejemplo");
    };
    wired("$b_cat");
    expect((await press(page)).status).toBe(200);
    await settled(store());
    expect((await shown(page)).shown).toMatchObject([{ content: { text: "Cafés" } }]);
    // A month is no row: said by the field's name, and nothing starts.
    wired("$b_mes");
    expect((await press(page)).body).toMatchObject({ error: "bad-value", name: "Cuál" });
  });
});

/** What is spent by kind in the month it is given. */
const BY_KIND: [string, string, Record<string, unknown>] = [
  "Sumar",
  "collection",
  {
    collection: "movimiento",
    [ACTION]: "aggregate",
    measure: "sum",
    field: "amount",
    groupBy: "kind",
    where: [{ field: "day", op: "is", value: cite("$json.mes") }],
  },
];

describe("a block takes its data from an automation (F17)", () => {
  /** The page with its chart fed by `flow` with the month. */
  const fed = (page: string, flow: string, month = "2026-11", block = "b_grafica") => {
    const spec = specOf("a_nada", CAFE, month) as { blocks: Record<string, unknown>[] };
    const b = spec.blocks.find((x) => x.id === block) as object;
    Object.assign(b, { feed: { flow, inputs: INPUTS } });
    return updatePage(store(), page, { spec }, "movil-ejemplo");
  };
  const ask = async (page: string, device = "movil") =>
    call("POST", `/api/pages/${page}/feed`, {}, device);
  const pointsOf = (body: { shown: { content: { points: { value: number }[] } }[] }) =>
    body.shown[0]?.content.points.map((p) => p.value).sort((a, b) => a - b);

  it("AU-135 · D-81 · it is always up to date: with what the page holds, with the data of now, and with no run, no write and no word of his", async () => {
    const page = fresh();
    const id = await made(page, [BY_KIND]);
    fed(page, id);
    const before = store().version();
    const got = await ask(page);
    expect(got.status).toBe(200);
    expect(got.body.problems).toEqual([]);
    expect(got.body.names).toEqual({ [id]: "Sola" });
    expect(got.body.shown).toMatchObject([
      { block: "b_grafica", automation: id, run: "", values: { b_mes: "2026-11" } },
    ]);
    expect(got.body.shown[0].content.label).toMatchObject({ name: "Tipo" });
    const november = pointsOf(got.body);
    expect(november).toHaveLength(2);
    // It wrote nothing and is no run; what it gave is kept beside the page, with its hour (D-78).
    expect(store().version()).toBe(before);
    expect(await runsOf(id)).toEqual([]);
    expect((await shown(page)).shown).toEqual(got.body.shown);
    // The same with nothing changed is not computed again.
    expect((await ask(page)).body.shown[0].at).toBe(got.body.shown[0].at);
    // Another month, and then another movement in it.
    fed(page, id, "2026-10");
    expect(pointsOf((await ask(page)).body)).toEqual([9]);
    store().create(
      MOV,
      {
        f_mov_concepto: { value: "Té", label: own },
        f_mov_importe: { value: { amount: 1, currency: "EUR" }, label: own },
        f_mov_dia: { value: "2026-10-21", label: own },
        f_mov_tipo: { value: "o_01kvario", label: own },
      },
      { actor: "user" },
    );
    expect(pointsOf((await ask(page)).body)).toEqual([10]);
  });

  it("AU-135 · A-63 · it says which collections its automation reads, and those they name, and feeds again only the blocks asked for", async () => {
    const page = fresh();
    fed(page, await made(page, [BY_KIND]));
    const { version, reads } = (await ask(page)).body;
    // A movement is drawn with its category's name: that one renamed is a change of the block's too.
    expect({ version, reads }).toEqual({
      version: store().version(),
      reads: { b_grafica: [CAT, MOV].sort() },
    });
    const path = `/api/pages/${page}/feed`;
    expect((await call("POST", path, { blocks: ["b_otro"] })).body).toMatchObject({
      reads: {},
      problems: [],
      // What the other had is still there.
      shown: [{ block: "b_grafica" }],
    });
    expect((await call("POST", path, { blocks: ["b_grafica"] })).body.reads).toEqual(reads);
  });

  it("AU-135 · D-81 · only one that reads: with a step that writes, that tells, or that acts on a page it is not offered, and feeds nothing", async () => {
    const page = fresh();
    const reads = await made(page, [BY_KIND]);
    const others = [
      await made(page, [["Crear", CREATES.type, CREATES.params]]),
      await made(page, [["Avisar", "notify", { text: "Hola" }]]),
      await made(page, [["Poner", PAGE_SET_TYPE, { page, control: "b_mes", value: "2026-12" }]]),
      await made(page, [["Abrir", PAGE_OPEN_TYPE, { page }]]),
      await made(page, [SAY(page)]),
    ];
    const offered = (await call("GET", "/api/agent/automations/pages")).body.startable as {
      id: string;
      feeds: boolean;
    }[];
    const feeds = (id: string) => offered.find((a) => a.id === id)?.feeds;
    expect(feeds(reads)).toBe(true);
    expect(others.map(feeds)).toEqual(others.map(() => false));
    const rows = store().list(CAT).length;
    for (const id of others) {
      fed(page, id);
      expect((await ask(page)).body).toMatchObject({
        shown: [],
        problems: [{ block: "b_grafica", error: "not-reads" }],
      });
    }
    expect(store().list(CAT)).toHaveLength(rows);
    expect(held(page, "b_mes")).toBe("2026-11");
  });

  it("AU-135 · one that is off, went, fails or gives no number says so, and what it gave before stays", async () => {
    const page = fresh();
    const id = await made(page, [BY_KIND]);
    fed(page, id);
    const was = (await ask(page)).body.shown;
    const why = async () => (await ask(page)).body.problems;
    await call("PUT", `/api/agent/automations/${id}/enabled`, { enabled: false });
    expect(await why()).toEqual([{ block: "b_grafica", error: "off" }]);
    expect((await shown(page)).shown).toEqual(was);
    fed(page, "a_nada");
    expect(await why()).toEqual([{ block: "b_grafica", error: "no-flow" }]);
    // What another automation gave is not shown as this one's.
    expect((await shown(page)).shown).toEqual([]);
    const noNumber = await made(page, [
      ["Buscar", "collection", { collection: "categoria", [ACTION]: "find", where: [], limit: 5 }],
    ]);
    fed(page, noNumber);
    expect(await why()).toEqual([{ block: "b_grafica", error: "show.noNumber" }]);
    const fails = await made(page, [
      ["Leer", "collection", { collection: "movimiento", [ACTION]: "get", row: cite("$json.mes") }],
    ]);
    fed(page, fails);
    expect(await why()).toEqual([{ block: "b_grafica", error: "failed", detail: "Leer" }]);
  });

  it("AU-135 · a block is fed one way: a step cannot show anything in it, and what it had been shown goes from sight", async () => {
    const { page, id } = await connected();
    await press(page);
    await settled(store());
    expect((await shown(page)).shown.map((s: { block: string }) => s.block)).toContain("b_grafica");
    const spec = getPage(store(), page)?.spec as { version: 1; blocks: never[] };
    const feeds = await made(page, [BY_KIND]);
    const blocks = spec.blocks.map((b: { id: string }) =>
      b.id === "b_grafica" ? { ...b, feed: { flow: feeds } } : b,
    );
    updatePage(store(), page, { spec: { ...spec, blocks } }, "movil-ejemplo");
    expect((await shown(page)).shown.map((s: { block: string }) => s.block)).toEqual(["b_texto"]);
    expect((await press(page)).body).toMatchObject({
      error: "invalid",
      problems: [{ code: "block.unknown", step: "s_grafica" }],
    });
    // Without the feed it takes them again.
    updatePage(store(), page, { spec: specOf(id) }, "movil-ejemplo");
    expect((await press(page)).status).toBe(200);
    await settled(store());
  });

  it("AU-135 · one that takes too long is said late without holding the page, and what it gives is there for the next that asks", async () => {
    const page = fresh();
    fed(page, await made(page, [BY_KIND]));
    const now = Date.now();
    const hand = { device: "movil-ejemplo", now, trust: "personal", zone: host.tz } as const;
    expect(await feedPage(store(), page, hand, Promise.resolve(null))).toMatchObject({
      shown: [],
      problems: [{ block: "b_grafica", error: "late" }],
    });
    const { body } = await ask(page);
    expect(body.problems).toEqual([]);
    expect(body.shown).toMatchObject([{ block: "b_grafica" }]);
  });

  it("AU-135 · past the most fed blocks of a page, the rest say so and the first go on", async () => {
    const page = fresh();
    const flow = await made(page, [BY_KIND]);
    const graph = specOf("a_nada").blocks.find((b) => b.id === "b_grafica");
    const blocks = Array.from({ length: MAX_FEEDS + 1 }, (_, i) => ({
      ...graph,
      id: `b_grafica${i}`,
      feed: { flow, inputs: { mes: "2026-11" } },
    }));
    updatePage(store(), page, { spec: { version: 1, blocks } as never }, "movil-ejemplo");
    const { body } = await ask(page);
    expect(body.shown).toHaveLength(MAX_FEEDS);
    expect(body.problems).toEqual([
      { block: `b_grafica${MAX_FEEDS}`, error: "many", detail: String(MAX_FEEDS) },
    ]);
  });

  it("AU-135 · D-81 · one that waits its turn behind another is looked at again when it comes: turned off meanwhile, it does not run", async () => {
    const [first, second] = [fresh(), fresh()];
    fed(first, await made(first, [BY_KIND]));
    const id = await made(second, [BY_KIND]);
    fed(second, id);
    const hand = { device: "movil-ejemplo", now: Date.now(), trust: "personal", zone: host.tz };
    const asked = [first, second].map((p) => feedPage(store(), p, hand as never));
    setEnabled(store(), id, false, hand as never);
    const [one, other] = await Promise.all(asked);
    expect(one?.problems).toEqual([]);
    expect(other?.problems).toEqual([{ block: "b_grafica", error: "off" }]);
    // That it was off is not remembered: on again, it gives its data.
    setEnabled(store(), id, true, hand as never);
    expect((await ask(second)).body.problems).toEqual([]);
  });

  it("AU-135 · another's device gets nothing, and a page that is not there says so", async () => {
    const page = fresh();
    fed(page, await made(page, [BY_KIND]));
    expect((await ask(page, "salon")).status).toBe(403);
    expect((await ask("e_nada")).status).toBe(404);
  });
});

describe("«Abrir página», and the pages in the map (F17)", () => {
  it("AU-134 · «Abrir página» says which page the app opens; in «Probar», which it would; one that went is a problem", async () => {
    const page = fresh();
    const to = fresh();
    const id = await made(page, [["Abrir", PAGE_OPEN_TYPE, { page: to }]]);
    const links = (await call("GET", "/api/agent/automations/pages")).body;
    expect(links.startable.find((a: { id: string }) => a.id === id).opens).toEqual([to]);
    const start = () =>
      call("POST", `/api/agent/automations/${id}/run`, {
        trigger: "s_inicio",
        fields: { mes: null },
      });
    const r = await start();
    await settled(store());
    const view = await call("GET", `/api/agent/automations/${id}/runs/${r.body.run.id}`);
    expect(view.body.steps.s_paso0.pageOpen).toEqual({ page: to, open: true });
    const tested = await call("POST", `/api/agent/automations/${id}/test`, {
      trigger: "s_inicio",
      fields: { mes: null },
    });
    expect(tested.body.tests.s_paso0.pageOpen).toEqual({ page: to, open: false });
    store().remove(to, { actor: "user" });
    expect((await start()).body).toMatchObject({
      refused: "invalid",
      problems: [{ code: "page.unknown", step: "s_paso0" }],
    });
  });

  it("AU-134 · AU-139 · the map draws what in a page starts an automation, what feeds a block, and what each does in which block", async () => {
    const page = fresh();
    const to = fresh();
    const acts = await made(page, [
      ["Poner", PAGE_SET_TYPE, { page, control: "b_mes", value: "2026-12" }],
      SAY(page),
      ["Abrir", PAGE_OPEN_TYPE, { page: to }],
    ]);
    const feeds = await made(page, [BY_KIND]);
    const spec = specOf(acts) as { blocks: Record<string, unknown>[] };
    Object.assign(spec.blocks[0] as object, { onChange: { flow: acts } });
    Object.assign(spec.blocks[3] as object, { feed: { flow: feeds } });
    updatePage(store(), page, { spec: { ...spec, onOpen: { flow: acts } } }, "movil-ejemplo");
    const map = boniMap(store(), {
      now: Date.now(),
      days: 7,
      tz: "Europe/Madrid",
      mailType: null,
      mailAccount: null,
    });
    const said = map.edges
      .filter((e) => [e.from, e.to].some((x) => x === `auto:${acts}` || x === `auto:${feeds}`))
      .filter((e) => ![e.from, e.to].some((x) => x.startsWith("col:")))
      .map((e) => `${e.from} ${e.kind} ${e.to}`)
      .sort();
    const [A, F, P] = [`auto:${acts}`, `auto:${feeds}`, `page:${page}`];
    const B = (b: string) => `block:${page}:${b}`;
    expect(said).toEqual(
      [
        `${P} starts ${A}`,
        `${B("b_calcular")} starts ${A}`,
        `${B("b_mes")} starts ${A}`,
        `${A} controls ${P}`,
        `${A} controls ${B("b_mes")}`,
        `${A} shows ${P}`,
        `${A} shows ${B("b_texto")}`,
        `${A} opens page:${to}`,
        `${F} shows ${P}`,
        `${F} shows ${B("b_grafica")}`,
      ].sort(),
    );
    expect(map.nodes.find((n) => n.id === B("b_calcular"))).toMatchObject({
      kind: "block",
      code: "action",
      name: "Calcular",
      page: P,
    });
    // Its data is the automation's: nothing of its collection is drawn into it.
    expect(map.edges.some((e) => e.to === B("b_grafica") && e.from.startsWith("col:"))).toBe(false);
  });
});

// The last of the file: it leaves thousands of movements behind it.
describe("a page fed over a year of his data (F17)", () => {
  it(
    "A-15 · AU-135 · with thousands of movements and as many fed blocks as fit, a page has them soon, and asked again at once",
    TIMED,
    async () => {
      for (let i = 0; i < 3000; i++)
        store().create(
          MOV,
          {
            f_mov_concepto: { value: `Movimiento ${i}`, label: own },
            f_mov_importe: { value: { amount: 1 + (i % 90), currency: "EUR" }, label: own },
            f_mov_dia: {
              value: `2025-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
              label: own,
            },
            f_mov_tipo: { value: i % 3 ? "o_01kfijo" : "o_01kvario", label: own },
          },
          { actor: "user" },
        );
      const page = fresh();
      const blocks = [];
      for (let i = 0; i < MAX_FEEDS; i++) {
        const [name, type, params] = BY_KIND;
        const flow = await made(page, [[name, type, { ...params, where: [] }]]);
        const graph = specOf("a_nada").blocks.find((b) => b.id === "b_grafica");
        blocks.push({ ...graph, id: `b_grafica${i}`, feed: { flow } });
      }
      updatePage(store(), page, { spec: { version: 1, blocks } as never }, "movil-ejemplo");
      const ask = () =>
        feedPage(store(), page, {
          device: "movil-ejemplo",
          now: Date.now(),
          trust: "personal",
          zone: host.tz,
        });
      const got = await ask();
      expect(got?.problems).toEqual([]);
      expect(got?.shown).toHaveLength(MAX_FEEDS);
      under(await measureAsync(ask, { on: "cpu" }), 60, "asked again with nothing changed");
      const again = async () => {
        // Any change of his makes them all run again.
        store().create(CAT, { f_cat_nombre: { value: "Otra", label: own } }, { actor: "user" });
        return ask();
      };
      under(await measureAsync(again, { on: "cpu" }), 1500, "all of them run");
    },
  );
});
