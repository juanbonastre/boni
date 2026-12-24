// A table's rows filtered, ordered and grouped by a date-time as its cells show it: by the device's clock, here in
// Madrid, at the edges of the day.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataRow, DataType } from "../core/agent.ts";
import { deviceZone, instantOf } from "../core/clock.ts";
import { keepOrder, sortRows } from "../core/rowOrder.ts";
import { groupRows } from "../core/tableCalc.ts";
import { translator } from "../i18n.ts";
import { whoName } from "./Dash.tsx";
import { calcText, filterRows } from "./DatabaseBlock.tsx";

const tareas = {
  id: "t_01m6tareas",
  name: "Tareas",
  titleField: "f_titulo",
  fields: [
    { id: "f_titulo", name: "Título", type: "text" },
    { id: "f_fecha", name: "Fecha", type: "date" },
    { id: "f_aviso", name: "Aviso", type: "datetime" },
  ],
} as unknown as DataType;
const row = (id: string, values: DataRow["values"]): DataRow => ({ id, values, updated: 0 });
const ids = (rows: DataRow[]) => rows.map((r) => r.id);
const is = (rows: DataRow[], field: string, value: string) =>
  ids(filterRows(rows, tareas, [{ field, op: "is", value }]));

const tz = process.env.TZ;
beforeEach(() => {
  process.env.TZ = "Europe/Madrid";
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});

describe("a table by the device's clock", () => {
  it("«Hoy» is the new day from midnight: at 0:05 and 0:30, in winter, in summer and the nights the clock changes", () => {
    expect(deviceZone()).toBe("Europe/Madrid");
    for (const [now, before, today] of [
      ["2026-12-21T23:05:00Z", "2026-12-21", "2026-12-22"],
      ["2026-12-21T23:30:00Z", "2026-12-21", "2026-12-22"],
      ["2026-07-14T22:05:00Z", "2026-07-14", "2026-07-15"],
      ["2026-07-14T22:30:00Z", "2026-07-14", "2026-07-15"],
      ["2026-03-28T23:05:00Z", "2026-03-28", "2026-03-29"],
      ["2026-03-29T22:05:00Z", "2026-03-29", "2026-03-30"],
      ["2026-10-24T22:05:00Z", "2026-10-24", "2026-10-25"],
      ["2026-10-25T23:05:00Z", "2026-10-25", "2026-10-26"],
    ] as const) {
      vi.setSystemTime(new Date(now));
      const rows = [
        row("ayer", { f_fecha: before, f_aviso: instantOf(before, "23:59") }),
        row("hoy", { f_fecha: today, f_aviso: instantOf(today, "00:30") }),
      ];
      expect(is(rows, "f_fecha", "today"), now).toEqual(["hoy"]);
      expect(is(rows, "f_aviso", "today"), now).toEqual(["hoy"]);
    }
  });

  it("date-times go by their instant and in the group of their day, whether kept in UTC or with an offset", () => {
    const rows = [
      row("8:30", { f_aviso: "2026-12-23T07:30:00.000Z" }),
      row("8:00", { f_aviso: "2026-12-23T08:00:00+01:00" }),
      row("0:30", { f_aviso: "2026-12-22T23:30:00.000Z" }),
      row("sin", { f_aviso: null }),
      row("23:30", { f_aviso: "2026-12-22T22:30:00.000Z" }),
    ];
    const by = (desc: boolean) =>
      ids(sortRows(rows, tareas, { layout: "table", sort: { field: "f_aviso", desc } }));
    expect(by(false).filter((x) => x !== "sin")).toEqual(["23:30", "0:30", "8:00", "8:30"]);
    expect(by(true).filter((x) => x !== "sin")).toEqual(["8:30", "8:00", "0:30", "23:30"]);
    const aviso = tareas.fields[2] as (typeof tareas.fields)[number];
    expect(groupRows(rows, aviso).map((g) => [g.key, ids(g.rows)])).toEqual([
      ["2026-12-22", ["23:30"]],
      ["2026-12-23", ["8:30", "8:00", "0:30"]],
      ["", ["sin"]],
    ]);
    // The two 2:30 of the night the clock goes back, in the order they happened.
    const back = [
      row("segunda", { f_aviso: "2026-10-25T02:30:00+01:00" }),
      row("primera", { f_aviso: "2026-10-25T02:30:00+02:00" }),
    ];
    const sort = { field: "f_aviso", desc: false };
    expect(ids(sortRows(back, tareas, { layout: "table", sort }))).toEqual(["primera", "segunda"]);
  });

  it("problem 315 · the rows with nothing in the column go last in either direction, whatever its kind", () => {
    const kinds: [string, DataRow["values"][string], DataRow["values"][string], ...unknown[]][] = [
      ["date", "2026-12-22", "2026-12-23"],
      ["datetime", "2026-12-22T09:00:00Z", "2026-12-22T09:30:00+01:00"],
      ["text", "Alfa", "beta"],
      ["number", 0, 7],
      ["money", { amount: -3, currency: "EUR" }, { amount: 2, currency: "EUR" }],
      ["select", "o_uno", "o_dos"],
      ["multiselect", ["o_uno"], ["o_dos"]], // in the order of its options, as a list of one
    ];
    kinds[1] = ["datetime", "2026-12-22T08:00:00Z", "2026-12-22T09:30:00+01:00"];
    for (const [type, low, high] of kinds) {
      const options = [
        { id: "o_uno", name: "Uno" },
        { id: "o_dos", name: "Dos" },
      ];
      const of = {
        ...tareas,
        fields: [{ id: "f_x", name: "X", type, options }],
      } as unknown as DataType;
      const rows = [
        row("nada", { f_x: null }),
        row("alto", { f_x: high }),
        row("vacío", { f_x: type === "multiselect" ? [] : "" }),
        row("bajo", { f_x: low }),
        row("falta", {}),
      ];
      const by = (desc: boolean) =>
        ids(sortRows(rows, of, { layout: "table", sort: { field: "f_x", desc } }));
      expect(by(false), type).toEqual(["bajo", "alto", "nada", "vacío", "falta"]);
      expect(by(true), type).toEqual(["alto", "bajo", "nada", "vacío", "falta"]);
    }
    // A box with nothing in it is a box not ticked.
    const box = {
      ...tareas,
      fields: [{ id: "f_x", name: "X", type: "checkbox" }],
    } as unknown as DataType;
    const rows = [row("sí", { f_x: true }), row("sin", {}), row("no", { f_x: false })];
    const sort = { field: "f_x", desc: true };
    expect(ids(sortRows(rows, box, { layout: "table", sort }))).toEqual(["sí", "sin", "no"]);
  });
});

