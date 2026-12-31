import { cpu, TIMED, under } from "@boni/pace";
import { describe, expect, it } from "vitest";
import { boxSaid, filterErrors, matchesFilters, ruleFits } from "./filter.ts";
import type { DatabaseFilter } from "./filterShape.ts";

const TYPES: Record<string, string> = {
  f_titulo: "text",
  f_cat: "select",
  f_tags: "multiselect",
  f_importe: "money",
  f_fecha: "date",
  f_hecha: "checkbox",
};
const typeOf = (id: string) => TYPES[id];
/** The person's day and zone. */
const ON = { today: "2026-10-22", zone: "Europe/Madrid" };
const row = {
  f_titulo: "Cita en el Médico",
  f_cat: "o_salud",
  f_tags: ["o_a", "o_b"],
  f_importe: { amount: -40, currency: "EUR" },
  f_fecha: "2026-10-20",
  f_hecha: true,
};

describe("filters", () => {
  it("D-100: a rule fits a column by what it asks and by what its value is", () => {
    const fits = (kind: string, op: DatabaseFilter["op"], value?: string | number) =>
      ruleFits({ field: "f", op, ...(value === undefined ? {} : { value }) }, kind);
    // What a column of that kind answers, as the app writes it.
    for (const [kind, op, value] of [
      ["text", "contains", "7"],
      ["number", "gt", 300],
      ["money", "is", "7 EUR"],
      ["date", "after", "2026-12-01"],
      ["date", "is", "2026-12"],
      ["datetime", "is", "this_week"],
      ["date", "before", "today"],
      ["checkbox", "unchecked", undefined],
      ["relation", "contains", "e_1"],
      ["number", "is", undefined],
    ] as const)
      expect([kind, op, value, fits(kind, op, value)]).toEqual([kind, op, value, true]);
    // What only one of another kind was asked: words of figures, a figure of words, a tick of a text.
    for (const [kind, op, value] of [
      ["number", "contains", "7"],
      ["number", "is", "Casa"],
      ["money", "is", "siete EUR"],
      ["text", "is", 7],
      ["text", "gt", 7],
      ["text", "unchecked", undefined],
      ["checkbox", "is", "Casa"],
      ["date", "is", "mañana"],
      ["multiselect", "is", "o_a"],
    ] as const)
      expect([kind, op, value, fits(kind, op, value)]).toEqual([kind, op, value, false]);
    // Nothing says it of these.
    expect([fits("text", "not_empty"), fits("number", "not_empty")]).toEqual([true, true]);
    expect([fits("text", "is", "7"), fits("number", "is", "7")]).toEqual([true, true]);
  });

  it("D-156 · «is» of a done box is whether it is ticked, and one nobody has ever ticked is not", () => {
    expect(["true", "checked", true].map(boxSaid)).toEqual([true, true, true]);
    expect(["false", "unchecked", false].map(boxSaid)).toEqual([false, false, false]);
    expect(["Casa", "", 0, null, undefined].map(boxSaid)).toEqual(Array(5).fill(undefined));
    const rows = { ticked: true, unticked: false, untouched: undefined };
    const kept = (op: "is" | "is_not", value: string) =>
      Object.entries(rows)
        .filter(([, v]) =>
          matchesFilters({ f_hecha: v }, typeOf, [{ field: "f_hecha", op, value }], ON),
        )
        .map(([k]) => k);
    for (const no of ["false", "unchecked"]) {
      expect(kept("is", no)).toEqual(["unticked", "untouched"]);
      expect(kept("is_not", no)).toEqual(["ticked"]);
    }
    for (const yes of ["true", "checked"]) {
      expect(kept("is", yes)).toEqual(["ticked"]);
      expect(kept("is_not", yes)).toEqual(["unticked", "untouched"]);
    }
  });

  it("an amount of money is the one asked for by its figure, and with a currency only in that one (task 249)", () => {
    const m = (op: "is" | "is_not", value: string | number) =>
      matchesFilters(row, typeOf, [{ field: "f_importe", op, value }], ON);
    expect([m("is", -40), m("is", "-40"), m("is", "-40 EUR")]).toEqual([true, true, true]);
    expect([m("is", "-40.00 EUR"), m("is", "")]).toEqual([true, false]);
    expect([m("is", 7), m("is", "-40 USD"), m("is", "[object Object]")]).toEqual([
      false,
      false,
      false,
    ]);
    expect([m("is_not", -40), m("is_not", 7)]).toEqual([false, true]);
  });

  it("match as Notion's: text without accents or case, options, money, dates, today", () => {
    const m = (rules: Parameters<typeof matchesFilters>[2]) =>
      matchesFilters(row, typeOf, rules, ON);
    expect(m([{ field: "f_titulo", op: "contains", value: "medico" }])).toBe(true);
    expect(m([{ field: "f_cat", op: "is", value: "o_salud" }])).toBe(true);
    expect(m([{ field: "f_tags", op: "contains", value: "o_b" }])).toBe(true);
    expect(m([{ field: "f_importe", op: "lt", value: 0 }])).toBe(true);
    expect(m([{ field: "f_fecha", op: "before", value: "today" }])).toBe(true);
    expect(m([{ field: "f_hecha", op: "unchecked" }])).toBe(false);
    expect(
      m([
        { field: "f_cat", op: "is", value: "o_salud" },
        { field: "f_importe", op: "gt", value: 0 },
      ]),
    ).toBe(false);
  });

  it("a date-time falls on the day it has on the person's clock: «hoy», a day, a month, before and after", () => {
    const m = (
      aviso: string | null,
      op: "is" | "is_not" | "before" | "after",
      value: string,
      today = "2026-12-23",
      type = "datetime",
    ) =>
      matchesFilters({ f_aviso: aviso }, () => type, [{ field: "f_aviso", op, value }], {
        ...ON,
        today,
      });
    // 0:30 of the 23rd in Madrid, in winter: stored in UTC (still the 22nd there) and with its offset.
    for (const v of ["2026-12-22T23:30:00.000Z", "2026-12-23T00:30:00+01:00"]) {
      expect(m(v, "is", "today")).toBe(true);
      expect(m(v, "is", "2026-12-23")).toBe(true);
      expect(m(v, "is", "2026-12-22")).toBe(false);
      expect(m(v, "is_not", "2026-12-23")).toBe(false);
      expect(m(v, "is_not", "2026-12-22")).toBe(true);
      expect(m(v, "before", "2026-12-23")).toBe(false);
      expect(m(v, "after", "2026-12-22")).toBe(true);
      // A step's row has no schema: an instant is known by its text.
      expect(m(v, "is", "today", "2026-12-23", "date")).toBe(true);
    }
    // In summer the day turns two hours before UTC's; the nights the clock changes, one hour and two.
    expect(m("2026-07-14T22:05:00Z", "is", "today", "2026-07-15")).toBe(true);
    expect(m("2026-07-14T21:59:00Z", "is", "today", "2026-07-15")).toBe(false);
    expect(m("2026-03-28T23:30:00Z", "is", "2026-03-29")).toBe(true);
    expect(m("2026-03-29T22:30:00Z", "is", "2026-03-30")).toBe(true);
    expect(m("2026-10-24T22:30:00Z", "is", "2026-10-25")).toBe(true);
    expect(m("2026-10-25T22:30:00Z", "is", "2026-10-25")).toBe(true);
    // Against a month or a period (a page's value).
    expect(m("2026-11-30T23:30:00Z", "is", "2026-12")).toBe(true);
    expect(m("2026-11-30T23:30:00Z", "before", "2026-12")).toBe(false);
    expect(m("2026-12-31T23:30:00Z", "is", "2026-12-01/2026-12-31")).toBe(false);
    // Against another date-time, the instant, whatever offset each was written with.
    expect(m("2026-12-23T07:30:00Z", "is", "2026-12-23T08:30:00+01:00")).toBe(true);
    expect(m("2026-12-23T07:30:00Z", "after", "2026-12-23T08:00:00+01:00")).toBe(true);
    expect(m("2026-12-23T08:00:00+01:00", "before", "2026-12-23T07:30:00Z")).toBe(true);
    // Without one, nothing is before, after or that day.
    expect(m(null, "is", "today")).toBe(false);
    expect(m(null, "is_not", "today")).toBe(true);
  });

  it("problem 314 · a date in a range from today, between two days, until one and since one", () => {
    const m = (fecha: string | null, op: DatabaseFilter["op"], value: string, type = "date") =>
      matchesFilters({ f: fecha }, () => type, [{ field: "f", op, value }], {
        ...ON,
        today: "2026-12-22",
      });
    const days = [
      "2026-12-15",
      "2026-12-21",
      "2026-12-22",
      "2026-12-27",
      "2026-12-28",
      "2027-01-04",
    ];
    const kept = (op: DatabaseFilter["op"], value: string) =>
      days.filter((d) => m(d, op, value)).map((d) => d.slice(8));
    expect(kept("is", "this_week")).toEqual(["21", "22", "27"]);
    expect(kept("is_not", "this_week")).toEqual(["15", "28", "04"]);
    expect(kept("before", "this_week")).toEqual(["15"]);
    expect(kept("after", "this_week")).toEqual(["28", "04"]);
    expect(kept("is", "this_month")).toEqual(["15", "21", "22", "27", "28"]);
    expect(kept("is", "next_7_days")).toEqual(["22", "27", "28"]);
    expect(kept("is", "last_7_days")).toEqual(["21", "22"]);
    expect(kept("is", "2026-12-21/2026-12-27")).toEqual(["21", "22", "27"]);
    // «Antes de» and «después de» keep leaving the day out; «hasta» and «desde» take it.
    expect(kept("before", "today")).toEqual(["15", "21"]);
    expect(kept("on_or_before", "today")).toEqual(["15", "21", "22"]);
    expect(kept("after", "today")).toEqual(["27", "28", "04"]);
    expect(kept("on_or_after", "today")).toEqual(["22", "27", "28", "04"]);
    expect(kept("on_or_before", "this_week")).toEqual(["15", "21", "22", "27"]);
    expect(kept("on_or_after", "this_week")).toEqual(["21", "22", "27", "28", "04"]);
    // A date-time by the person's clock: 0:30 of Monday the 21st, 23:30 of Sunday the 27th, 0:30 of the 28th.
    expect(m("2026-12-20T23:30:00Z", "is", "this_week", "datetime")).toBe(true);
    expect(m("2026-12-27T22:30:00Z", "is", "this_week", "datetime")).toBe(true);
    expect(m("2026-12-27T23:30:00Z", "is", "this_week", "datetime")).toBe(false);
    expect(m("2026-12-22T22:30:00Z", "on_or_before", "today", "datetime")).toBe(true);
    expect(m("2026-12-22T23:30:00Z", "on_or_before", "today", "datetime")).toBe(false);
    // Nothing in it is in no range; a text that says the same is a text.
    for (const op of ["is", "before", "after", "on_or_before", "on_or_after"] as const)
      expect(m(null, op, "this_week")).toBe(false);
    expect(m(null, "is_not", "this_week")).toBe(true);
    expect(m("this_week", "is", "this_week", "text")).toBe(true);
    for (const value of ["this_week", "2026-12-21/2026-12-27"])
      expect(filterErrors([{ field: "f", op: "on_or_before", value }])).toEqual([]);
  });

  it("a rule on a field that is gone: left out, a match or no match, as asked", () => {
    const gone = [{ field: "f_borrado", op: "is" as const, value: "x" }];
    expect(matchesFilters(row, typeOf, gone, ON)).toBe(true);
    expect(matchesFilters(row, typeOf, gone, ON, "match")).toBe(true);
    expect(matchesFilters(row, typeOf, gone, ON, "fail")).toBe(false);
  });

  it("checks the shape of a list of rules", () => {
    expect(filterErrors([{ field: "f_cat", op: "is", value: "o_salud" }])).toEqual([]);
    expect(filterErrors("x")).not.toEqual([]);
    expect(filterErrors([{ field: "f_cat", op: "drop" }])).not.toEqual([]);
    expect(filterErrors([{ field: "f_cat", op: "is", extra: 1 }])).not.toEqual([]);
    expect(filterErrors(new Array(21).fill({ field: "f_cat", op: "empty" }))).not.toEqual([]);
  });

  it("groups (task 75): «o» holds when one rule does, «y» when all do, beside the plain rules", () => {
    const m = (items: Parameters<typeof matchesFilters>[2]) =>
      matchesFilters(row, typeOf, items, ON);
    const salud = { field: "f_cat", op: "is" as const, value: "o_salud" };
    const ingreso = { field: "f_importe", op: "gt" as const, value: 0 };
    const hecha = { field: "f_hecha", op: "checked" as const };
    expect(m([{ join: "or", rules: [ingreso, salud] }])).toBe(true);
    expect(m([{ join: "or", rules: [ingreso, { ...salud, value: "o_ocio" }] }])).toBe(false);
    expect(m([{ join: "and", rules: [salud, hecha] }])).toBe(true);
    expect(m([{ join: "and", rules: [salud, ingreso] }])).toBe(false);
    // The plain rules and the group all hold.
    expect(m([hecha, { join: "or", rules: [ingreso, salud] }])).toBe(true);
    expect(
      m([
        { ...hecha, op: "unchecked" },
        { join: "or", rules: [ingreso, salud] },
      ]),
    ).toBe(false);
  });

  it("a group's rule on a field that is gone: left out, a match or no match, as for a plain rule", () => {
    const gone = { field: "f_borrado", op: "is" as const, value: "x" };
    const no = { field: "f_importe", op: "gt" as const, value: 0 };
    const or = [{ join: "or" as const, rules: [gone, no] }];
    expect(matchesFilters(row, typeOf, or, ON)).toBe(false);
    expect(matchesFilters(row, typeOf, or, ON, "match")).toBe(true);
    expect(matchesFilters(row, typeOf, or, ON, "fail")).toBe(false);
    const allGone = [{ join: "or" as const, rules: [gone] }];
    expect(matchesFilters(row, typeOf, allGone, ON)).toBe(true);
    expect(matchesFilters(row, typeOf, allGone, ON, "fail")).toBe(false);
  });

  it("a text with nothing in it holds no letter, and is only the same as nothing", () => {
    for (const empty of [undefined, null, ""]) {
      const m = (op: string, value: string) =>
        matchesFilters({ f: empty }, () => "text", [{ field: "f", op, value }] as never, ON);
      // The letters of the words the code itself would write for it.
      for (const letter of ["u", "n", "l"]) {
        expect(m("contains", letter)).toBe(false);
        expect(m("not_contains", letter)).toBe(true);
      }
      expect([m("is", "null"), m("is", "undefined"), m("is", "")]).toEqual([false, false, true]);
    }
  });

  it("a view saved before groups (a list of plain rules) checks and matches as before", () => {
    const old = JSON.parse(
      '[{"field":"f_cat","op":"is","value":"o_salud"},{"field":"f_hecha","op":"checked"}]',
    );
    expect(filterErrors(old)).toEqual([]);
    expect(matchesFilters(row, typeOf, old, ON)).toBe(true);
  });

  it("checks the shape of a group: «y» or «o», one or more rules, one level, 20 rules in all", () => {
    const r = { field: "f_cat", op: "is", value: "o_salud" };
    expect(filterErrors([r, { join: "or", rules: [r, r] }])).toEqual([]);
    expect(filterErrors([{ join: "xor", rules: [r] }])).not.toEqual([]);
    expect(filterErrors([{ join: "or", rules: [] }])).not.toEqual([]);
    expect(filterErrors([{ join: "or", rules: [r], extra: 1 }])).not.toEqual([]);
    expect(filterErrors([{ join: "or", rules: [{ join: "and", rules: [r] }] }])).not.toEqual([]);
    expect(filterErrors([{ join: "or", rules: [{ field: "f_cat", op: "drop" }] }])).not.toEqual([]);
    expect(filterErrors([{ join: "or", rules: [r, { field: "f_cat", op: "drop" }] }])).not.toEqual(
      [],
    );
    expect(
      filterErrors([...new Array(10).fill(r), { join: "or", rules: new Array(11).fill(r) }]),
    ).not.toEqual([]);
    expect(
      filterErrors([...new Array(10).fill(r), { join: "or", rules: new Array(10).fill(r) }]),
    ).toEqual([]);
  });

  it("a group over his volume (A-15): 5,000 records shaped like his, each read of the view in a few ms", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    // Generated ids and keys as his store makes them, a task's fields: title, project, area, done, a date.
    const id = (p: string, i: number) => `${p}_01m6${i.toString(36).padStart(10, "0")}`;
    const f = {
      title: id("f", 1),
      project: id("f", 2),
      area: id("f", 3),
      done: id("f", 4),
      day: id("f", 5),
    };
    const types: Record<string, string> = {
      [f.title]: "text",
      [f.project]: "relation",
      [f.area]: "select",
      [f.done]: "checkbox",
      [f.day]: "date",
    };
    const areas = [id("o", 1), id("o", 2), id("o", 3), id("o", 4)];
    const rows = Array.from({ length: 5000 }, (_, i) => ({
      [f.title]: `${i}. Tarea inventada número ${i}`,
      [f.project]: [id("e", i % 80)],
      [f.area]: areas[i % 4],
      [f.done]: i % 3 === 0,
      [f.day]: `2026-${String((i % 12) + 1).padStart(2, "0")}-15`,
    }));
    const items: Parameters<typeof matchesFilters>[2] = [
      { field: f.done, op: "unchecked" },
      {
        join: "or",
        rules: [
          { field: f.title, op: "contains", value: "inventada número 1" },
          { field: f.area, op: "is", value: areas[2] },
          { field: f.day, op: "after", value: "2026-10-31" },
        ],
      },
    ];
    const typeOf = (x: string) => types[x];
    // Timed in this thread's CPU time, not on the clock: a busy machine stops the thread while the clock goes on, and
    // the clock read 110-147 ms for what takes a few (task 113: `make check` beside seven other sessions' checks).
    const start = cpu();
    let kept = 0;
    for (let n = 0; n < 10; n++)
      kept = rows.filter((r) =>
        matchesFilters(r, typeOf, items, { ...ON, today: "2026-11-12" }),
      ).length;
    const each = (cpu() - start) / 10;
    console.log(`a group over 5,000 records: ${each.toFixed(1)} ms of CPU each read`);
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(5000);
    // Measured at 2026-11-12 on the laptop: see the PR; the bound only catches a change of order.
    under(each, 100, "cpu", "a group over his volume");
  });
});
