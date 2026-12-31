import { type FieldDef, label, type TypeDef, type Value } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { computeBlock, type DataBlock } from "@boni/views";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AnyCharts, Gone } from "./anyCharts.ts";
import { openDb } from "./db.ts";
import { normalizeSpec } from "./v1/contract.ts";
import { withFirstCharts } from "./v1/firstCharts.test-util.ts";
import { V1Service } from "./v1/service.ts";
import { V1Store } from "./v1/store.ts";
import { StoreMoney } from "./v1/storeMoney.ts";

/** D-178 · the charts of Inicio, of a page and of the widgets count any collection. Invented books and loans. */
const LABEL = label("own", "personal", [{ kind: "code", id: "test" }]);
const META = { actor: "user" as const, device: "prueba" };
const CALLER = { account: 1, device: "prueba" };
const NOW = Date.UTC(2026, 9, 19, 10);
const WHEN = { today: "2026-10-19", zone: "Europe/Madrid", now: NOW };
const BOOKS = "t_libros";
const AUTHORS = "t_autores";

let store: UserStore;
let db: ReturnType<typeof openDb>;
let v1: V1Service;
const field = (id: string, name: string, type: FieldDef["type"], more = {}): FieldDef => ({
  id: `f_${id}`,
  key: id,
  name,
  type,
  label: LABEL,
  ...more,
});
const make = (id: string, name: string, fields: FieldDef[], more: Partial<TypeDef> = {}) =>
  store.applySchema(
    {
      op: "create_type",
      type: {
        id,
        key: id.slice(2),
        name,
        titleField: fields[0]?.id as string,
        sensitivity: "personal",
        schemaVersion: 1,
        label: LABEL,
        fields,
        ...more,
      },
    },
    META,
  );
const add = (type: string, id: string, values: Record<string, unknown>) =>
  store.create(
    type,
    Object.fromEntries(
      Object.entries(values).map(([k, value]) => [k, { value: value as Value, label: LABEL }]),
    ),
    META,
    id,
  );
const service = () =>
  new V1Service({
    store: new V1Store(db, () => new AnyCharts(store, WHEN)),
    tz: "Europe/Madrid",
    writable: true,
    now: () => NOW,
    moneyOf: () => new StoreMoney(store),
    versionOf: () => String(store.version()),
    chartsOf: () => new AnyCharts(store, WHEN),
  });
const spec = (more: Record<string, unknown> = {}) =>
  normalizeSpec({
    title: "Libros por tema",
    kind: "bar",
    collection: BOOKS,
    measure: "rows",
    x: { field: "f_tema" },
    period: { kind: "all" },
    ...more,
  });
const shown = (d: { series: { points: { label: string; value: number }[] }[] }) =>
  Object.fromEntries((d.series[0]?.points ?? []).map((p) => [p.label, p.value]));

beforeEach(() => {
  store = openUserStore(":memory:");
  db = openDb(":memory:");
  v1 = service();
  make(AUTHORS, "Autores", [field("nombre", "Nombre", "text")]);
  make(BOOKS, "Libros", [
    field("titulo", "Título", "text"),
    field("tema", "Tema", "select", {
      options: ["Ensayo", "Novela"].map((name, i) => ({ id: `o_${i}`, name, label: LABEL })),
    }),
    field("autor", "Autor", "relation", { relation: { target: AUTHORS, many: false } }),
    field("paginas", "Páginas", "number"),
    field("precio", "Precio", "money"),
    field("prestado", "Prestado", "checkbox"),
    field("leido", "Leído el", "date"),
    field("comprado", "Comprado el", "date"),
    field("viejo", "Viejo", "text", { hidden: true }),
  ]);
  add(AUTHORS, "a1", { f_nombre: "Ana Ejemplo" });
  add(AUTHORS, "a2", { f_nombre: "Blas Inventado" });
  add(BOOKS, "b1", {
    f_titulo: "Uno",
    f_tema: "o_0",
    f_autor: "a1",
    f_paginas: 100,
    f_precio: { amount: 10, currency: "EUR" },
    f_prestado: true,
    f_leido: "2026-10-02",
    f_comprado: "2026-01-05",
  });
  add(BOOKS, "b2", {
    f_titulo: "Dos",
    f_tema: "o_1",
    f_autor: "a1",
    f_paginas: 250,
    f_precio: { amount: 20, currency: "EUR" },
    f_leido: "2026-09-12",
  });
  add(BOOKS, "b3", {
    f_titulo: "Tres",
    f_tema: "o_1",
    f_autor: "a2",
    f_precio: { amount: 5, currency: "USD" },
    f_leido: "2026-10-10",
  });
});
afterEach(() => {
  store.close();
  db.close();
});

