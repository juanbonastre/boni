import { type Entity, label, type TypeDef } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { blockDateField, blockRows, computeBlock } from "./blockData.ts";
import { type ChartSpec, computeChart } from "./chart.ts";
import { entityProfile } from "./entities.ts";
import type { DataBlock } from "./page.ts";
import { SYS } from "./templates.ts";

/**
 * What «Desde siempre» counts (task 213): every row of the collection, those later than this month, those of long ago
 * and those without a date too. Over time, where a row without a date has no place, how many they are is said.
 */
const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
const TAREA: TypeDef = {
  id: "t_01m6tarea",
  key: "tarea",
  name: "Tareas",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: own },
    { id: "f_fecha", key: "fecha", name: "Fecha", type: "date", label: own },
    {
      id: "f_estado",
      key: "estado",
      name: "Estado",
      type: "select",
      label: own,
      options: ["Pendiente", "Hecha"].map((name, i) => ({ id: `o_${i}`, name, label: own })),
    },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: own,
};
const rowsOn = (...days: (string | null)[]): Entity[] =>
  days.map((d, i) => ({
    id: `e_${i}`,
    type: TAREA.id,
    values: { f_titulo: `Tarea ${i}`, f_fecha: d, f_estado: `o_${i % 2}` },
    created: 0,
    updated: 0,
    version: 1,
  }));
const o = { today: "2026-12-22", zone: "Europe/Madrid" };
const block = (more: object) =>
  ({ id: "b", collection: TAREA.id, measure: "count", period: "all", ...more }) as DataBlock;
const counted = (b: DataBlock, rows: Entity[]) => {
  const r = computeBlock(b, { [TAREA.id]: TAREA }, () => rows, o);
  if (!("data" in r)) throw new Error(JSON.stringify(r));
  return r.data;
};
const listed = (b: DataBlock, rows: Entity[], drill?: string) => {
  const r = blockRows(b, { [TAREA.id]: TAREA }, () => rows, { ...o, ...(drill ? { drill } : {}) });
  if (!("rows" in r)) throw new Error(JSON.stringify(r));
  return r.rows.map((e) => e.id);
};
const drawn = (d: ReturnType<typeof counted>) =>
  (d.series[0]?.points ?? []).filter((p) => p.value).map((p) => [p.key, p.value]);

const ROWS = rowsOn("1985-06-01", "2026-11-30", "2026-12-24", "2027-02-10", null, null);
const month = block({ type: "graph", shape: "bar", groupBy: "@month" });

it("problem 112 · the amount of a collection of money is euros, kept as a number too; any other number is not", () => {
  const n = { id: "f_n", key: "n", name: "Importe", type: "number", label: own } as const;
  const sum = (def: TypeDef) => {
    const b = block({ type: "number", measure: "sum", field: "f_n" });
    const r = computeBlock(b, { [def.id]: def }, () => rowsOn("2026-12-01"), o);
    return "data" in r ? r.data.unit : r;
  };
  const def: TypeDef = { ...TAREA, fields: [...TAREA.fields, n] };
  expect(sum({ ...def, roles: { date: "f_fecha", amount: "f_n" } })).toBe("EUR");
  expect(sum(def)).toBe("");
});

