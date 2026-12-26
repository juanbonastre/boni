import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type ChartSpec, chartRecords, computeChart, describeRange, SpecError } from "./chart.ts";
import { chartWords } from "./chartWords.ts";
import {
  type Debt,
  kindByName,
  kindFrom,
  type Movement,
  moneyProfile,
  moneyRecords,
  monthsWithData,
} from "./money.ts";
import { pyRound, pySum } from "./pyround.ts";

/**
 * The golden test of the port: golden/cases.json is what the ORIGINAL Python engine of the first Boni
 * computed for each spec on golden/money.json (invented data, golden/make_golden.py). Every number,
 * label, order and flag must be the same; so must what an error says, but for its spelling (task 219: its accents) and
 * how dates are written, one way in every chart and table since task 223 (`now`).
 */
const read = (f: string) =>
  JSON.parse(readFileSync(new URL(`../golden/${f}`, import.meta.url), "utf8"));
const MONTHS = chartWords("es").monthsShort;
/** What the first Boni wrote of a date, as it is written now: «sept», «30 sept 2026», «hasta hoy» only to compare. */
const now = <V>(v: V): V => {
  if (typeof v === "string")
    return v
      .replace(/\bsep\b/g, "sept")
      .replace(/\b(\d+)\/(\d+)\/(\d{4})\b/g, (_, d, m, y) => `${d} ${MONTHS[m - 1]} ${y}`)
      .replace(/ - hasta hoy$/, "") as V;
  if (Array.isArray(v)) return v.map(now) as V;
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, now(x)])) as V;
  return v;
};
const money = read("money.json") as { movements: Movement[]; debts: Debt[] };
const cases = read("cases.json") as {
  name: string;
  today: string;
  spec: ChartSpec;
  drill: string | null;
  result: unknown;
}[];
const recs = moneyRecords(money.movements, money.debts);
const months = monthsWithData(money.movements);

describe("the chart engine gives what the Python one gave", () => {
  it("has the golden cases", () => expect(cases.length).toBeGreaterThan(90));
  for (const c of cases)
    it(`${c.name} (today ${c.today})`, () => {
      const run = () =>
        computeChart(moneyProfile, { id: "c1", ...c.spec }, recs, {
          today: c.today,
          monthsWithData: months,
          drill: c.drill,
        });
      const want = c.result as { error?: string };
      if (want.error) {
        expect(run).toThrow(SpecError);
        expect(run).toThrow(want.error);
      } else expect(run()).toEqual(now(want));
    });
});

describe("people in the money charts", () => {
  it("are named as Boni names them (a record's title); an old file name reads as its words", () => {
    const label = moneyProfile.labeler("people", []);
    expect(label("María-José Ejemplo")).toBe("María-José Ejemplo");
    expect(label("ana-ejemplo")).toBe("Ana Ejemplo");
    expect(label("")).toBe("(nadie)");
  });
});

describe("the kind of each category", () => {
  it("by name gives the first Boni's records; the account's kinds change only what they say", () => {
    const same = moneyRecords(
      money.movements,
      money.debts,
      kindFrom(new Map(money.movements.map((m) => [m.category, kindByName(m.category)]))),
    );
    expect(same).toEqual(recs);
    const cat = money.movements.find((m) => m.amount < 0 && kindByName(m.category) === "gasto")
      ?.category as string;
    const other = moneyRecords(money.movements, money.debts, kindFrom(new Map([[cat, "otro"]])));
    const spent = (r: typeof recs) =>
      pySum(r.filter((x) => x.category === cat).map((x) => x.spending));
    expect(spent(recs)).toBeGreaterThan(0);
    expect(spent(other)).toBe(0);
    // The rest as they were.
    expect(other.filter((x) => x.category !== cat)).toEqual(recs.filter((x) => x.category !== cat));
  });
});

describe("Python's rounding", () => {
  it("rounds an exact tie to even and the rest to the nearest", () => {
    expect(pyRound(0.125, 2)).toBe(0.12); // toFixed would say 0.13
    expect(pyRound(0.375, 2)).toBe(0.38);
    expect(pyRound(2.675, 2)).toBe(2.67); // 2.675 is a bit below in binary
    expect(pyRound(-1.005, 2)).toBe(-1);
    expect(pyRound(12.3456, 1)).toBe(12.3);
    expect(Object.is(pyRound(-0.001, 2), 0)).toBe(true);
    expect(pyRound(2.5, 0)).toBe(2);
    expect(pyRound(3.5, 0)).toBe(4);
  });
});

describe("Python's sum", () => {
  it("compensates as CPython 3.12 does", () => {
    expect(pySum([0.1, 0.2, 0.3])).toBe(0.6); // plain addition gives 0.6000000000000001
    expect(0.1 + 0.2 + 0.3).not.toBe(0.6);
    expect(pySum([1e16, 1, -1e16])).toBe(1);
    expect(pySum([])).toBe(0);
  });
});

