// A table's calculation under a column (task 76; Notion's «Calcular»): what each kind of column can calculate and the result over the rows the view shows. Its groups («Agrupar») are `groupRows` of @boni/views.
import { type Calc, currencyOf } from "@boni/views";
import type { DataField, DataRow, DataType, DataValue } from "./agent.ts";

const NUMBERS = new Set(["number", "money", "duration"]);
const DATES = new Set(["date", "datetime"]);
const BY_COUNT: readonly Calc[] = [
  "count",
  "filled",
  "empty",
  "unique",
  "percentFilled",
  "percentEmpty",
];

/** The calculations a column offers, in Notion's order: every column counts; numbers, dates and boxes have theirs. */
export function calcsFor(field: DataField): readonly Calc[] {
  if (field.type === "checkbox") return ["count", "checked", "unchecked", "percentChecked"];
  if (NUMBERS.has(field.type))
    return [...BY_COUNT, "sum", "average", "median", "min", "max", "range"];
  if (DATES.has(field.type)) return [...BY_COUNT, "earliest", "latest", "range"];
  return BY_COUNT;
}

/** What a calculation gives: a count, a percentage, a number of the column's kind, a date, or a span of days. */
export type CalcResult =
  | { kind: "count"; n: number }
  | { kind: "percent"; n: number }
  | { kind: "number"; n: number; currency?: string }
  | { kind: "date"; value: string }
  | { kind: "days"; n: number }
  | null;

const isEmpty = (v: DataValue | undefined) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
const amountOf = (v: DataValue | undefined): number | null =>
  typeof v === "number"
    ? v
    : v && typeof v === "object" && !Array.isArray(v) && typeof v.amount === "number"
      ? v.amount
      : null;
const DAY = 86_400_000;
// Loops, not Math.max(...xs): spreading a very long list overflows the stack.
const most = (xs: number[]) => xs.reduce((a, b) => (b > a ? b : a), Number.NEGATIVE_INFINITY);
const least = (xs: number[]) => xs.reduce((a, b) => (b < a ? b : a), Number.POSITIVE_INFINITY);
const timeOf = (field: DataField, v: string) =>
  Date.parse(field.type === "date" ? `${v.slice(0, 10)}T12:00:00Z` : v);

/** The currency of each row's amount, when the column is the plain number that is the collection's amount. */
export const currencyIn = (type: DataType, field: DataField) =>
  field.type === "number" && field.id === type.roles?.amount
    ? (r: DataRow) => currencyOf(type.fields, r.values, r.values[field.id])
    : undefined;

/**
 * A column's calculation over the rows (in one pass for counts; numbers and dates sorted once). Null: nothing.
 * `currency`: a row's, when another column says it (`currencyIn`).
 */
export function calcValue(
  calc: Calc,
  field: DataField,
  rows: readonly DataRow[],
  currency?: (r: DataRow) => string,
): CalcResult {
  const total = rows.length;
  const values = rows.map((r) => r.values[field.id]);
  const pct = (n: number) => ({ kind: "percent" as const, n: total ? (n / total) * 100 : 0 });
  switch (calc) {
    case "count":
      return { kind: "count", n: total };
    case "filled":
    case "empty":
    case "percentFilled":
    case "percentEmpty": {
      const empty = values.filter(isEmpty).length;
      if (calc === "filled") return { kind: "count", n: total - empty };
      if (calc === "empty") return { kind: "count", n: empty };
      return pct(calc === "percentEmpty" ? empty : total - empty);
    }
    case "unique": {
      const seen = new Set<string>();
      for (const v of values) {
        if (isEmpty(v)) continue;
        for (const x of Array.isArray(v) ? v : [v]) seen.add(JSON.stringify(x));
      }
      return { kind: "count", n: seen.size };
    }
    case "checked":
    case "unchecked":
    case "percentChecked": {
      const on = values.filter((v) => v === true).length;
      if (calc === "checked") return { kind: "count", n: on };
      if (calc === "unchecked") return { kind: "count", n: total - on };
      return pct(on);
    }
    case "earliest":
    case "latest": {
      let best: string | null = null;
      let at = 0;
      for (const v of values) {
        if (typeof v !== "string" || !v) continue;
        const t = timeOf(field, v);
        if (Number.isNaN(t)) continue;
        if (best === null || (calc === "earliest" ? t < at : t > at)) {
          best = v;
          at = t;
        }
      }
      return best === null ? null : { kind: "date", value: best };
    }
    default:
      break;
  }
  if (DATES.has(field.type) && calc === "range") {
    const times = values
      .filter((v): v is string => typeof v === "string" && !!v)
      .map((v) => timeOf(field, v))
      .filter((t) => !Number.isNaN(t));
    if (!times.length) return null;
    return { kind: "days", n: Math.round((most(times) - least(times)) / DAY) };
  }
  const nums: number[] = [];
  let own: string | undefined;
  let said: string | undefined;
  for (const [i, v] of values.entries()) {
    const n = amountOf(v);
    if (n === null) continue;
    nums.push(n);
    // Euros and yen together add up to nothing (task 257), also when the currency is another column's (task 285).
    if (v && typeof v === "object" && !Array.isArray(v)) {
      own ??= v.currency;
      if (v.currency !== own) return null;
    } else if (currency) {
      const is = currency(rows[i] as DataRow);
      said ??= is;
      if (is !== said) return null;
    }
  }
  if (!nums.length) return null;
  const num = (n: number) => ({ kind: "number" as const, n, ...(own ? { currency: own } : {}) });
  const sum = nums.reduce((a, b) => a + b, 0);
  switch (calc) {
    case "sum":
      return num(sum);
    case "average":
      return num(sum / nums.length);
    case "median": {
      const s = [...nums].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return num(s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2);
    }
    case "min":
      return num(least(nums));
    case "max":
      return num(most(nums));
    case "range":
      return num(most(nums) - least(nums));
    default:
      return null;
  }
}
