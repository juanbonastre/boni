// What F17's third part adds to the engine and to validation (docs/automatizaciones.md §5.11: AU-134, AU-135, AU-138,
// AU-139): a trigger's field that takes a row, «Abrir página», and what of an automation a block may be fed from. A page kept
// in memory stands for the server's; samples are invented.
import { describe, expect, it } from "vitest";
import { cite, collection, ids, sketch } from "./automation.test-util.ts";
import { CATALOGUE, pageStep, ROW_FIELD } from "./catalogue.ts";
import { type RunDeps, run } from "./engine.ts";
import { ACTION, type Automation } from "./format.ts";
import { PAGE_ACTS, pageActsOf } from "./pageActs.ts";
import { PAGE_READ_TYPE, PAGE_SET_TYPE } from "./pageControls.ts";
import { fedContent, onlyReads, rowsAtEnd } from "./pageFeed.ts";
import { PAGE_OPEN_TYPE } from "./pageOpen.ts";
import { PAGE_CATEGORY, PAGE_SHOW_TYPE, type PagesPort } from "./pageShow.ts";
import { clock, deps, OWN, store } from "./run.test-util.ts";
import { validate } from "./validate.ts";

const PAGE = "e_pagina";
const next = ids(250);
const moves = collection(next, ["select", "number", "text"]);
const [kind, amount, shop] = moves.fields.map((f) => f.key) as [string, string, string];
const ROWS = [
  { [kind]: "o_casa", [amount]: 12, [shop]: "Mercado" },
  { [kind]: "o_ocio", [amount]: 30, [shop]: "Cine" },
];

type Made = [name: string, type: string, params: Record<string, unknown>];
/** «Inicio», with these fields, and the steps one after another; `more` draws the arrows itself. */
function flow(fields: Record<string, unknown>[], steps: Made[], more?: (s: Sketched) => void) {
  const s = sketch(251).step("Inicio", "manual", { fields } as never);
  let before = "Inicio";
  for (const [name, type, params] of steps) {
    s.step(name, type, params as never);
    if (!more) s.arrow(before, name);
    before = name;
  }
  more?.(s);
  return { automation: s.build(), id: (name: string) => s.id(name) };
}
type Sketched = ReturnType<typeof sketch>;
/** The page is there for the first `times` it is asked about: validation, then each step. */
const port = (times = Number.POSITIVE_INFINITY): PagesPort => ({
  blocks: (p) => (p === PAGE && times-- > 0 ? [] : undefined),
  show: () => true,
});
const go = (a: Automation, json = {}, over: Partial<RunDeps> = {}, test = false) =>
  run(
    { automation: a, trigger: a.steps[0]?.id as string, fields: { json, label: OWN }, test },
    deps({
      collections: store([moves], { [moves.key]: ROWS }, ids(252)),
      clock: clock(),
      pages: port(),
      ...over,
    }),
  );
const codes = (a: Automation) =>
  validate(a, {
    collection: (k) => (k === moves.key ? moves : undefined),
    pages: (p) => (p === PAGE ? [] : undefined),
  }).map((p) => `${p.code}${p.param ? `:${p.param}` : ""}`);
const find = (where: unknown[] = []): Made => [
  "Buscar",
  "collection",
  { collection: moves.key, [ACTION]: "find", limit: 50, where },
];
const open: Made = ["Abrir", PAGE_OPEN_TYPE, { page: PAGE }];
const nothingNamed = { collectionNamed: () => undefined };

describe("a trigger's field that takes a row (F17)", () => {
  const field = (over: object = {}) => ({ key: "gasto", name: "Gasto", type: ROW_FIELD, ...over });

  it("AU-138 · it says of which collection, one that is there; what is left of it in a field of another type says nothing", () => {
    expect(codes(flow([field({ collection: moves.key })], []).automation)).toEqual([]);
    expect(codes(flow([field()], []).automation)).toEqual(["param.required:fields.0.collection"]);
    expect(codes(flow([field({ collection: "nada" })], []).automation)).toEqual([
      "collection.unknown:fields.0.collection",
    ]);
    expect(codes(flow([field({ type: "text", collection: "nada" })], []).automation)).toEqual([]);
  });

  it("AU-138 · it gives the row's id, which «Leer una fila» reads; anything else is refused before running", async () => {
    const read: Made = [
      "Leer",
      "collection",
      { collection: moves.key, [ACTION]: "get", row: cite("$('Inicio').first().gasto") },
    ];
    const { automation, id } = flow([field({ collection: moves.key })], [read]);
    const collections = store([moves], { [moves.key]: ROWS }, ids(252));
    const all = await go(flow([], [find()]).automation, {}, { collections });
    const second = Object.values(all.steps)
      .flatMap((s) => s.out.main ?? [])
      .find((r) => r.json[shop] === "Cine")?.origin?.id;
    expect(second).toBeTruthy();
    const e = await go(automation, { gasto: second }, { collections });
    expect(e.steps[id("Leer")]?.out.main?.map((r) => r.json[shop])).toEqual(["Cine"]);
    await expect(go(automation, { gasto: 3 })).rejects.toThrow(/not of type row/);
  });
});

