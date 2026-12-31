import { describe, expect, it } from "vitest";
import { label } from "./label.ts";
import { MAX_NAME, sameName } from "./names.ts";
import type { FieldDef, FieldType } from "./schema.ts";
import { checkValue, convertValue, isDay, nameWith } from "./values.ts";

const L = label("user", "public", []);
const field = (type: FieldType, extra: Partial<FieldDef> = {}): FieldDef => ({
  id: "f_x",
  key: "x",
  name: "X",
  type,
  label: L,
  ...(type === "select" || type === "multiselect"
    ? {
        options: [
          { id: "o_a", name: "Leyendo", label: L },
          { id: "o_b", name: "Leído", label: L },
        ],
      }
    : {}),
  ...extra,
});

const good = (type: FieldType, v: unknown, extra?: Partial<FieldDef>) =>
  checkValue(field(type, extra), v);

describe("checkValue", () => {
  it("accepts what fits and normalises it", () => {
    expect(good("text", "  hola ")).toEqual({ ok: true, value: "hola" });
    expect(good("number", 12.5)).toEqual({ ok: true, value: 12.5 });
    expect(good("money", { amount: -1.6, currency: "EUR" })).toEqual({
      ok: true,
      value: { amount: -1.6, currency: "EUR" },
    });
    expect(good("select", "o_a")).toEqual({ ok: true, value: "o_a" });
    expect(good("multiselect", ["o_b", "o_a", "o_b"])).toEqual({ ok: true, value: ["o_a", "o_b"] });
    expect(good("date", "2024-02-29")).toEqual({ ok: true, value: "2024-02-29" });
    expect(good("time", "09:05")).toEqual({ ok: true, value: "09:05" });
    expect(good("datetime", "2026-10-19T20:14:00+02:00").ok).toBe(true);
    expect(good("dates", ["2026-10-20", "2026-10-19"])).toEqual({
      ok: true,
      value: ["2026-10-19", "2026-10-20"],
    });
    expect(good("duration", 90).ok).toBe(true);
    expect(good("url", "https://example.com/a").ok).toBe(true);
    expect(good("email", "ejemplo.ana@example.com").ok).toBe(true);
    expect(good("phone", "+34 600 000 000").ok).toBe(true);
    expect(good("relation", "e_1", { relation: { target: "t_libro", many: false } }).ok).toBe(true);
    expect(
      good("relation", ["e_1", "e_1", "e_2"], { relation: { target: "t_libro", many: true } }),
    ).toEqual({ ok: true, value: ["e_1", "e_2"] });
    expect(good("file", "a".repeat(64)).ok).toBe(true);
    for (const t of ["text", "number", "date", "relation"] as const)
      expect(good(t, null)).toEqual({ ok: true, value: null });
  });

  it("refuses what does not fit, never storing it half-right", () => {
    const refused: [FieldType, unknown][] = [
      ["text", 3],
      ["text", "x".repeat(10_001)],
      ["number", Number.NaN],
      ["number", "3"],
      ["money", { amount: 1, currency: "eur" }],
      ["money", { amount: 1, currency: "EUR", extra: 1 }],
      ["select", "Leyendo"], // the option's name is not its id
      ["multiselect", ["o_a", "o_z"]],
      ["checkbox", "true"],
      ["date", "2025-02-29"],
      ["date", "2026-13-01"],
      ["time", "24:00"],
      ["datetime", "2026-10-19T20:14"], // no zone: not an instant
      ["duration", 1.5],
      ["url", "javascript:alert(1)"],
      ["url", "javascript://example.com/%0aalert(1)"], // with a host too, it is no web address
      ["url", "file:///etc/passwd"],
      ["email", "no es correo"],
      ["file", "https://example.com/x.png"], // never a URL
    ];
    for (const [t, v] of refused)
      expect(good(t, v).ok, `${t} ${JSON.stringify(v)?.slice(0, 40)}`).toBe(false);
  });
});

describe("convertValue", () => {
  it("problem 178 · reads the number a text says in either way of writing it, and refuses one it would change", () => {
    const number = (x: string) => {
      const r = convertValue(field("text"), field("number"), x);
      return "value" in r ? r.value : null;
    };
    expect(["42", "-3", "12,5", "12.5", "1.234,56", "1,234.56", "1.234.567"].map(number)).toEqual([
      42, -3, 12.5, 12.5, 1234.56, 1234.56, 1_234_567,
    ]);
    // A thousand, or one and a bit; a code with its zeros; a phone; more figures than a number keeps; no number.
    const no = ["1.234", "0034611", "+34600000000", "1234567890123456789", "abc", "1.23.4", ""];
    expect(no.map(number)).toEqual(no.map(() => null));
  });
  it("converts what has an obvious meaning and refuses the rest", () => {
    const sel = field("select");
    expect(convertValue(sel, field("text"), "o_b")).toEqual({ ok: true, value: "Leído" });
    expect(convertValue(field("text"), sel, "leído")).toEqual({ ok: true, value: "o_b" });
    expect(convertValue(field("text"), field("number"), "12,5")).toEqual({ ok: true, value: 12.5 });
    expect(convertValue(field("money"), field("number"), { amount: 3, currency: "EUR" })).toEqual({
      ok: true,
      value: 3,
    });
    expect(convertValue(field("text"), field("checkbox"), "sí")).toEqual({ ok: true, value: true });
    expect(convertValue(field("text"), field("date"), "2026-10-19")).toEqual({
      ok: true,
      value: "2026-10-19",
    });
    expect(convertValue(field("text"), field("number"), "doce").ok).toBe(false);
    expect(convertValue(field("text"), sel, "Pendiente").ok).toBe(false);
  });
});

describe("names (task 217, problem 65)", () => {
  it("two names are the same whatever their capitals and accents; an «ñ» is a letter of its own", () => {
    expect(sameName("Categorias", "CATEGORÍAS")).toBe(true);
    expect(sameName("Pingüino", "pinguino")).toBe(true);
    expect(sameName("Año", "Ano")).toBe(false);
    expect(sameName("Libros", "Libro")).toBe(false);
  });
  it("a number or «(copia)» after a long name fits, and no emoji is halved", () => {
    expect(nameWith("Precio", " 2")).toBe("Precio 2");
    const long = nameWith(`${"n".repeat(77)}👩‍👧`, " 2");
    expect(long).toBe(`${"n".repeat(77)} 2`);
    // Whole ones: 38 of two units each, and the three of « 12».
    expect(nameWith("📚".repeat(40), " 12")).toBe(`${"📚".repeat(38)} 12`);
    expect(MAX_NAME).toBe(80);
  });
});

it("a day is one the calendar has, whole (task 294)", () => {
  for (const day of ["2026-02-28", "2024-02-29", "2026-12-31", "2000-02-29"])
    expect(isDay(day), day).toBe(true);
  for (const day of [
    "2026-02-29",
    "2026-02-30",
    "2026-04-31",
    "2100-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-05-00",
    "2026-5-1",
    "2026-05-01T10:00",
    " 2026-05-01",
    "",
    20260501,
    null,
  ])
    expect(isDay(day), String(day)).toBe(false);
});