it("problem 298 · a chart's range is said in English when the app asks in it, in Spanish when it does not", () => {
  const said = (start: string, end: string, lang?: "en") =>
    describeRange(start, end, lang && chartWords(lang));
  expect([said("2026-01-01", "2026-01-31"), said("2026-01-01", "2026-01-31", "en")]).toEqual([
    "enero 2026",
    "January 2026",
  ]);
  expect([said("2026-08-01", "2026-12-31"), said("2026-08-01", "2026-12-31", "en")]).toEqual([
    "ago 2026 - dic 2026",
    "Aug 2026 - Dec 2026",
  ]);
});

it("problem 349 · a month is short in one way, the tables' own («sept»), in both languages", () => {
  for (const [lang, locale] of [
    ["es", "es-ES"],
    ["en", "en-GB"],
  ] as const) {
    const day = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
    const cells = Array.from({ length: 12 }, (_, m) => day.format(Date.UTC(2026, m, 24)));
    expect(cells).toEqual(
      cells.map((_, m) =>
        describeRange(
          `2026-${String(m + 1).padStart(2, "0")}-24`,
          "2026-12-31",
          chartWords(lang),
        ).replace(/ - .*/, ""),
      ),
    );
  }
});

it("problem 405 · a period is said in one way: its months, or its days as the tables write them", () => {
  const said = (period: ChartSpec["period"], compare?: "previous_period") =>
    computeChart(
      moneyProfile,
      { title: "x", kind: "number", period, ...(compare ? { compare } : {}) },
      recs,
      { today: "2026-12-21", monthsWithData: months },
    ).subtitle;
  expect(said({ kind: "this_month" })).toBe("diciembre 2026");
  expect(said({ kind: "last_days", days: 30 })).toBe("22 nov 2026 - 21 dic 2026");
  expect(said({ kind: "last_months", months: 3 })).toBe("oct 2026 - dic 2026");
  expect(said({ kind: "last_months", months: 12 })).toBe("2026");
  // Against another period, both stop at the same day: there it is said.
  expect(said({ kind: "this_month" }, "previous_period")).toBe(
    "diciembre 2026 - hasta hoy - frente a noviembre 2026",
  );
});

it("problem 459 · one point of a chart's detail lists the movements that add up to it", () => {
  const spec: ChartSpec = {
    title: "Gasto por mes",
    kind: "bar",
    x: { field: "date", granularity: "month" },
    period: { kind: "last_months", months: 12 },
    drilldown: true,
  };
  const o = { today: "2026-10-20", monthsWithData: months };
  const month = computeChart(moneyProfile, spec, recs, o).series[0]?.points.find((p) => p.value);
  const drill = month?.key as string;
  const detail = computeChart(moneyProfile, spec, recs, { ...o, drill }).series[0]?.points ?? [];
  expect(detail.length).toBeGreaterThan(1);
  for (const p of detail) {
    const rows = chartRecords(moneyProfile, spec, recs, { ...o, drill, point: p.key });
    expect(pyRound(pySum(rows.map((r) => r.spending)), 2)).toBe(p.value);
    expect(rows.every((r) => r.name && r.date.startsWith(drill))).toBe(true);
  }
});