describe("task 277 · a page's number is in the currency its rows are in", () => {
  const cost = { id: "f_c", key: "c", name: "Coste", type: "money", label: own } as const;
  const def: TypeDef = { ...TAREA, fields: [...TAREA.fields, cost] };
  const pay = (...of: [string | null, number, string][]) =>
    rowsOn(...of.map(([d]) => d)).map((e, i) => ({
      ...e,
      values: { ...e.values, f_c: { amount: of[i]?.[1] ?? 0, currency: of[i]?.[2] ?? "" } },
    }));
  const says = (rows: Entity[], more: object = {}, of: TypeDef = def, field = "f_c") => {
    const b = block({ type: "number", measure: "sum", field, ...more });
    const r = computeBlock(b, { [of.id]: of }, () => rows, o);
    const list = blockRows(b, { [of.id]: of }, () => rows, o);
    if (!("data" in r) || !("rows" in list)) throw new Error(JSON.stringify(r));
    return [r.data.total, r.data.unit, r.data.foreign ?? 0, list.rows.length];
  };

  it("all in one, it is that one; mixed, the one most are in, and how many are left out is said", () => {
    expect(says(pay([null, 10, "USD"], [null, 5, "USD"]))).toEqual([15, "USD", 0, 2]);
    expect(says(pay([null, 10, "USD"], [null, 5, "EUR"], [null, 7, "EUR"]))).toEqual([
      12,
      "EUR",
      1,
      2,
    ]);
    expect(says(pay([null, 10, "USD"], [null, 5, "EUR"]))).toEqual([5, "EUR", 1, 1]);
    expect(says([])).toEqual([0, "EUR", 0, 0]);
    // Counting them, each one counts.
    expect(
      says(pay([null, 10, "USD"], [null, 5, "EUR"]), { measure: "count", field: undefined }),
    ).toEqual([2, "", 0, 2]);
  });

  it("a filter chooses among its own rows, and a period does not change it", () => {
    const rows = pay(["2026-12-01", 10, "USD"], ["2026-11-01", 5, "EUR"], ["2026-11-02", 5, "EUR"]);
    expect(says(rows, { filterField: "f_estado", filterValue: "o_1" })).toEqual([5, "EUR", 0, 1]);
    expect(says([rows[0] as Entity], { period: "month" })).toEqual([10, "USD", 0, 1]);
    expect(says(rows, { period: "month" })).toEqual([0, "EUR", 1, 0]);
  });

  it("an amount kept as a number is in what its record's currency column says", () => {
    const f = (id: string, type: "number" | "text") => ({ id, key: id.slice(2), name: id, type });
    const book: TypeDef = {
      ...TAREA,
      roles: { date: "f_fecha", amount: "f_amount" },
      fields: [
        ...TAREA.fields,
        { ...f("f_amount", "number"), label: own },
        { ...f("f_currency", "text"), name: "Moneda", label: own },
      ],
    };
    const rows = rowsOn(null, null, null).map((e, i) => ({
      ...e,
      values: { ...e.values, f_amount: 10, ...(i ? { f_currency: ["", "eur", "JPY"][i] } : {}) },
    })) as Entity[];
    expect(says(rows, {}, book, "f_amount")).toEqual([20, "EUR", 1, 2]);
    expect(says(rows.slice(2), {}, book, "f_amount")).toEqual([10, "JPY", 0, 1]);
  });
});

it("task 277 · a ring of values under zero goes by their size, and «Resto» gathers its smallest", () => {
  const n = { id: "f_n", key: "n", name: "Importe", type: "number", label: own } as const;
  const options = Array.from({ length: 8 }, (_, i) => ({
    id: `o_${i}`,
    name: `Opción ${i}`,
    label: own,
  }));
  const def: TypeDef = {
    ...TAREA,
    fields: [
      ...TAREA.fields.map((f) => (f.id === "f_estado" ? ({ ...f, options } as typeof f) : f)),
      n,
    ],
  };
  const valued = (of: number[]) =>
    rowsOn(...of.map(() => null)).map((e, i) => ({
      ...e,
      values: { ...e.values, f_estado: `o_${i}`, f_n: of[i] as number },
    }));
  const drawn = (shape: "donut" | "hbar", of: number[]) => {
    const rows = valued(of);
    const b = block({
      type: "graph",
      shape,
      groupBy: "f_estado",
      measure: "sum",
      field: "f_n",
    });
    const r = computeBlock(b, { [def.id]: def }, () => rows, o);
    return "data" in r ? r.data.series[0]?.points.map((p) => p.value) : r;
  };
  const ring = (of: number[]) => drawn("donut", of);
  expect(ring([-1, -80, -3, -70, -50, -2, -60, -40])).toEqual([-80, -70, -60, -50, -40, -6]);
  expect(ring([1, 80, 3, 70, 50, 2, 60, 40])).toEqual([80, 70, 60, 50, 40, 6]);
  // Bars too, the largest first (task 285); some over zero and some under, from the highest to the lowest, as ever.
  expect(drawn("hbar", [-1, -80, -3])).toEqual([-80, -3, -1]);
  expect(drawn("hbar", [-1, 80, -3])).toEqual([80, -1, -3]);
  const top = (sort?: "value_asc") =>
    computeChart(
      entityProfile(def, { dateField: "", zone: "Europe/Madrid" }),
      {
        title: "Importe",
        kind: "hbar",
        measure: "sum:f_n",
        x: { field: "f_estado" },
        period: { kind: "all" },
        top: 2,
        ...(sort ? { sort } : {}),
      } as ChartSpec,
      valued([-1, -80, -3, -50]),
      { today: o.today, monthsWithData: new Set() },
    ).series[0]?.points.map((p) => p.value);
  expect([top(), top("value_asc")]).toEqual([
    [-80, -50, -4],
    [-80, -50, -4],
  ]);
});

