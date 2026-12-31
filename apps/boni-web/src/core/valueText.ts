/** A value of a record as text, in the words of the app's language. */
import { day, dayAndTime, localeOf, money, wholeNumber } from "./format.ts";
import { maybeYear } from "./years.ts";

export type T = (k: string, p?: Record<string, string | number>) => string;

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

const CIVIL_DAY = /^\d{4}-\d{2}-\d{2}$/;

const isAmount = (v: unknown): v is { amount: number; currency: string } =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as { amount?: unknown }).amount === "number" &&
  typeof (v as { currency?: unknown }).currency === "string";

/**
 * A value as text, as a person reads it and as the tables write it (task 309): an instant or a day as a date in the
 * user's language and zone, never in ISO form (decided 2026-11-02); a number, an amount of money, several values
 * joined; the rest as it is. `year`: whether a number is known to be a year, or not to be (core/years.ts).
 */
export function valueText(v: unknown, lang: string, year: boolean | null = null): string {
  const locale = localeOf(lang);
  if (typeof v === "string" && INSTANT.test(v)) {
    const ms = Date.parse(v);
    if (!Number.isNaN(ms)) return dayAndTime(ms, locale);
  }
  if (typeof v === "string" && CIVIL_DAY.test(v)) return day(v, locale);
  if (typeof v === "number") return (year ?? maybeYear(v)) ? String(v) : wholeNumber(v, locale);
  if (Array.isArray(v)) return v.map((x) => valueText(x, lang, year)).join(", ");
  if (isAmount(v)) return money(v.amount, { currency: v.currency, locale });
  if (typeof v === "boolean") return v ? "✓" : "✗";
  return typeof v === "string" ? v : JSON.stringify(v);
}