describe("«Abrir página» (F17)", () => {
  it("AU-134 · it says the page, which is fixed and there; the rows pass on; a test only says which it would", async () => {
    const { automation, id } = flow([], [find(), open]);
    expect(codes(automation)).toEqual([]);
    expect(codes(flow([], [["Abrir", PAGE_OPEN_TYPE, { page: "e_otra" }]]).automation)).toEqual([
      "page.unknown:page",
    ]);
    expect(codes(flow([], [["Abrir", PAGE_OPEN_TYPE, { page: cite("1") }]]).automation)).toEqual([
      "param.shape:page",
    ]);
    const e = await go(automation);
    expect(e.steps[id("Abrir")]).toMatchObject({
      state: "done",
      pageOpen: { page: PAGE, open: true },
    });
    expect(e.steps[id("Abrir")]?.out.main).toHaveLength(2);
    const t = await go(automation, {}, {}, true);
    expect(t.steps[id("Abrir")]?.pageOpen).toEqual({ page: PAGE, open: false });
  });

  it("AU-134 · a page that goes meanwhile fails the step, and with no row nothing opens", async () => {
    const gone = await go(flow([], [open]).automation, {}, { pages: port(1) });
    expect(gone.error?.people?.code).toBe("values.noPage");
    const { automation, id } = flow([], [find([{ field: shop, op: "is", value: "Nada" }]), open]);
    expect((await go(automation)).steps[id("Abrir")]?.pageOpen).toBeUndefined();
  });
});

describe("what a block may take its data from (F17)", () => {
  it("AU-135 · only one that reads: none that writes, uses the AI, tells, or acts on a page; a step that is off does nothing", () => {
    const feeds = (...steps: Made[]) => onlyReads(flow([], steps).automation, nothingNamed);
    expect(feeds(find())).toBe(true);
    expect(feeds(["Leer", PAGE_READ_TYPE, { page: PAGE }], find())).toBe(true);
    for (const step of [
      ["Crear", "collection", { collection: moves.key, [ACTION]: "create", permission: "ask" }],
      ["Agente", "agent", {}],
      ["Avisar", "notify", { text: "Hola" }],
      ["Web", "web", {}],
      ["Preguntar", "ask", {}],
      ["Mostrar", PAGE_SHOW_TYPE, { page: PAGE, block: "b", as: "table" }],
      ["Poner", PAGE_SET_TYPE, { page: PAGE, control: "b", value: "x" }],
      open,
    ] as Made[])
      expect(feeds(find(), step), step[0]).toBe(false);
    const { automation } = flow([], [find(), open]);
    const steps = automation.steps.map((s) =>
      s.type === PAGE_OPEN_TYPE ? { ...s, settings: { off: true } } : s,
    );
    expect(onlyReads({ steps }, nothingNamed)).toBe(true);
  });

  it("AU-135 · it draws the rows the run ends with, by the branch that got some; none of a step before the end", async () => {
    const { automation } = flow(
      [],
      [
        find(),
        ["Hay", "if", { where: [{ field: amount, op: "gt", value: 20 }] }],
        ["Caros", "limit", { count: 5 }],
        ["Baratos", "limit", { count: 5 }],
      ],
      (s) =>
        s
          .arrow("Inicio", "Buscar")
          .arrow("Buscar", "Hay")
          .arrow("Hay", "Caros", "yes")
          .arrow("Hay", "Baratos", "no"),
    );
    const e = await go(automation, {}, {}, true);
    // Both got rows: the last of the run's order.
    expect(rowsAtEnd(automation, e).map((r) => r.json[shop])).toEqual(["Mercado"]);
    const none = flow([], [find([{ field: shop, op: "is", value: "Nada" }])]).automation;
    expect(rowsAtEnd(none, await go(none, {}, {}, true))).toEqual([]);
  });

  it("AU-135 · a chart takes the first text and the first number, and a number the first; with no row, nothing", async () => {
    const { automation } = flow([], [find()]);
    const rows = rowsAtEnd(automation, await go(automation, {}, {}, true));
    expect(fedContent("number", rows, OWN).content).toMatchObject({ as: "number", value: 12 });
    expect(fedContent("table", rows, OWN).content).toMatchObject({ as: "table" });
    expect(fedContent("chart", rows, OWN).content).toMatchObject({
      points: [{ value: 12 }, { value: 30 }],
    });
    expect(fedContent("chart", [], OWN).content).toEqual({ as: "chart", points: [] });
  });
});

describe("the one list of what acts on a page (F17)", () => {
  it("AU-139 · every step of «Actuar en una página» is in it, with where it acts; one that is off or says no page is not", () => {
    const steps = [PAGE_SHOW_TYPE, PAGE_READ_TYPE, PAGE_SET_TYPE, PAGE_OPEN_TYPE];
    // One added to the catalogue without its line here would act on a page the map and the panels know nothing of.
    expect(Object.keys(PAGE_ACTS).sort()).toEqual([...steps].sort());
    for (const type of steps) expect(pageStep(type)?.category).toBe(PAGE_CATEGORY);
    expect(CATALOGUE.some((s) => s.category === PAGE_CATEGORY)).toBe(false);
    for (const [type, act] of Object.entries(PAGE_ACTS)) {
      const params = pageStep(type)?.actions[0]?.params ?? [];
      const picker = (key: string | null, of: string[]) =>
        key === null ||
        params.some((p) => p.key === key && p.control === "picker" && of.includes(p.of));
      expect(picker(act.page, ["page"]) && picker(act.block, ["block", "control"]), type).toBe(
        true,
      );
    }
    const { automation, id } = flow(
      [],
      [
        ["Poner", PAGE_SET_TYPE, { page: PAGE, control: "b_mes" }],
        open,
        ["Otra", PAGE_OPEN_TYPE, {}],
      ],
    );
    expect(pageActsOf(automation)).toEqual([
      { does: "sets", step: id("Poner"), page: PAGE, block: "b_mes" },
      { does: "opens", step: id("Abrir"), page: PAGE },
    ]);
  });
});