describe("a chart of any collection (D-178)", () => {
  it("D-178 · counts its rows, adds a column up or averages it, by any other column, by days and with filters", () => {
    const of = (more: Record<string, unknown>) => v1.compute(CALLER, spec(more));
    expect(shown(of({}))).toEqual({ Novela: 2, Ensayo: 1 });
    expect(shown(of({ measure: "sum:f_paginas" }))).toEqual({ Novela: 250, Ensayo: 100 });
    expect(shown(of({ x: { field: "f_autor" }, measure: "avg:f_paginas" }))).toEqual({
      "Ana Ejemplo": 175,
    });
    // Money is added up in one currency, and it says how many are in another (D-86).
    expect(of({ measure: "sum:f_precio" })).toMatchObject({ total: 30, unit: "EUR", foreign: 1 });
    expect(shown(of({ x: { field: "f_prestado" } }))).toEqual({ No: 2, Sí: 1 });
    const byMonth = of({
      x: { field: "date" },
      period: { kind: "last_months", months: 2 },
      split: { field: "f_tema" },
    });
    expect(byMonth.series.map((s) => [s.name, s.points.map((p) => p.value)])).toEqual([
      ["Novela", [1, 1]],
      ["Ensayo", [0, 1]],
    ]);
    // Another of its dates, when it is said which.
    expect(
      of({ kind: "number", x: null, date: "f_comprado", period: { kind: "this_year" } }).total,
    ).toBe(1);
    const only = (field: string, op: string, ...values: unknown[]) =>
      of({ kind: "number", x: null, filters: [{ field, op, values }] }).total;
    expect(only("f_tema", "in", "o_1")).toBe(2);
    expect(only("f_autor", "not_in", "a1")).toBe(1);
    expect(only("f_titulo", "contains", "dos")).toBe(1);
    expect(only("f_prestado", "in", "true")).toBe(1);
    // One with no number is neither over it nor under it.
    expect(only("f_paginas", "lte", 200)).toBe(1);
    expect(only("date", "gte", "2026-10-01")).toBe(2);
    // No detail to go through: a point opens the rows it counts.
    expect(of({ drilldown: true })).toMatchObject({ drilldown: false, measure: "rows" });
  });

  it("D-178 · gives the same numbers as the block of a page, and a point lists the rows that add up to it", () => {
    const { types } = store.schema();
    for (const [measure, field] of [["count"], ["sum", "f_paginas"], ["avg", "f_precio"]]) {
      const block = {
        id: "b",
        type: "graph",
        collection: BOOKS,
        measure,
        groupBy: "f_tema",
        period: "all",
        shape: "bar",
        ...(field ? { field } : {}),
      } as unknown as DataBlock;
      const page = computeBlock(block, types, (t) => store.entities(t, { deep: true }), WHEN);
      const saved = v1.compute(CALLER, spec({ measure: field ? `${measure}:${field}` : "rows" }));
      expect("data" in page && [page.data.total, page.data.series[0]?.points]).toEqual([
        saved.total,
        saved.series[0]?.points,
      ]);
    }
    const { id } = v1.createChart(CALLER, spec());
    const at = (point: string | null) => v1.chartRows(CALLER, id, null, point);
    expect(
      at("o_1")
        .rows.map((r) => r.id)
        .sort(),
    ).toEqual(["b2", "b3"]);
    expect(at(null)).toMatchObject({ type: BOOKS, total: 3 });
    expect(v1.chartData(CALLER, id, null)).toMatchObject({ reads: [BOOKS], chart_id: id });
  });

  it("D-178 · an account begins with no chart; those of the money stay as they are, in one order with the new ones", () => {
    expect(v1.charts(CALLER)).toEqual([]);
    expect(v1.home(CALLER).components).toEqual([]);
    withFirstCharts(v1.store);
    const before = JSON.stringify(v1.charts(CALLER));
    const made = v1.createChart(CALLER, spec({ title: "Gasto del mes" }));
    const again = v1.createChart(CALLER, spec({ title: "Gasto del mes" }));
    expect([made.id, again.id]).toEqual(["gasto-del-mes", "gasto-del-mes-2"]);
    const ids = () => v1.charts(CALLER).map((c) => c.id);
    expect(JSON.stringify(v1.charts(CALLER).slice(0, 3))).toBe(before);
    v1.orderCharts(CALLER, ["gasto-del-mes", "eating-out"]);
    const order = [
      "gasto-del-mes",
      "eating-out",
      "spending-by-category",
      "monthly-spending",
      "gasto-del-mes-2",
    ];
    expect(ids()).toEqual(order);
    // Deleted, it goes with its widgets, and comes back to its place with them.
    const widget = v1.addWidget(CALLER, "gasto-del-mes", "large");
    const gone = v1.deleteChart(CALLER, "gasto-del-mes");
    expect([ids().includes("gasto-del-mes"), v1.store.widgets(1, "prueba")]).toEqual([false, []]);
    v1.restoreChart(CALLER, gone);
    expect([ids(), v1.store.widgets(1, "prueba")]).toEqual([order, [widget]]);
    // One becomes of the money, and the other way round, in its place.
    const money = v1.charts(CALLER)[1] as object;
    v1.updateChart(CALLER, "gasto-del-mes", normalizeSpec(money));
    v1.updateChart(CALLER, "eating-out", spec({ title: "Libros" }));
    expect(ids()).toEqual(order);
    expect(
      v1
        .charts(CALLER)
        .map((c) => c.collection ?? null)
        .slice(0, 2),
    ).toEqual([null, BOOKS]);
  });

  it("D-178 · it is kept with the user's data: a server from before finds only charts it can read", () => {
    v1.createChart(CALLER, spec());
    expect(db.prepare("SELECT count(*) AS n FROM v1_charts").get()).toEqual({ n: 0 });
    expect(
      service()
        .charts(CALLER)
        .map((c) => c.title),
    ).toEqual(["Libros por tema"]);
    // Nor does one that a later server kept, which this one cannot read, take the rest away.
    const kept = JSON.parse(store.setting("ui/charts") ?? "[]") as object[];
    store.setSetting("ui/charts", JSON.stringify([{ spec: { title: 3 }, position: 0 }, ...kept]));
    expect(v1.charts(CALLER)).toHaveLength(1);
    // Nor is it lost when the others are written.
    const { id } = v1.createChart(CALLER, spec({ title: "Otra" }));
    v1.orderCharts(CALLER, [id]);
    v1.deleteChart(CALLER, id);
    expect(JSON.parse(store.setting("ui/charts") ?? "[]")).toContainEqual({
      spec: { title: 3 },
      position: 0,
    });
  });

  it("D-178 · stopped halfway from the money to a collection, it is one chart; and its daughters' rows count", () => {
    withFirstCharts(v1.store);
    const twice = { ...spec(), id: "eating-out" };
    store.setSetting("ui/charts", JSON.stringify([{ spec: twice, position: 9 }]));
    const ids = () => v1.charts(CALLER).map((c) => c.id);
    expect(ids().filter((x) => x === "eating-out")).toHaveLength(1);
    v1.updateChart(CALLER, "eating-out", spec());
    expect([ids().length, v1.chart(CALLER, "eating-out").collection]).toEqual([3, BOOKS]);
    make("t_comics", "Cómics", [], { parent: BOOKS, titleField: "f_titulo" });
    add("t_comics", "c1", { f_titulo: "Cuatro", f_tema: "o_0" });
    expect(shown(v1.compute(CALLER, spec()))).toEqual({ Novela: 2, Ensayo: 2 });
  });

  it("D-178 · what is no longer there is said, never another chart in its place; it may still be taken off Inicio", () => {
    const { id } = v1.createChart(CALLER, spec({ measure: "sum:f_paginas" }));
    const why = () => {
      try {
        v1.chartData(CALLER, id, null);
        return null;
      } catch (e) {
        return e instanceof Gone ? e.what : e;
      }
    };
    expect(why()).toBe(null);
    store.applySchema(
      { op: "archive_field", type: BOOKS, field: "f_paginas", archived: true },
      META,
    );
    expect(why()).toBe("column");
    const saved = v1.chart(CALLER, id);
    expect(v1.updateChart(CALLER, id, { ...saved, home: false }).home).toBe(false);
    expect(() => v1.updateChart(CALLER, id, { ...saved, top: 3 })).toThrow(Gone);
    v1.updateChart(CALLER, id, spec());
    expect(why()).toBe(null);
    for (const wrong of [
      { measure: "sum:f_titulo" },
      { x: { field: "f_viejo" } },
      { x: { field: "f_precio" } },
      { split: { field: "f_nada" } },
      { date: "f_titulo" },
      { filters: [{ field: "f_tema", op: "contains", values: ["x"] }] },
      { filters: [{ field: "f_tema", op: "in", values: ["o_9"] }] },
    ])
      expect(() => v1.createChart(CALLER, spec(wrong)), JSON.stringify(wrong)).toThrow(Gone);
    expect(() => v1.createChart(CALLER, spec({ collection: "t_nada" }))).toThrow(Gone);
    expect(() => spec({ collection: "" })).toThrow("Elige una colección");
    // A collection with no day has every row, always.
    expect(() =>
      v1.compute(
        CALLER,
        spec({ collection: AUTHORS, x: { field: "f_nombre" }, period: { kind: "this_month" } }),
      ),
    ).toThrow(Gone);
  });

  it("D-178 · a device of others' too reaches the money's charts alone", () => {
    withFirstCharts(v1.store);
    const { id } = v1.createChart(CALLER, spec());
    const shared = { ...CALLER, trust: "shared" as const };
    expect(v1.charts(shared).map((c) => c.id)).not.toContain(id);
    expect(JSON.stringify(v1.home(shared))).not.toContain(id);
    expect(v1.catalog(shared)).not.toHaveProperty("any");
    for (const reach of [
      () => v1.chartData(shared, id, null),
      () => v1.compute(shared, spec()),
      () => v1.createChart(shared, spec()),
      () => v1.updateChart(shared, id, spec()),
      () => v1.deleteChart(shared, id),
      () => v1.addWidget(shared, id, "small"),
      () => v1.options(shared, `of-${BOOKS}.f_autor`),
    ])
      expect(reach).toThrow();
    // Nor by bringing back one of the money's with its id; and ordering its own leaves the others in their place.
    const [money] = v1.charts(shared);
    expect(() =>
      v1.restoreChart(shared, {
        chart: { ...(money as NonNullable<typeof money>), id },
        position: 0,
        widgets: [],
      }),
    ).toThrow();
    v1.orderCharts(CALLER, ["monthly-spending", id, "eating-out", "spending-by-category"]);
    v1.orderCharts(shared, ["eating-out", "monthly-spending"]);
    expect(v1.charts(CALLER).map((c) => c.id)).toEqual([
      "eating-out",
      id,
      "monthly-spending",
      "spending-by-category",
    ]);
    expect(v1.charts(CALLER).map((c) => c.id)).toContain(id);
  });

  it("D-178 · the records a filter may name, by their titles; and which is the money's", () => {
    expect(v1.options(CALLER, `of-${BOOKS}.f_autor`).map((o) => [o.value, o.label])).toEqual([
      ["a1", "Ana Ejemplo"],
      ["a2", "Blas Inventado"],
    ]);
    for (const no of [`of-${BOOKS}.f_tema`, `of-${BOOKS}.f_viejo`, "of-t_nada.f_autor", "of-"])
      expect(() => v1.options(CALLER, no)).toThrow();
    expect(v1.catalog(CALLER)).toMatchObject({ any: true, money: null });
  });

  it("D-178, A-63 · what a chart counts changing is told to who listens, and nothing else of the collections is", () => {
    const heard: string[] = [];
    v1.subscribe(1, (what) => heard.push(what));
    const says = (change: () => void) => {
      heard.length = 0;
      change();
      v1.checkData();
      v1.checkData();
      return heard.filter((x) => x === "data");
    };
    expect(says(() => add(BOOKS, "b4", { f_titulo: "Cuatro" }))).toEqual([]);
    v1.createChart(CALLER, spec({ x: { field: "f_autor" } }));
    expect(says(() => add(BOOKS, "b5", { f_titulo: "Cinco" }))).toEqual(["data"]);
    // An author by another name is another label.
    expect(says(() => add(AUTHORS, "a3", { f_nombre: "Clara" }))).toEqual(["data"]);
    make("t_otra", "Otra", [field("que", "Qué", "text")]);
    v1.checkData();
    expect(says(() => add("t_otra", "x1", { f_que: "Algo" }))).toEqual([]);
  });
});
