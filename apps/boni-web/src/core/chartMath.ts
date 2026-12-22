import * as F from "./format.ts";

/** Pure helpers for axes and number formats, in the app's language (`core/format.ts`). */

/** Clean axis ticks from 0 up to at least `max`: 0, 50, 100, 150 ... about `count` steps. */
export function ticks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const n = Math.max(1, Math.ceil(max / step - 1e-9));
  // Rounded: 3 × 0.1 is 0.30000000000000004 in floating point, and an axis must read 0,3.
  return Array.from({ length: n + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** Money: "1.234,56 €", "€1,234.56"; or without decimals ("1.235 €") when `decimals` is false. */
export const euros = (value: number, decimals = true): string =>
  plain(F.money(value, { decimals }));
/** An axis measures a label by its letters: a plain space, not the one that never breaks. */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

/** Best format for a label: no decimals from 100 up. */
export const eurosAuto = (value: number) => euros(value, Math.abs(value) < 100);

/** Plain number, with one decimal at most: 1.234 or 2,5; "1,234" or "2.5" in English. */
export const number = (value: number): string => F.number(value, 1);

/** A value in the chart's unit: money ("EUR") or a plain count (""). */
export const format = (value: number, unit = "EUR", decimals = true) =>
  unit === "EUR" ? euros(value, decimals) : number(value);

/** Best format for a label in the chart's unit. */
export const formatAuto = (value: number, unit = "EUR") =>
  unit === "EUR" ? eurosAuto(value) : number(value);

/** Percentage with one decimal: "51,6 %", "51.6%". */
export const share = (value: number) =>
  `${number(value)}${F.formatLanguage() === "en" ? "" : " "}%`;
/** The same with its sign: "+51,6 %", "-3 %". */
export const percent = (value: number) => `${value > 0 ? "+" : ""}${share(value)}`;

/** Show every n-th axis label so that at most `maxLabels` fit (the last one is always shown). */
export const labelStep = (count: number, maxLabels: number) =>
  maxLabels <= 0 || count <= maxLabels ? 1 : Math.ceil(count / maxLabels);

/** Compact axis tick: 0, 50, 1K, 2,5K. */
export function compact(value: number): string {
  // Millions as "M" (a "1000K" label does not fit the axis).
  if (Math.abs(value) >= 1_000_000) return `${F.number(value / 1_000_000, 1)}M`;
  if (Math.abs(value) >= 1000) return `${F.number(value / 1000, 1)}K`;
  return F.number(value, 12);
}
