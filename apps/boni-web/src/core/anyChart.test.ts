// (test) The editor's chart of any collection (D-178): what its columns let it show, and how it stays whole as it changes.

import type { TypeDef } from "@boni/entities";
import { type CollectionChart, chartGone, checkCollectionChart } from "@boni/views";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import type { DataType } from "./agent.ts";
import { catalogOf, dayColumn, hasPeriods } from "./anyChart.ts";
import { ApiError } from "./api.ts";
import {
  edited,
  editingOf,
  madeOf,
  newOfAny,
  newSpec,
  normalize,
  opLabel,
} from "./chartBuilder.ts";
import { goodNews } from "./chartMath.ts";
import { chartProblems } from "./chartProblems.ts";
import { ChartRepository } from "./charts.ts";
import type { ChartCatalog, ChartSpec } from "./contract.ts";
import { MemoryStore } from "./storage.ts";

const t = translator("es");
const item = (id: string) => ({ id, label: id });
const KINDS = ["bar", "stacked_bar", "hbar", "line", "area", "donut", "number", "table"];
const base: ChartCatalog = {
  fields: [{ id: "group", label: "Grupo", kind: "set", ops: ["in"] }],
  kinds: KINDS.map(item),
  measures: [item("spending")],
  granularities: [item("day"), item("month")],
  periods: [item("this_month"), item("all")],
  compares: [item("none"), item("previous_period")],
  any: true,
  money: null,
};
const type = (id: string, fields: DataType["fields"], more: Partial<DataType> = {}) =>
  ({ id, name: id, titleField: fields[0]?.id, fields, rowUi: { views: [] }, ...more }) as DataType;
const plants = type(
  "t_plantas",
  [
    { id: "nombre", name: "Nombre", type: "text" },
    { id: "comprada", name: "Comprada", type: "date" },
    { id: "regada", name: "Regada", type: "datetime" },
    { id: "alto", name: "Alto", type: "number" },
    { id: "rato", name: "Rato", type: "duration" },
    { id: "sitio", name: "Sitio", type: "select", options: [{ id: "o1", name: "Balcón" }] },
    { id: "viva", name: "Viva", type: "checkbox" },
    { id: "de", name: "De", type: "relation", relation: { target: "t_x", many: false } },
    { id: "foto", name: "Foto", type: "file" },
  ],
  { roles: { date: "regada" } },
);
const names = type("t_nombres", [{ id: "nombre", name: "Nombre", type: "text" }]);
const types = [plants, names, type("t_sys_x", [], { system: true })];
const cat = (collection: string | null, date?: string) =>
  catalogOf(t, base, types, { collection, date }) as ChartCatalog;