it("problem 343 · a box ticked or not groups as «Sí» and «No» in the app's language; one never ticked is «No»", () => {
  const done = {
    id: "f_hecha",
    key: "hecha",
    name: "Hecha",
    type: "checkbox",
    label: own,
  } as const;
  const def: TypeDef = { ...TAREA, fields: [...TAREA.fields, done] };
  const rows = rowsOn(null, null, null).map((e, i) => ({
    ...e,
    values: { ...e.values, ...(i ? { f_hecha: i === 1 } : {}) },
  }));
  const b = block({ type: "bars", groupBy: "f_hecha" });
  const said = (lang?: "en") => {
    const r = computeBlock(b, { [def.id]: def }, () => rows, { ...o, ...(lang ? { lang } : {}) });
    return "data" in r ? r.data.series[0]?.points.map((p) => [p.key, p.label, p.value]) : r;
  };
  expect(said()).toEqual([
    ["false", "No", 2],
    ["true", "Sí", 1],
  ]);
  expect(said("en")).toEqual([
    ["false", "No", 2],
    ["true", "Yes", 1],
  ]);
  const listed = blockRows(b, { [def.id]: def }, () => rows, { ...o, drill: "false" });
  expect("rows" in listed && listed.rows.map((e) => e.id)).toEqual(["e_0", "e_2"]);
});

it("problem 406 · a time added up or averaged says it is in minutes", () => {
  const time = { id: "f_t", key: "t", name: "Estimación", type: "duration", label: own } as const;
  const def: TypeDef = { ...TAREA, fields: [...TAREA.fields, time] };
  const rows = rowsOn(null, null).map((e) => ({ ...e, values: { ...e.values, f_t: 1080 } }));
  const sum = (measure: string) => {
    const b = block({ type: "bars", groupBy: "f_estado", measure, field: "f_t" });
    const r = computeBlock(b, { [def.id]: def }, () => rows, o);
    return "data" in r ? [r.data.total, r.data.unit] : r;
  };
  expect(sum("sum")).toEqual([2160, "min"]);
  expect(sum("avg")).toEqual([1080, "min"]);
});

it("problem 407 · «Este mes» counts the days to come, and does not say «hasta hoy»", () => {
  const b = block({ type: "graph", shape: "bar", groupBy: "@day", period: "month" });
  const d = counted(b, rowsOn("2026-12-01", "2026-12-22", "2026-12-31"));
  expect(d).toMatchObject({ total: 3, subtitle: "diciembre 2026" });
  expect(d.series[0]?.points).toHaveLength(31);
  expect(drawn(d).map(([k]) => k)).toEqual(["2026-12-01", "2026-12-22", "2026-12-31"]);
});

