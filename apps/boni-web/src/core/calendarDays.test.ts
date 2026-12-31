// The days a table's row takes in the calendar (task 220, problem 320), by its collection's roles, at the edges of the day.
import { describe, expect, it } from "vitest";
import type { DataField, DataRow, DataType } from "./agent.ts";
import { rowDays } from "./calendarDays.ts";

const f = (id: string, type: string) => ({ id, name: id, type }) as DataField;
const agenda = {
  id: "t_01m6agenda",
  name: "Agenda",
  titleField: "f_titulo",
  fields: [
    f("f_titulo", "text"),
    f("f_dia", "date"),
    f("f_hora", "time"),
    f("f_hora_fin", "time"),
    f("f_dia_fin", "date"),
    f("f_creada", "date"),
  ],
  roles: { date: "f_dia", time: "f_hora", endTime: "f_hora_fin", endDate: "f_dia_fin" },
} as unknown as DataType;
const viajes = {
  id: "t_01m6viajes",
  name: "Viajes",
  titleField: "f_titulo",
  fields: [f("f_titulo", "text"), f("f_sale", "datetime"), f("f_llega", "datetime")],
  roles: { start: "f_sale", end: "f_llega" },
} as unknown as DataType;
const at = (type: DataType, by: string, values: DataRow["values"]) => {
  const got = rowDays(
    type,
    type.fields.find((x) => x.id === by) as DataField,
    "Europe/Madrid",
  )({
    id: "r",
    values,
    updated: 0,
  });
  return got && [got.day.slice(5), got.last.slice(5), got.time];
};

describe("the days a row takes in the calendar", () => {
  it("problem 320 · from its day to its end day; one that ends at 0:00 does not take that day", () => {
    const on = (dia: string, fin: string | null, hora = "", hasta = "") =>
      at(agenda, "f_dia", { f_dia: dia, f_dia_fin: fin, f_hora: hora, f_hora_fin: hasta });
    expect(on("2026-12-19", "2026-12-22")).toEqual(["12-19", "12-22", ""]);
    expect(on("2026-12-31", "2027-01-01")).toEqual(["12-31", "01-01", ""]);
    expect(on("2026-12-19", "2026-12-20", "22:00", "02:00")).toEqual(["12-19", "12-20", "22:00"]);
    expect(on("2026-12-19", "2026-12-20", "22:00", "00:00")).toEqual(["12-19", "12-19", "22:00"]);
    // Without an end, with one before its start or by another of its dates, one day.
    expect(on("2026-12-19", null)).toEqual(["12-19", "12-19", ""]);
    expect(on("2026-12-19", "2026-12-01")).toEqual(["12-19", "12-19", ""]);
    const both = { f_creada: "2026-12-01", f_dia: "2026-12-19", f_dia_fin: "2026-12-22" };
    expect(at(agenda, "f_creada", both)).toEqual(["12-01", "12-01", ""]);
    expect(at(agenda, "f_dia", {})).toBeNull();
  });

  it("problem 320 · two instants, by the person's clock, the nights it changes too", () => {
    const on = (sale: string, llega: string | null) =>
      at(viajes, "f_sale", { f_sale: sale, f_llega: llega });
    expect(on("2026-12-19T21:00:00Z", "2026-12-20T05:00:00Z")).toEqual(["12-19", "12-20", "22:00"]);
    // 0:00 in Madrid is 23:00 of the day before in UTC, and 22:00 in summer.
    expect(on("2026-12-19T21:00:00Z", "2026-12-19T23:00:00Z")).toEqual(["12-19", "12-19", "22:00"]);
    expect(on("2026-12-19T21:00:00Z", "2026-12-19T23:01:00Z")).toEqual(["12-19", "12-20", "22:00"]);
    expect(on("2026-10-24T20:00:00Z", "2026-10-24T22:00:00Z")).toEqual(["10-24", "10-24", "22:00"]);
    expect(on("2026-10-25T20:00:00Z", "2026-10-25T23:00:00Z")).toEqual(["10-25", "10-25", "21:00"]);
  });

  it("D-141 · one with its own time zone is on the day and at the hour it is here", () => {
    const zoned = { ...agenda, zoneField: "f_zona" } as DataType;
    const on = (zona: string | null, hora: string, hasta: string, fin: string | null = null) =>
      at(zoned, "f_dia", {
        f_dia: "2026-12-19",
        f_dia_fin: fin,
        f_hora: hora,
        f_hora_fin: hasta,
        f_zona: zona,
      });
    // New York is six hours behind Madrid.
    expect(on("America/New_York", "11:00", "12:00")).toEqual(["12-19", "12-19", "17:00"]);
    expect(on("America/New_York", "19:00", "21:00")).toEqual(["12-20", "12-20", "01:00"]);
    expect(on("America/New_York", "17:00", "19:00")).toEqual(["12-19", "12-20", "23:00"]);
    expect(on("America/New_York", "17:00", "18:00")).toEqual(["12-19", "12-19", "23:00"]);
    expect(on("Asia/Tokyo", "03:00", "")).toEqual(["12-18", "12-18", "19:00"]);
    // All day, with no zone or with a text that is none, as it is written.
    expect(on("Asia/Tokyo", "", "", "2026-12-20")).toEqual(["12-19", "12-20", ""]);
    expect(on(null, "03:00", "04:00")).toEqual(["12-19", "12-19", "03:00"]);
    expect(on("Nueva York", "03:00", "04:00")).toEqual(["12-19", "12-19", "03:00"]);
  });
});
