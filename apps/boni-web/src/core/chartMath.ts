import { durationText } from "./answers.ts";
import type { ChartData } from "./contract.ts";
import * as F from "./format.ts";

/** Pure helpers for axes and number formats, in the app's language (`core/format.ts`). */

/** Clean axis ticks from 0 (from `min` or below, when it is under 0) up to at least `max`: 0, 50, 100, 150 ... about
 * `count` steps; 0 is always one of them. */
export function ticks(max: number, count = 4, min = 0): number[] {
  const [low, high] = [Math.min(min, 0), Math.max(max, 0)];
  if (!(high > low)) return [0, 1];
  const raw = (high - low) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const first = -Math.ceil(-low / step - 1e-9);
  const n = Math.max(1, Math.ceil(high / step - 1e-9) - first);
  // Rounded: 3 × 0.1 is 0.30000000000000004 in floating point, and an axis must read 0,3.
  return Array.from({ length: n + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

/** Money: "1.234,56 €", "€1,234.56"; or without decimals ("1.235 €") when `decimals` is false. */
export const euros = (value: number, decimals = true): string => amount(value, "EUR", decimals);
/** The same in any currency; one by a word of the owner's («yenes») after its number. */
const amount = (value: number, currency: string, decimals: boolean): string => {
  const text = F.money(value, { currency, decimals });
  return plain(/^[A-Z]{3}$/.test(currency) ? text : `${text} ${currency}`);
};
/** A chart's unit is a time ("min"), a plain count ("") or the currency of its amounts. */
export const isMoney = (unit: string) => unit !== "" && unit !== "min";
/** An axis measures a label by its letters: a plain space, not the one that never breaks. */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

/** Plain number, with one decimal at most: 1.234 or 2,5; "1,234" or "2.5" in English. */
export const number = (value: number): string => F.number(value, 1);

/** Minutes as a cell writes them, below zero too: «36h», «-1h 30min» (task 224). */
const minutes = (value: number) => {
  const whole = Math.round(Math.abs(value));
  return `${value < 0 && whole ? "-" : ""}${durationText(whole)}`;
};

/** A value in the chart's unit: money (its currency), a time in minutes ("min") or a plain count (""). */
export const format = (value: number, unit = "EUR", decimals = true) =>
  isMoney(unit) ? amount(value, unit, decimals) : unit === "min" ? minutes(value) : number(value);

/**
 * Whether its change is good news: spending more is not, earning more is. Of anything else (how many, or a sum of one of
 * the user's columns) only the user knows: null.
 */
export function goodNews(data: Pick<ChartData, "measure" | "delta_pct">): boolean | null {
  const delta = data.delta_pct;
  if (delta == null) return null;
  if (data.measure === "income") return delta > 0;
  return data.measure === "spending" || data.measure === "average" ? delta < 0 : null;
}

/** Best format for a label in the chart's unit: money has no decimals from 100 up. */
export const formatAuto = (value: number, unit = "EUR") =>
  format(value, unit, Math.abs(value) < 100);

/**
 * How the values shown together (a chart's labels, a bar list) are written, all with the same decimals: «90,00 €» beside
 * «136 €» reads as two kinds of amount (problems 404 to 406). `short`: money without its cents once any reaches 100;
 * a plain number has the decimals of the one that needs most, `digits` at most.
 */
export function alike(
  values: readonly number[],
  unit = "EUR",
  { short = false, digits = 1 } = {},
): (value: number) => string {
  if (isMoney(unit)) {
    const cents = !short || values.every((v) => Math.abs(v) < 100);
    return (v) => amount(v, unit, cents);
  }
  if (unit === "min") return minutes;
  const own = (v: number) => String(Number(v.toFixed(digits))).split(".")[1]?.length ?? 0;
  const least = Math.max(0, ...values.map(own));
  return (v) => F.number(v, least, undefined, least);
}

/** Percentage with one decimal: "51,6 %", "51.6%". */
export const share = (value: number) =>
  `${number(value)}${F.formatLanguage() === "en" ? "" : " "}%`;
/** Shares shown together, with the same decimals: «51,6 %» and «30,0 %». */
export const shares = (values: readonly number[]) => {
  const written = alike(values, "");
  return (value: number) => `${written(value)}${F.formatLanguage() === "en" ? "" : " "}%`;
};
/** A share with its sign: "+51,6 %", "-3 %". */
export const percent = (value: number) => `${value > 0 ? "+" : ""}${share(value)}`;

/** Show every n-th axis label so that at most `maxLabels` fit (the last one is always shown). */
export const labelStep = (count: number, maxLabels: number) =>
  maxLabels <= 0 || count <= maxLabels ? 1 : Math.ceil(count / maxLabels);

/** An axis' ticks in its unit: a time's go by whole hours once it has them (0, 10h, 20h), never 1.000 minutes. */
export const axisTicks = (max: number, count: number, unit = "", min = 0) =>
  unit === "min" && Math.max(max, -min) >= 120
    ? ticks(max / 60, count, min / 60).map((h) => h * 60)
    : ticks(max, count, min);

/** An axis tick, short, as the language does: «2,5 mil», «1 M»; «2.5K», «1M»; a time, «10h». */
export function compact(value: number, unit = ""): string {
  if (unit === "min") return Math.abs(value) >= 60 ? `${F.number(value / 60, 2)}h` : `${value}min`;
  const en = F.formatLanguage() === "en";
  if (Math.abs(value) >= 1_000_000) return `${F.number(value / 1_000_000, 2)}${en ? "M" : " M"}`;
  if (Math.abs(value) >= 1000) return `${F.number(value / 1000, 2)}${en ? "K" : " mil"}`;
  return F.number(value, 12);
}
