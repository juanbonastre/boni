/** A cell's value in words: as its table shows it, and as a search over the rows reads it. */
import type { DataField, DataValue } from "./agent.ts";
import { durationText, numberText } from "./answers.ts";
import { day, dayAndTime, localeOf, money, tidy, wholeNumber } from "./format.ts";

export function showValue(
  field: DataField,
  value: DataValue,
  locale: string,
  decimals = 0,
): string {
  if (value == null) return "";
  if (typeof value === "object" && !Array.isArray(value))
    return money(value.amount, { currency: value.currency, locale });
  if (field.type === "datetime" && typeof value === "string") return dayAndTime(value, locale);
  if (field.type === "date" && typeof value === "string") return day(value, locale);
  if (field.type === "dates" && Array.isArray(value))
    return value.map((d) => day(d, locale)).join(", ");
  if (field.type === "duration" && typeof value === "number") return durationText(value);
  // Its decimal sign is the language's, as it is typed («2,5»): «1.234» would read back as a thousand.
  if (typeof value === "number")
    return numberText(tidy(value), locale === "en-GB" ? "en" : "es", decimals);
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

/**
 * A value as the search reads it: an option by its name, a relation by its records' titles, a number with its thousands
 * and without them («2805 2.805»); a file or a box, nothing.
 */
export function shownText(
  f: DataField,
  v: DataValue,
  titles: Readonly<Record<string, string>>,
  lang: string,
): string {
  if (f.type === "file" || f.type === "checkbox") return "";
  const ids = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  if (f.type === "select" || f.type === "multiselect")
    return ids.map((id) => f.options?.find((o) => o.id === id)?.name ?? "").join(" ");
  if (f.relation) return ids.map((id) => titles[id] ?? "").join(" ");
  const shown = showValue(f, v, localeOf(lang));
  return f.type === "number" && typeof v === "number"
    ? `${shown} ${wholeNumber(v, localeOf(lang))}`
    : shown;
}
