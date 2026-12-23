import { describe, expect, it } from "vitest";
import { isCodeTitle, recordSays, type SaysType } from "./recordSays.ts";

const move: SaysType = {
  titleField: "t",
  roles: { date: "d", amount: "a", category: "c" },
  fields: [
    { id: "t", type: "text" },
    { id: "d", type: "date" },
    { id: "a", type: "number" },
    { id: "k", type: "select", options: [{ id: "o1", name: "Banco" }] },
    { id: "c", type: "relation" },
    { id: "n", type: "text" },
  ],
};
const titles = (id: string) => ({ r1: "comida/super", r2: "ocio" })[id];

describe("what tells a record from another (task 221, 126)", () => {
  it("a record named by a code says its amount, its text or its category, and its day", () => {
    const values = { t: "2026-12-21-62-662", d: "2026-12-21", a: -106.46, k: "o1", c: "r1" };
    expect(recordSays(move, { ...values, n: "Mercado" }, titles)).toEqual({
      amount: { amount: -106.46, currency: "EUR" },
      words: "Mercado",
      date: "2026-12-21",
    });
    expect(recordSays(move, values, titles).words).toBe("comida/super");
    expect(recordSays(move, { ...values, c: null }, titles).words).toBe("Banco");
  });

  it("one with a name of its own leaves its texts out, unless it says nothing else", () => {
    expect(recordSays(move, { t: "Comida", n: "Europe/Madrid", d: "2026-12-21" }, titles)).toEqual({
      date: "2026-12-21",
    });
    expect(recordSays(move, { t: "Comida", n: "Con Ana" }, titles)).toEqual({ words: "Con Ana" });
    expect(recordSays(move, { t: "Vacía" }, titles)).toEqual({});
  });

  it("without roles, by the fields' types; what is archived or hidden is not said", () => {
    const def: SaysType = {
      titleField: "t",
      fields: [
        { id: "t", type: "text" },
        { id: "x", type: "money", archived: true },
        { id: "m", type: "money" },
        { id: "at", type: "datetime" },
        { id: "n", type: "number" },
      ],
    };
    const m = { amount: 3, currency: "USD" };
    expect(
      recordSays(def, { t: "Cena", x: 9, m, n: 5, at: "2026-01-02T10:00:00Z" }, titles),
    ).toEqual({ amount: m, date: "2026-01-02T10:00:00Z" });
    // A number with no role is only a number.
    expect(recordSays(def, { t: "Cena", n: 5 }, titles)).toEqual({});
  });

  it("a code is numbers in several parts or an id; a day, a year and a name with numbers are names", () => {
    for (const x of [
      "2026-12-21-62-662",
      "2025-12-27-03-303",
      "01JC4Z8K6V9QW3E5R7T9Y1P3A5",
      "3f2b8c1e-9d4a-4b6f-8e2a-1c5d7f9b0a3e",
    ])
      expect(isCodeTitle(x), x).toBe(true);
    for (const x of ["2026-12-21", "1984", "Bizum 12-3-4-5", "600 123 456", ""])
      expect(isCodeTitle(x), x).toBe(false);
  });
});