describe("task 257 · a chart says the same however it is ordered, cut or split", () => {
  const o = { today: "2026-10-20", monthsWithData: months };
  const some = (n: number, date: string, amount: number, category: string, merchant: string) =>
    ({ id: `m${n}`, date, amount, category, merchant }) as unknown as Movement;
  const points = (spec: Partial<ChartSpec>, list = recs) => {
    const c = computeChart(
      moneyProfile,
      { title: "Prueba", kind: "bar", ...spec } as ChartSpec,
      list,
      o,
    );
    const by = (key: string) =>
      new Map(c.series.find((s) => s.key === key)?.points.map((p) => [p.key, p.value]));
    return { ...c, by };
  };
  const own = (list: Movement[]) => moneyRecords(list, []);

  it("ordered by value, each bucket is still compared with its own of the other period", () => {
    const spec = {
      x: { field: "date", granularity: "month" as const },
      period: { kind: "last_months" as const, months: 6 },
      compare: "previous_period" as const,
    };
    const plain = points(spec).by("previous");
    expect(new Set(plain.values()).size).toBeGreaterThan(2);
    for (const sort of ["value_desc", "value_asc"] as const)
      expect(
        [...points({ ...spec, sort }).by("previous")].sort(([a], [b]) => (a < b ? -1 : 1)),
      ).toEqual([...plain]);
  });

  it("task 335 · ordered by name, its bars go as the tables put words: accents aside, «ñ» after «n», a number by its value", () => {
    const names = ["Álgebra", "biología", "Nube", "Ñu", "Oca", "Tema 2", "Tema 10", "Zoo"];
    const list = own(
      [...names].sort().map((n, i) => some(i, "2026-10-01", -10 - i, "casa/luz", n)),
    );
    const c = points({ x: { field: "merchant" }, sort: "label", period: { kind: "all" } }, list);
    expect(c.series[0]?.points.map((p) => p.label)).toEqual(names);
  });

  it("«Resto» of a split chart adds up what it gathers in each part", () => {
    const list = own([
      some(1, "2026-10-01", -100, "casa/luz", "Tienda A"),
      some(2, "2026-10-02", -30, "comida/super", "Tienda A"),
      some(3, "2026-10-03", -20, "ocio/cine", "Tienda B"),
      some(4, "2026-10-04", -10, "viajes/tren", "Tienda A"),
    ]);
    const c = points(
      {
        kind: "stacked_bar",
        x: { field: "category" },
        split: { field: "merchant" },
        period: { kind: "this_month" },
        top: 1,
      },
      list,
    );
    const rest = c.series.map((s) => [s.name, s.points.at(-1)?.value]);
    expect(rest).toEqual([
      ["Tienda A", 40],
      ["Tienda B", 20],
    ]);
    expect(pySum(c.series.flatMap((s) => s.points.map((p) => p.value)))).toBe(c.total);
  });

  it("a whole February is compared with the whole one of a leap year, its 29th too", () => {
    const list = own([
      some(1, "2024-02-28", -1, "ocio/cine", "Tienda A"),
      some(2, "2024-02-29", -5, "ocio/cine", "Tienda A"),
      some(3, "2025-02-10", -7, "ocio/cine", "Tienda A"),
    ]);
    const yearAgo = (start: string, end: string) =>
      points(
        { kind: "number", period: { kind: "range", start, end }, compare: "previous_year" },
        list,
      ).previous_total;
    expect(yearAgo("2025-02-01", "2025-02-28")).toBe(6);
    expect(yearAgo("2025-02-10", "2025-02-28")).toBe(1);
  });

  it("a period from or to a day that does not exist is refused (task 294)", () => {
    const of = (start: string, end: string) => () =>
      points({ kind: "number", period: { kind: "range", start, end } }, own([]));
    expect(of("2024-02-01", "2024-02-29")).not.toThrow();
    expect(of("2026-02-01", "2026-02-30")).toThrow();
    expect(of("2026-04-31", "2026-05-31")).toThrow();
  });

  it("the year before goes under its own month and day: «Todo» from its first data, and past a 29 February", () => {
    const list = own([
      some(1, "2025-03-10", -40, "ocio/cine", "Tienda A"),
      some(2, "2025-06-10", -50, "ocio/cine", "Tienda A"),
      some(3, "2026-06-10", -70, "ocio/cine", "Tienda A"),
      some(4, "2024-02-29", -1, "ocio/cine", "Tienda A"),
      some(5, "2024-03-01", -2, "ocio/cine", "Tienda A"),
      some(6, "2024-12-31", -3, "ocio/cine", "Tienda A"),
    ]);
    const all = points(
      {
        x: { field: "date", granularity: "month" },
        period: { kind: "all" },
        compare: "previous_year",
      },
      list.filter((r) => r.date > "2025"),
    ).by("previous");
    expect([...all].filter(([, v]) => v)).toEqual([
      ["2026-03", 40],
      ["2026-06", 50],
    ]);
    const days = points(
      {
        x: { field: "date", granularity: "day" },
        period: { kind: "range", start: "2025-01-01", end: "2025-12-31" },
        compare: "previous_year",
      },
      list,
    ).by("previous");
    expect([...days].filter(([, v]) => v)).toEqual([
      ["2025-02-28", 1],
      ["2025-03-01", 2],
      ["2025-12-31", 3],
    ]);
  });

  it("«Todo» has the movements from before 2024 too, and not a year half typed", () => {
    const list = own([
      some(1, "2022-05-10", -40, "ocio/cine", "Tienda A"),
      some(2, "2026-06-10", -50, "ocio/cine", "Tienda A"),
      some(3, "0202-06-10", -9, "ocio/cine", "Tienda A"),
    ]);
    const c = points({ x: { field: "date", granularity: "month" }, period: { kind: "all" } }, list);
    expect([c.total, c.subtitle]).toEqual([90, "may 2022 - oct 2026"]);
    expect(c.series[0]?.points[0]).toMatchObject({ key: "2022-05", value: 40 });
  });

  it("another currency is not added up as euros, and the chart says how many it leaves out", () => {
    const abroad = {
      ...some(2, "2026-10-02", -9000, "comida/ramen", "Tienda B"),
      currency: "JPY",
    };
    const list = own([
      some(1, "2026-10-01", -10, "ocio/cine", "Tienda A"),
      abroad,
      { ...some(3, "2026-10-03", -5, "ocio/cine", "Tienda A"), currency: "eur" },
      { ...abroad, name: "m4", date: "2026-09-02" },
    ]);
    const spec: Partial<ChartSpec> = { kind: "number", period: { kind: "this_month" } };
    expect(points(spec, list)).toMatchObject({
      total: 15,
      subtitle: "octubre 2026 - sin contar 1 en otra moneda",
    });
    const bought = points({ ...spec, measure: "count" }, list);
    expect([bought.total, bought.subtitle]).toEqual([3, "octubre 2026"]);
    expect(points(spec, list.slice(0, 1)).subtitle).toBe("octubre 2026");
  });
});