describe("«Desde siempre» (task 213)", () => {
  it("counts every row in a number and in a bar list; another period, only its own", () => {
    expect(counted(block({ type: "number" }), ROWS).total).toBe(6);
    const bars = counted(block({ type: "bars", groupBy: "f_estado" }), ROWS);
    expect(drawn(bars)).toEqual([
      ["o_0", 3],
      ["o_1", 3],
    ]);
    // Nothing is left out, so there is nothing to say.
    expect(bars.undated).toBeUndefined();
    expect(counted(block({ type: "number", period: "month" }), ROWS).total).toBe(1);
    expect(counted(block({ type: "number", period: "year" }), ROWS).total).toBe(2);
    expect(listed(block({ type: "number" }), ROWS)).toHaveLength(6);
  });

  it("over time goes from the first row to the last, and says how many have no date", () => {
    const d = counted(month, ROWS);
    expect(drawn(d)).toEqual([
      ["1985-06", 1],
      ["2026-11", 1],
      ["2026-12", 1],
      ["2027-02", 1],
    ]);
    expect(d.series[0]?.points.at(-1)?.key).toBe("2027-02");
    expect(d).toMatchObject({ total: 6, undated: 2, subtitle: "Desde siempre - 2 sin fecha" });
    expect(listed(month, ROWS)).toHaveLength(6);
    expect(listed(month, ROWS, "2027-02")).toEqual(["e_3"]);
    // With every row dated, nothing is said; the axis still reaches this month.
    const past = counted(month, rowsOn("2026-10-01"));
    expect(past.undated).toBeUndefined();
    expect(past.series[0]?.points.map((p) => p.key)).toEqual(["2026-10", "2026-11", "2026-12"]);
    // None dated: the total and how many, and an axis with nothing on it.
    const none = counted(month, rowsOn(null, null));
    expect(none).toMatchObject({ total: 2, undated: 2 });
    expect(drawn(none)).toEqual([]);
  });

  it("a mistyped year keeps its row on the axis, without a point per day of the centuries between", () => {
    const rows = rowsOn("0002-03-04", "0202-12-31", "2026-12-01", "9999-12-31");
    const day = block({ type: "graph", shape: "bar", groupBy: "@day" });
    for (const [groupBy, keys] of [
      ["@day", ["0002-03-04", "0202-12-31", "2026-12-01", "9999-12-31"]],
      ["@month", ["0002-03", "0202-12", "2026-12", "9999-12"]],
    ] as const) {
      const d = counted(block({ type: "graph", shape: "bar", groupBy }), rows);
      expect(drawn(d)).toEqual(keys.map((k) => [k, 1]));
      expect(d.series[0]?.points.length).toBeLessThan(2000);
    }
    expect(counted(block({ type: "graph", shape: "bar", groupBy: "@week" }), rows).total).toBe(4);
    expect(listed(day, rows, "0202-12-31")).toEqual(["e_1"]);
  });

  it("goes by the first date field the panel can show", () => {
    const [title, fecha, estado] = TAREA.fields as [never, TypeDef["fields"][0], never];
    const fields = [title, { ...fecha, id: "f_oculta", hidden: true }, fecha, estado];
    const number = block({ type: "number" });
    expect(blockDateField(number, { ...TAREA, fields })).toBe("f_fecha");
    expect(blockDateField(number, { ...TAREA, fields, roles: { date: "f_oculta" } })).toBe(
      "f_fecha",
    );
  });
});

it("problem 450 · a figure of what was changed counts what was deleted too, which has its own word in «Actividad»", () => {
  const A = SYS.activity;
  const def: TypeDef = {
    ...TAREA,
    id: A.id,
    fields: [
      { id: "f_titulo", key: "titulo", name: "Acción", type: "text", label: own },
      { id: "f_fecha", key: "fecha", name: "Fecha", type: "date", label: own },
      { id: A.rows, key: "filas", name: "Filas", type: "number", label: own },
      {
        id: A.what,
        key: "que",
        name: "Qué",
        type: "select",
        label: own,
        options: [A.read, A.wrote, A.erased].map((id) => ({ id, name: id, label: own })),
      },
    ],
  };
  const rows: Entity[] = [A.read, A.wrote, A.erased].map((what, i) => ({
    id: `e_${i}`,
    type: A.id,
    values: { f_titulo: "x", f_fecha: "2026-12-20", [A.rows]: 10 ** i, [A.what]: what },
    created: 0,
    updated: 0,
    version: 1,
  }));
  const sum = (filterValue: string) => {
    const b = block({
      type: "number",
      collection: A.id,
      measure: "sum",
      field: A.rows,
      filterField: A.what,
      filterValue,
    });
    const r = computeBlock(b, { [A.id]: def }, () => rows, o);
    return "data" in r ? r.data.series[0]?.points[0]?.value : r;
  };
  expect([sum(A.wrote), sum(A.erased), sum(A.read)]).toEqual([110, 100, 1]);
});