it("a table in use keeps its rows where they were seen: an edited one does not move, a new one goes where its order says, one gone leaves no hole (task 277)", () => {
  const of = (...all: string[]) => all.map((id) => row(id, {}));
  const kept = (now: DataRow[], ...seen: string[]) => ids(keepOrder(now, seen));
  // «b» was edited and goes last by its value: it stays second.
  expect(kept(of("a", "c", "b"), "a", "b", "c")).toEqual(["a", "b", "c"]);
  // Two made elsewhere: after the row each follows, or first of all.
  expect(kept(of("n", "a", "c", "m", "b"), "a", "b", "c")).toEqual(["n", "a", "b", "c", "m"]);
  expect(kept(of("c", "a"), "a", "b", "c")).toEqual(["a", "c"]);
  // Nothing seen yet, or nothing moved: the same list, so nothing is painted again.
  const now = of("a", "b");
  expect([keepOrder(now, []), keepOrder(now, ["a", "b"])].every((x) => x === now)).toBe(true);
});

it("problem 450 · a table's total has its thousands as its cells do, and a device nobody kept is «Tú»", () => {
  const es = translator("es");
  const pages = { id: "f_filas", name: "Filas", type: "number" } as const;
  const said = (locale: string) => calcText({ kind: "number", n: 2920 }, pages, locale, es);
  expect([said("es-ES"), said("en-GB")]).toEqual(["2.920", "2,920"]);
  expect(calcText({ kind: "count", n: 2920 }, pages, "es-ES", es)).toBe("2.920");
  expect([whoName(es, "user:?"), whoName(translator("en"), "user:?")]).toEqual(["Tú", "You"]);
  expect(whoName(es, "user:portatil-ejemplo")).toBe("Tú · portatil-ejemplo");
});