describe("a chart of any collection (D-178)", () => {
  it("offers the collection's own columns, by what each is", () => {
    const c = cat(plants.id);
    expect(c.fields.map((f) => [f.id, f.label, f.kind])).toEqual([
      ["date", "Regada", "time"],
      ["nombre", "Nombre", "text"],
      ["alto", "Alto", "number"],
      ["rato", "Rato", "number"],
      ["sitio", "Sitio", "set"],
      ["viva", "Viva", "set"],
      ["de", "De", "multi"],
    ]);
    expect(c.measures.map((m) => m.label)).toEqual([
      "Cuántas filas",
      "Suma de Alto",
      "Suma de Rato",
      "Media de Alto",
      "Media de Rato",
    ]);
    expect(c.fields.find((f) => f.id === "sitio")?.inline).toEqual([
      { value: "o1", label: "Balcón" },
    ]);
    expect(c.fields.find((f) => f.id === "de")?.source).toBe("of-t_plantas.de");
    expect(cat(plants.id, "comprada").fields[0]?.label).toBe("Comprada");
    expect(dayColumn(plants, "ya_no")).toBeUndefined();
  });

  it("with no day there is no period; with none chosen, or gone, nothing to show; the money as the server says", () => {
    const c = cat(names.id);
    expect(c.fields.map((f) => f.id)).toEqual(["nombre"]);
    expect(c.periods.map((p) => p.id)).toEqual(["all"]);
    expect(c.compares.map((p) => p.id)).toEqual(["none"]);
    for (const id of ["", "t_ninguna", "t_sys_x"]) expect(cat(id).measures).toEqual([]);
    expect(cat(null)).toBe(base);
    expect(catalogOf(t, base, null, { collection: plants.id })).toBeNull();
    // Not chosen yet, it does not wait for them.
    expect(catalogOf(t, base, null, { collection: "" })?.measures).toEqual([]);
  });

  it("starts by asking which, and says nothing else meanwhile", () => {
    const s = normalize(newOfAny("Nueva"), cat(""));
    expect(chartProblems(t, s)).toEqual({ collection: "Elige una colección" });
    expect(chartProblems(t, madeOf(s, plants.id, cat(plants.id)))).toEqual({});
  });

  it("whatever is chosen, in any order, is a chart the server draws", () => {
    let seed = 7;
    const pick = <V>(of: readonly V[]): V => {
      seed = (seed * 48271) % 2147483647;
      return of[seed % of.length] as V;
    };
    const defs = Object.fromEntries(types.map((x) => [x.id, x as unknown as TypeDef]));
    for (const def of [plants, names]) {
      const c = cat(def.id);
      const groups = c.fields.filter((f) => f.can_group !== false).map((f) => f.id);
      let e = editingOf(madeOf(newOfAny("Una"), def.id, c));
      for (let i = 0; i < 400; i++) {
        const dim = () => ({ field: pick(groups), granularity: pick([null, "month"]) });
        const change = pick<(s: ChartSpec) => ChartSpec>([
          (s) => ({ ...s, kind: pick(KINDS) }),
          (s) => ({ ...s, x: dim() }),
          (s) => ({ ...s, split: pick([null, dim()]) }),
          (s) => ({ ...s, measure: pick(c.measures).id }),
          (s) => ({ ...s, compare: pick(c.compares).id }),
          (s) => ({ ...s, period: { kind: pick(c.periods).id } }),
          (s) => ({ ...s, top: pick([null, 5]) }),
        ]);
        e = edited(e, change, c);
        const spec = e.spec as unknown as CollectionChart;
        // One text alone cannot be stacked over itself: only that is left for the server to say.
        if (def === names && e.spec.kind === "stacked_bar") continue;
        expect(chartGone(spec, defs), JSON.stringify(spec)).toBeNull();
        expect(() => checkCollectionChart(spec, defs[def.id] as TypeDef)).not.toThrow();
      }
    }
  });

  it("another collection keeps its looks and nothing that named a column", () => {
    const was: ChartSpec = {
      ...newSpec("Mía"),
      id: "c1",
      kind: "hbar",
      x: { field: "category" },
      filters: [{ field: "merchant", op: "contains", values: ["x"] }],
      color: "#60a5fa",
      home: false,
    };
    const s = madeOf(was, plants.id, cat(plants.id));
    expect(s).toMatchObject({
      id: "c1",
      title: "Mía",
      kind: "hbar",
      color: "#60a5fa",
      home: false,
    });
    expect(s).toMatchObject({ measure: "rows", x: { field: "sitio" }, filters: [] });
    expect(madeOf(s, null, base)).toMatchObject({ collection: null, measure: "spending" });
    // What was hidden by a number was of the other collection: it does not come back.
    const number = editingOf(madeOf({ ...was, kind: "number" }, plants.id, cat(plants.id)));
    const bars = edited(number, (x) => ({ ...x, kind: "bar" }), cat(plants.id));
    expect(bars.spec.x).toEqual({ field: "date", granularity: "month" });
  });

  it("a day that went stays named, whatever else changes: back, the chart is as it was", () => {
    const was = {
      ...madeOf(newOfAny("Por mes"), plants.id, cat(plants.id)),
      compare: "previous_period",
    };
    const none = { ...plants, fields: plants.fields.filter((f) => !f.type.startsWith("date")) };
    const without = catalogOf(t, base, [none], was) as ChartCatalog;
    expect(without.periods.map((p) => p.id)).toEqual(["all"]);
    expect(normalize({ ...was, home: false }, without)).toEqual({ ...was, home: false });
    expect(edited(editingOf(was), (s) => ({ ...s, title: "Otra" }), without).spec).toEqual({
      ...was,
      title: "Otra",
    });
    // The one it names gone and another there: it keeps its periods, and which day counts is chosen again.
    const named = { ...was, date: "comprada" };
    const other = { ...plants, fields: plants.fields.filter((f) => f.id !== "comprada") };
    const left = catalogOf(t, base, [other], named) as ChartCatalog;
    expect(left.fields[0]).toMatchObject({ id: "date", label: "Ya no está" });
    expect(left.periods).toEqual(base.periods);
    expect(normalize(named, left)).toEqual(named);
  });

  it("its periods are offered only with a day; not known yet, by what it says itself", () => {
    const of = (id: string, kind: string) => ({ collection: id, period: { kind } });
    expect(hasPeriods({ collection: null, period: { kind: "all" } }, null)).toBe(true);
    expect(hasPeriods(of(names.id, "all"), cat(names.id))).toBe(false);
    expect(hasPeriods(of(plants.id, "all"), cat(plants.id))).toBe(true);
    expect(hasPeriods(of(plants.id, "this_month"), null)).toBe(true);
    expect(hasPeriods(of(plants.id, "all"), null)).toBeNull();
  });

  it("a number is more or less than, whatever its column; a change is good or bad news only in the money", () => {
    expect(opLabel(t, "alto", "gte", "number")).toBe("mayor o igual que");
    expect(opLabel(t, "date", "gte", "time")).toBe("desde");
    const news = (measure: string) => goodNews({ measure, delta_pct: 10 });
    expect(["spending", "income", "count", "rows", "sum:alto"].map(news)).toEqual([
      false,
      true,
      null,
      null,
      null,
    ]);
  });

  it("with its collection or a column gone, its last numbers are not shown as today's", async () => {
    const store = new MemoryStore();
    let code = "";
    const api = {
      chartData: async () => {
        if (code) throw new ApiError(422, code, "ya no");
        return { kind: "number", total: 3, version: 1 };
      },
    };
    const repo = new ChartRepository(() => api as never, store);
    expect((await repo.load("c", null, 1)).data?.total).toBe(3);
    for (code of ["column_gone", "collection_gone"]) {
      expect(await repo.load("c", null, 2)).toMatchObject({ data: null, error: code });
      expect(await repo.newer("c", null, 1)).toMatchObject({ data: null, error: code });
      expect(await repo.cached("c")).toBeNull();
      expect(repo.behind).toBe(false);
    }
  });
});
