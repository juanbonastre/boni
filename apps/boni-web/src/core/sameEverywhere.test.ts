// The same order, numbers and search in a table, on the phone and in the chat (task 309): one table of cases for each,
// run against every place that shows them.
import { type DatabaseView, groupRows, sortRows } from "@boni/views";
import { describe, expect, it } from "vitest";
import { calcText } from "../components/DatabaseBlock.tsx";
import { ghostText } from "../components/RecordValue.tsx";
import { translator } from "../i18n.ts";
import { type DataField, type DataRow, type DataType, type Painted, textOf } from "./agent.ts";
import { showValue } from "./cellText.ts";
import { number } from "./format.ts";
import { hasWords, wordsOf } from "./formLogic.ts";
import { foundRows, phoneSections } from "./phoneList.ts";
import { moneyText } from "./recordLine.ts";
import { valueText } from "./valueText.ts";

const type = {
  id: "t_01m9plan",
  name: "Planes",
  titleField: "f_t",
  fields: [
    { id: "f_t", name: "Título", type: "text" },
    { id: "f_tema", name: "Tema", type: "text" },
    {
      id: "f_con",
      name: "Con",
      type: "relation",
      relation: { target: "t_persona", many: true },
    },
    { id: "f_area", name: "Área", type: "select", options: [{ id: "o_casa", name: "Casa" }] },
    { id: "f_n", name: "Horas", type: "number" },
    { id: "f_imp", name: "Importe", type: "money" },
    { id: "f_d", name: "Día", type: "date" },
  ],
} as unknown as DataType;
const field = (id: string) => type.fields.find((f) => f.id === id) as DataField;
const row = (id: string, values: DataRow["values"]): DataRow => ({ id, values, updated: 0 });
const v = (value: unknown): Painted => ({
  t: "v",
  value,
  integrity: "user",
  sensitivity: "public",
});

describe("one order (task 309)", () => {
  /** Each list as it has to come out. */
  const cases: [string, string[]][] = [
    ["accents and capitals aside", ["Álgebra", "biología", "Química", "Zoo"]],
    ["«ñ» after «n»", ["Nube", "Ñu", "Oca"]],
    ["a number by its value", ["Tema 2", "Tema 10", "Tema 10 bis", "Tema 101"]],
  ];
  const jumbled = (names: string[]) =>
    [...names].sort((a, b) => (a < b ? 1 : -1)).map((n, i) => [`r${i}`, n] as const);
  const places: [string, (names: string[]) => string[]][] = [
    [
      "a table's rows",
      (names) => {
        const view: DatabaseView = { layout: "table", sort: { field: "f_tema" } };
        const rows = jumbled(names).map(([id, n]) => row(id, { f_tema: n }));
        return sortRows(rows, type, view).map((r) => String(r.values.f_tema));
      },
    ],
    [
      "a table's groups by a text",
      (names) =>
        groupRows(
          jumbled(names).map(([id, n]) => row(id, { f_tema: n })),
          field("f_tema"),
          {},
          "UTC",
        ).map((g) => g.key),
    ],
    [
      "a table's groups by the records it points to",
      (names) => {
        const titles = Object.fromEntries(jumbled(names));
        const rows = Object.keys(titles).map((id) => row(`x${id}`, { f_con: [id] }));
        return groupRows(rows, field("f_con"), titles, "UTC").map((g) => titles[g.key] as string);
      },
    ],
    [
      "the phone's list",
      (names) =>
        phoneSections(
          type,
          jumbled(names).map(([id, n]) => row(id, { f_t: n })),
        ).flatMap((s) => s.rows.map((r) => String(r.values.f_t))),
    ],
  ];
  for (const [place, order] of places)
    it.each(cases)(`task 309 · ${place}: %s`, (_what, names) => {
      expect(order(names)).toEqual(names);
    });
  it("task 309 · groups with no title go after the ones with one, and the rows of none last", () => {
    const rows = [row("a", {}), row("b", { f_con: ["e_gone"] }), row("c", { f_con: ["e_1"] })];
    expect(groupRows(rows, field("f_con"), { e_1: "Zoe" }, "UTC").map((g) => g.key)).toEqual([
      "e_1",
      "e_gone",
      "",
    ]);
  });
});

