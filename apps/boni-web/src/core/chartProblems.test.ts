// What a chart being edited is told beside the field that has it (task 219).
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { newSpec, normalize } from "./chartBuilder.ts";
import { chartProblems, firstProblem, impossibleYear } from "./chartProblems.ts";
import type { ChartSpec, Period } from "./contract.ts";

const es = translator("es");
const spec = (period: Period, more: Partial<ChartSpec> = {}) =>
  normalize({ ...newSpec("Gasto"), period, ...more });

describe("a chart's settings (problems 188 and 189)", () => {
  it("problem 189 · 0 and an empty box are refused like 61, never turned into another period", () => {
    for (const months of [0, null, 61])
      expect(chartProblems(es, spec({ kind: "last_months", months }))).toEqual({
        months: "Entre 1 y 60",
      });
    expect(chartProblems(es, spec({ kind: "last_days", days: null }))).toEqual({
      days: "Entre 1 y 731",
    });
    // Chosen with no number yet, it starts with one.
    expect(chartProblems(es, spec({ kind: "last_months" }))).toEqual({});
  });
  it("problem 188 · says it in the reader's language", () => {
    const bad = spec({ kind: "range", start: "2026-02-01", end: "2026-01-01" }, { title: " " });
    expect(chartProblems(es, bad)).toEqual({
      title: "Falta el título",
      range: "«Desde» es posterior a «Hasta»",
    });
    expect(firstProblem(chartProblems(translator("en"), bad))).toBe("The title is missing");
  });
  it("problem 193 · a year nobody means is refused", () => {
    expect(["0001-01-01", "22026-01-01", "2101-01-01"].map(impossibleYear)).toEqual([
      true,
      true,
      true,
    ]);
    expect(["1900-01-01", "2100-12-31", ""].map(impossibleYear)).toEqual([false, false, false]);
    expect(
      chartProblems(es, spec({ kind: "range", start: "0202-01-01", end: "2026-01-01" })).range,
    ).toBe("El año va de 1900 a 2100");
  });
});
