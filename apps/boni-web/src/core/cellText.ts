/** A cell's value in words: as its table shows it, and as a search over the rows reads it. */

import type { T } from "../i18n.ts";
import type { DataField, DataValue } from "./agent.ts";
import { durationText, numberText } from "./answers.ts";
import { dateFormat, day, dayAndTime, localeOf, money, tidy, wholeNumber } from "./format.ts";
import { linkedName } from "./recordLine.ts";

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

/** A group of a date's (`periodOf`) in words: «19 dic 2026», «14–20 dic 2026» or «Diciembre de 2026». */
function periodText(key: string, locale: string): string {
  const at = (d: string) => new Date(`${d}T00:00:00Z`);
  const [from = "", to] = key.split("/");
  if (to)
    return dateFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).formatRange(
      at(from),
      at(to),
    );
  if (!/^\d{4}-\d{2}$/.test(key)) return showValue({ type: "date" } as DataField, key, locale);
  const text = dateFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    at(`${key}-01`),
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * What the rows of a grouped table are grouped by (`groupRows`): `key`, a value of that column, in words. `name`: the
 * option's or the record's, when the key is one's id.
 */
export function groupText(
  f: Pick<DataField, "name" | "type">,
  key: string,
  name: string | undefined,
  t: T,
  locale: string,
): string {
  if (f.type === "checkbox") return t(key === "true" ? "db.group.yes" : "db.group.no");
  if (!key) return t("db.noValue", { field: f.name });
  if (f.type === "relation") return linkedName(name, t);
  if (name) return name;
  if (f.type === "date" || f.type === "datetime") return periodText(key, locale);
  const numeric = f.type === "number" || f.type === "money" || f.type === "duration";
  return showValue(f as DataField, numeric ? Number(key) : key, locale);
}
