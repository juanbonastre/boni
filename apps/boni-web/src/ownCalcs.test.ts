/** D-170 (docs/vistas.md §4): what a view's code is given of a row, and what a button puts in it. */
import type { OwnSet } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { CalcValue, DataField, DataRow, DataType, DataValue } from "./core/agent.ts";
import { calcInput, putInto, wouldPut } from "./ownCalcs.ts";

const f = (type: string, more = {}) =>
  ({ id: "f_x", key: "x", name: "X", type, ...more }) as unknown as DataField;
const options = [
  { id: "o_1", name: "Por leer" },
  { id: "o_2", name: "Leído" },
];

describe("D-170: a view's calculations and buttons", () => {
  it("the code is given an amount's number, an option's and a record's name, a box never touched as no, and nothing as null", () => {
    const given = (field: DataField, v: DataValue | undefined) =>
      calcInput(field, v, { e_1: "Rayuela" });
    expect(given(f("money"), { amount: 12.5, currency: "EUR" })).toBe(12.5);
    expect(given(f("select", { options }), "o_2")).toBe("Leído");
    expect(given(f("select", { options }), "o_quitada")).toBeNull();
    expect(given(f("multiselect", { options }), ["o_1", "o_quitada"])).toEqual(["Por leer"]);
    expect(given(f("relation"), ["e_1", "e_otra"])).toEqual(["Rayuela"]);
    expect(given(f("relation"), "e_1")).toBe("Rayuela");
    expect(given(f("checkbox"), undefined)).toBe(false);
    expect(given(f("file"), "abc")).toBeNull();
    for (const none of [undefined, null, "", []]) expect(given(f("number"), none)).toBeNull();
    expect(given(f("number"), 0)).toBe(0);
  });

  it("what is put in a column is what the server would take, and what does not fit is no value of it", () => {
    expect(putInto(f("money"), 5, false, { amount: 1, currency: "USD" })).toEqual({
      amount: 5,
      currency: "USD",
    });
    expect(putInto(f("money"), 5)).toEqual({ amount: 5, currency: "EUR" });
    expect(putInto(f("text"), "  hola ")).toBe("hola");
    expect(putInto(f("text"), "   ")).toBeNull();
    expect(putInto(f("duration"), 37.4)).toBe(37);
    expect(putInto(f("time"), "09:30")).toBe("09:30");
    expect(putInto(f("url"), "ejemplo.example")).toBe("https://ejemplo.example");
    expect(putInto(f("email"), "ejemplo.ana@example.com")).toBe("ejemplo.ana@example.com");
    expect(putInto(f("select", { options }), "leido")).toBe("o_2");
    expect(putInto(f("multiselect", { options }), "Por leer")).toEqual(["o_1"]);
    for (const [field, v] of [
      [f("number"), "tres"],
      [f("date"), "2026-02-31"],
      [f("time"), "25:00"],
      [f("checkbox"), "sí"],
      [f("select", { options }), "Otra"],
      [f("relation"), "e_1"],
      [f("duration"), -5],
    ] as [DataField, CalcValue][])
      expect(putInto(field, v), field.type).toBeUndefined();
    expect(putInto(f("number"), null, true)).toBeUndefined();
    expect(putInto(f("date"), null, true)).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it("a button is not there when it cannot, waits for its calculation or with nothing to change, and else says every value", () => {
    const fields = [
      { ...f("number"), id: "f_n" },
      { ...f("text"), id: "f_t" },
    ];
    const type = { id: "t_x", name: "X", titleField: "f_t", fields } as unknown as DataType;
    const row = { id: "e_1", values: { f_n: 1, f_t: "uno" } } as unknown as DataRow;
    const slots = new Map(fields.map((x) => [x.id === "f_n" ? "n" : "t", x]));
    const would = (set: Record<string, OwnSet>, calc?: CalcValue, of = type, at = slots) =>
      wouldPut(set, at, of, row, () => calc);
    expect(would({ n: { calc: "c" }, t: "dos" }, 2)).toEqual([
      { field: "f_n", value: 2 },
      { field: "f_t", value: "dos" },
    ]);
    expect(would({ n: { calc: "c" } }, undefined)).toBe("waiting");
    expect(would({ n: { calc: "c" } }, null)).toBe("waiting");
    expect(would({ n: 1 })).toBe("waiting");
    expect(would({ n: "muchas" })).toBeNull();
    expect(would({ otro: 1 })).toBeNull();
    expect(would({ n: 2 }, undefined, { ...type, readOnly: true } as DataType)).toBeNull();
  });
});
