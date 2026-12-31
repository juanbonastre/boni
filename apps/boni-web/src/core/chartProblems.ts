import type { T } from "../i18n.ts";
import { needsValues } from "./chartBuilder.ts";
import type { ChartSpec } from "./contract.ts";

/** A chart's settings that can hold something the server would refuse (`validate`, packages/views/src/chart.ts). */
export type ChartField = "title" | "collection" | "months" | "days" | "range" | `filter.${number}`;
export type ChartProblems = Partial<Record<ChartField, string>>;

/** The years a period may name: before or after them it is a slip, and its days would be tens of thousands. */
export const FIRST_YEAR = 1900;
export const LAST_YEAR = 2100;
export const impossibleYear = (day: string): boolean => {
  const y = Number(/^(\d+)-/.exec(day)?.[1] ?? FIRST_YEAR);
  return y < FIRST_YEAR || y > LAST_YEAR;
};

export const MAX_MONTHS = 60;
export const MAX_DAYS = 731;

/**
 * What is wrong with a chart being edited, by the field that has it and in the reader's language: said next to that
 * field while the chart is written, instead of the server's words for the whole of it (task 219).
 */
export function chartProblems(t: T, spec: ChartSpec): ChartProblems {
  const out: ChartProblems = {};
  if (!spec.title.trim()) out.title = t("editor.err.title");
  // Not chosen yet: there is nothing else to say of it.
  if (spec.collection === "") return { ...out, collection: t("editor.err.collection") };
  const p = spec.period;
  const outside = (n: number | null | undefined, max: number) => !n || n < 1 || n > max;
  if (p.kind === "last_months" && outside(p.months, MAX_MONTHS))
    out.months = t("editor.err.between", { max: MAX_MONTHS });
  if (p.kind === "last_days" && outside(p.days, MAX_DAYS))
    out.days = t("editor.err.between", { max: MAX_DAYS });
  if (p.kind === "range") {
    if (!p.start || !p.end) out.range = t("editor.err.range");
    else if (impossibleYear(p.start) || impossibleYear(p.end))
      out.range = t("control.year", { from: FIRST_YEAR, to: LAST_YEAR });
    else if (p.start > p.end) out.range = t("editor.err.reversed");
  }
  spec.filters.forEach((f, i) => {
    if (needsValues(f.op) && !f.values.length) out[`filter.${i}`] = t("editor.err.filter");
  });
  return out;
}

/** The first of them, for the card where the chart would be. */
export const firstProblem = (p: ChartProblems): string | null => Object.values(p)[0] ?? null;