describe("one way to write a number (task 309)", () => {
  const plain = (s: string | null) => s?.replace(/\s/g, " ");
  const cases: [number, string, string][] = [
    [2805, "2.805", "2,805"],
    [1234.5, "1.234,5", "1,234.5"],
    [-1234.5, "-1.234,5", "-1,234.5"],
    [0.1 + 0.2, "0,3", "0.3"],
    [7, "7", "7"],
  ];
  const locale = { es: "es-ES", en: "en-GB" } as const;
  const places: [string, (n: number, lang: "es" | "en") => string | null][] = [
    ["a cell nobody types in", (n, l) => ghostText(field("f_n"), n, locale[l], 0, true)],
    [
      "a table's foot",
      (n, l) => calcText({ kind: "number", n }, field("f_n"), locale[l], translator(l)),
    ],
    ["a figure of an answer", (n, l) => number(n, 2, locale[l])],
    ["a value of an answer", (n, l) => textOf(v(n), (x) => valueText(x, l))],
    [
      "a record of an answer",
      (n, l) =>
        textOf({ t: "rec", integrity: "user", fields: { title: v(n) } }, (x) => valueText(x, l)),
    ],
  ];
  it.each(places)("task 309 · %s", (_place, says) => {
    expect(cases.map(([n]) => [n, says(n, "es"), says(n, "en")])).toEqual(cases);
  });
  it("task 309 · a value of an answer keeps the decimals its cell shows", () => {
    expect(showValue(field("f_n"), 0.0625, "es-ES")).toBe("0,0625");
    expect(valueText(0.0625, "es")).toBe("0,0625");
  });
  it("task 309 · an amount of money, never as it is stored", () => {
    const amount = { amount: 1234.5, currency: "EUR" };
    for (const [lang, said] of [
      ["es", "1.234,50 €"],
      ["en", "€1,234.50"],
    ] as const) {
      expect(plain(showValue(field("f_imp"), amount, locale[lang]))).toBe(said);
      expect(plain(moneyText(amount, lang))).toBe(said);
      expect(plain(textOf(v(amount), (x) => valueText(x, lang)))).toBe(said);
    }
  });
  it("task 309 · «1.000» already written is a thousand results, not one", () => {
    const t = translator("es");
    expect(t("chat.w.n", { n: number(1000, 0, "es-ES") })).toBe("1.000 resultados");
    expect(t("chat.w.n", { n: number(1, 0, "es-ES") })).toBe("1 resultado");
  });
});

describe("one search (task 309)", () => {
  const rows = [
    row("cena", {
      f_t: "Cena de Navidad",
      f_con: ["e_ana"],
      f_area: "o_casa",
      f_imp: { amount: -1234.5, currency: "EUR" },
      f_d: "2026-12-24",
    }),
    row("clase", { f_t: "Clase de Álgebra", f_tema: "Tema 10", f_n: 2805.5 }),
  ];
  const titles = { e_ana: "Ana" };
  const find = (q: string) => foundRows(type, rows, titles, q, "es").map((r) => r.id);
  // The table and the phone's list look with this one (`foundRows`): what each does with it is e2e-boni's.
  it.each([
    ["ana cena", ["cena"]],
    ["NAVIDAD ana", ["cena"]],
    ["algebra 10", ["clase"]],
    ["casa", ["cena"]],
    ["-1.234,50", ["cena"]],
    ["−1.234,50 €", ["cena"]],
    ["24 dic", ["cena"]],
    ["2805,5", ["clase"]],
    ["2.805,5", ["clase"]],
    ["cena algebra", []],
    ["  ", ["cena", "clase"]],
  ])("task 309 · a table's rows and the phone's: «%s»", (q, ids) => {
    expect(find(q)).toEqual(ids);
  });
  it("task 309 · in English it reads the cells as English shows them", () => {
    const found = (q: string) => foundRows(type, rows, titles, q, "en").map((r) => r.id);
    expect(["24 dec", "€1,234.50", "2,805.5", "ana cena"].map(found)).toEqual([
      ["cena"],
      ["cena"],
      ["clase"],
      ["cena"],
    ]);
  });
  it("task 309 · a title in the chat's lists and in a relation's: the same words, in any order", () => {
    const said = "Cena de Navidad · Ana";
    for (const q of ["ana cena", "navidád", " "]) expect(hasWords(said, wordsOf(q))).toBe(true);
    expect(hasWords(said, wordsOf("ana comida"))).toBe(false);
  });
});
