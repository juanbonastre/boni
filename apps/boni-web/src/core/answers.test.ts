import { describe, expect, it } from "vitest";
import { durationText, durationWords, numberText, parseDuration, parseNumber } from "./answers.ts";

describe("a number typed on a question's card (§3.4)", () => {
  it("reads Spanish: a comma decimal and dots in thousands", () => {
    expect(parseNumber("12,5", "es")).toBe(12.5);
    expect(parseNumber("1.250", "es")).toBe(1250);
    expect(parseNumber("1.250,75", "es")).toBe(1250.75);
    expect(parseNumber("1 250", "es")).toBe(1250);
    expect(parseNumber("-3", "es")).toBe(-3);
    expect(parseNumber(",5", "es")).toBe(0.5);
    // A dot as a decimal, as people also write it.
    expect(parseNumber("12.5", "es")).toBe(12.5);
  });

  it("reads English: a dot decimal and commas in thousands", () => {
    expect(parseNumber("12.5", "en")).toBe(12.5);
    expect(parseNumber("1,250", "en")).toBe(1250);
    expect(parseNumber("1,250.75", "en")).toBe(1250.75);
    expect(parseNumber("12,5", "en")).toBe(12.5);
  });

  it("refuses what is not a number", () => {
    for (const x of ["", " ", "doce", "12a", "5,", "1,2,3", "1.250,5.3", "--3", "1e5", "Infinity"])
      expect(parseNumber(x, "es")).toBeNull();
    expect(parseNumber("9".repeat(17), "es")).toBeNull();
  });
});

describe("a number typed in a cell (problem 31)", () => {
  it("problem 31 · thousands and decimals by the language, never a thousand times less", () => {
    expect(parseNumber("2.500", "es")).toBe(2500);
    expect(parseNumber("2,5", "es")).toBe(2.5);
    expect(parseNumber("1.234,5", "es")).toBe(1234.5);
    expect(parseNumber("2,500", "en")).toBe(2500);
    expect(parseNumber("2.5", "en")).toBe(2.5);
    expect(parseNumber("1,234.5", "en")).toBe(1234.5);
    expect(parseNumber("12.500.000", "es")).toBe(12_500_000);
    expect(parseNumber("-1 250,5", "es")).toBe(-1250.5);
  });

  it("problem 31 · with both signs the last is the decimal, in either language", () => {
    expect(parseNumber("1,234.5", "es")).toBe(1234.5);
    expect(parseNumber("1.234,5", "en")).toBe(1234.5);
    expect(parseNumber("1.234.567,891", "es")).toBe(1234567.891);
  });

  it("problem 31 · what could be read two ways, or groups badly, is refused", () => {
    for (const x of ["1234.567", "0.500", "12.34,5", "1.234.5", "1.234,5,6", "12 50", "1 2 3"])
      expect(parseNumber(x, "es"), x).toBeNull();
    for (const x of ["1234,567", "0,500", "1.234.567", "1 250,500"])
      expect(parseNumber(x, "en"), x).toBeNull();
  });

  it("problem 31 · what a cell shows reads back as the same number", () => {
    for (const lang of ["es", "en"])
      for (const n of [0, 2.5, -2.5, 1.234, 0.5, 0.125, 2500, 1234567.891, 1e-7, 1e15])
        expect(parseNumber(numberText(n, lang), lang), `${n} ${lang}`).toBe(n);
    expect(numberText(1.234, "es")).toBe("1,234");
  });

  it("D-151 · a very small number opens with every figure it has", () => {
    expect(numberText(1.234567890123e-12, "es")).toBe("0,000000000001234567890123");
    expect(numberText(-3.0859268526546654e-8, "en")).toBe("-0.000000030859268526546654");
    expect(numberText(1e21, "es")).toBe("1000000000000000000000");
  });
});

describe("a duration typed in a cell (problem 18)", () => {
  it("problem 18 · reads it as the cell writes it and as people do", () => {
    const read: [string, number][] = [
      ["90", 90],
      ["1h30", 90],
      ["1:30", 90],
      ["2h", 120],
      ["1h 15min", 75],
      ["2 h 30 min", 150],
      ["45 min", 45],
      ["1,5h", 90],
      ["1.5 h", 90],
      ["1,1 h", 66],
      ["2 horas", 120],
      ["1 Hour 5 minutes", 65],
      ["0", 0],
      // In words, as quick create reads them (D-162).
      ["media hora", 30],
      ["Una hora", 60],
      ["una hora y media", 90],
      ["1 hora y 20 minutos", 80],
      ["tres cuartos de hora", 45],
      ["half an hour", 30],
      ["an hour and a half", 90],
    ];
    for (const [text, min] of read) expect(parseDuration(text), text).toBe(min);
    for (const min of [0, 5, 60, 90, 1441]) expect(parseDuration(durationText(min))).toBe(min);
  });

  it("problem 18 · refuses what it cannot read, never another duration", () => {
    for (const x of [
      "",
      "1,5",
      "-30",
      "1:75",
      "1h 90min",
      "1,33h",
      "doce",
      "1h30x",
      "h",
      "9".repeat(20),
      "media",
      "una hora antes",
      "correr media hora",
    ])
      expect(parseDuration(x), x).toBeNull();
  });
});

it("problem 250 · a duration is said as people say it", () => {
  expect([15, 60, 90, 0].map(durationWords)).toEqual(["15 min", "1 h", "1 h 30 min", "0 min"]);
  // As Boni Calendar writes them, without what is zero (360).
  expect([15, 60, 75, 0].map(durationText)).toEqual(["15min", "1h", "1h 15min", "0min"]);
});
