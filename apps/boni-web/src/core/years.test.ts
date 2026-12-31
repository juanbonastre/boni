// A year in an answer has no thousands, and an amount has them (task 309): told by what is known of each number.
import { describe, expect, it } from "vitest";
import type { DataType, Painted } from "./agent.ts";
import { valueText } from "./valueText.ts";
import { maybeYear, yearColumn, yearFigure, yearInText } from "./years.ts";

const v = (value: unknown): Painted => ({
  t: "v",
  value,
  integrity: "own",
  sensitivity: "public",
});
const column = (f: string, values: unknown[]): Painted[] =>
  values.map((x) => ({ t: "rec", integrity: "own", fields: x === null ? {} : { [f]: v(x) } }));
/** A column as an answer writes it. */
const said = (f: string, values: number[], type?: DataType) => {
  const year = yearColumn(column(f, values), f, type);
  return values.map((n) => valueText(n, "es", year));
};
const books = {
  roles: { amount: "f_i" },
  fields: [
    { id: "f_p", key: "publicado", name: "Año de publicación", type: "number" },
    { id: "f_i", key: "importe", name: "Importe", type: "number" },
    { id: "f_d", key: "rato", name: "Rato", type: "duration" },
    { id: "f_n", key: "paginas", name: "Páginas", type: "number" },
  ],
} as unknown as DataType;

describe("a year of an answer is never «2.026» (task 309)", () => {
  it("task 309 · with nothing known, a whole number from 1900 to 2099 is a year; the rest have their thousands", () => {
    expect([1899, 1900, 2026, 2099, 2100, 2026.5].map(maybeYear)).toEqual([
      false,
      true,
      true,
      true,
      false,
      false,
    ]);
    expect([2026, 1899, 2100, 2026.5].map((n) => valueText(n, "es"))).toEqual([
      "2026",
      "1.899",
      "2.100",
      "2.026,5",
    ]);
    expect(valueText(2026, "en")).toBe("2026");
  });
  it.each([
    ["a column of years", "cuando", [2024, 2026], ["2024", "2026"]],
    ["one of long ago beside one of now", "salio", [1605, 1955], ["1605", "1955"]],
    ["amounts, one of which could be a year", "pasos", [2805, 1950, 7], ["2.805", "1.950", "7"]],
    ["amounts with decimals", "gasto", [2000, 1234.5], ["2.000", "1.234,5"]],
    ["a column named for the year", "ano_de_publicacion", [1492, 80], ["1492", "80"]],
    ["the same in English", "year", [1492], ["1492"]],
    ["named so, and with amounts", "Año", [2000, 312.4], ["2.000", "312,4"]],
    ["«años» are not a year", "años", [2805, 1950], ["2.805", "1.950"]],
  ])("task 309 · %s", (_what, f, values, out) => {
    expect(said(f, values)).toEqual(out);
  });
  it("task 309 · the collection says what its column is: its name, its kind, its amount", () => {
    expect(said("publicado", [1492], books)).toEqual(["1492"]);
    expect(said("importe", [2000], books)).toEqual(["2.000"]);
    expect(said("rato", [1950], books)).toEqual(["1.950"]);
    expect(said("paginas", [1950, 2805], books)).toEqual(["1.950", "2.805"]);
    expect(yearColumn(column("publicado", [null, "s. XV"]), "publicado", books)).toBeNull();
  });
  it("task 309 · a figure alone, by its unit, its title and the rows it counts", () => {
    expect(yearFigure(v(2000), { unit: "€" })).toBe(false);
    expect(yearFigure(v(2000), { counted: true })).toBe(false);
    expect(yearFigure(v(1492), { title: "Año de publicación" })).toBe(true);
    expect(yearFigure(v(2805), { title: "Año 2026" })).toBeNull();
    expect(yearFigure(v(2026), {})).toBeNull();
  });
  it("task 309 · a figure in a sentence, by what is beside it", () => {
    const at = (n: number, before: string, after = "", counted = false) =>
      yearInText(v(n), { before, after, counted });
    expect(at(1492, "Se publicó en el año ")).toBe(true);
    expect(at(2000, "Has gastado ", " € este mes.")).toBe(false);
    expect(at(2000, "Has dado ", " pasos.", true)).toBe(false);
    expect(at(2026, "Lo leíste en ", ".")).toBeNull();
  });
});
