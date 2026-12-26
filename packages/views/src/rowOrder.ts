/**
 * The order a view gives its rows: by each of its fields in turn (task 219), a list's values in the order they are kept
 * in, a relation by the titles it shows and never by their ids, words as a dictionary has them («árbol» before «casa»;
 * task 257), date-times by their instant, whatever offset each was written with. Rows with no value in a field go last in it,
 * whichever way it is sorted. And the groups a table puts them in (task 76). Pure, over a table's rows in the app and over
 * the server's for a widget (task 336), so the two never say it differently.
 */

import { compareWords } from "@boni/entities";
import { type DayGroup, instantMs, isDay, periodOf, wallClock } from "./dates.ts";
import { type DatabaseView, sortsOf } from "./page.ts";

/** A column, as far as the order of its values goes. */
export interface OrderField {
  id: string;
  type: string;
  options?: readonly { id: string }[] | undefined;
  relation?: unknown;
}
export interface OrderRow {
  id: string;
  values: Readonly<Record<string, unknown>>;
}

/** What a value is compared by; null when there is none. */
function keyOf(
  f: OrderField,
  r: OrderRow,
  titles: Readonly<Record<string, string>>,
): string | number | null {
  const v = r.values[f.id];
  // A box with nothing in it is not ticked.
  if (f.type === "checkbox") return String(v === true);
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
  if (typeof v === "number") return v;
  if (typeof v === "object" && !Array.isArray(v)) return (v as { amount: number }).amount;
  if (f.type === "select" && typeof v === "string")
    return f.options?.findIndex((o) => o.id === v) ?? 0;
  if (f.type === "multiselect" && Array.isArray(v))
    return Math.min(...v.map((x) => f.options?.findIndex((o) => o.id === x) ?? 0));
  if (f.type === "relation")
    return (Array.isArray(v) ? v : [String(v)]).map((id) => titles[id] ?? "").join("\n") || null;
  const at = f.type === "datetime" ? instantMs(v) : null;
  if (at !== null) return new Date(at).toISOString();
  return String(v);
}

/** What is compared as it is written, not as words. */
const FIGURES: ReadonlySet<string> = new Set(["date", "datetime", "dates", "time", "checkbox"]);
const compare = (f: OrderField, x: string | number, y: string | number) =>
  typeof x === "string" && typeof y === "string" && !FIGURES.has(f.type)
    ? compareWords(x, y)
    : x < y
      ? -1
      : x > y
        ? 1
        : 0;

/**
 * The rows in the order they were seen in (`seen`, their ids), whatever their values say now, so that one edited in the
 * column the table goes by stays where it is under the next click and the next Tab (task 277). One not seen yet goes
 * after the row it follows in its order.
 */
export function keepOrder<R extends OrderRow>(rows: R[], seen: readonly string[]): R[] {
  const place = new Map(seen.map((id, i) => [id, i]));
  const held = rows.filter((r) => place.has(r.id));
  const news = new Map<string, R[]>();
  let last = "";
  for (const r of rows)
    if (place.has(r.id)) last = r.id;
    else news.set(last, [...(news.get(last) ?? []), r]);
  held.sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0));
  const out = [
    ...(news.get("") ?? []),
    ...held.flatMap((r) => (news.has(r.id) ? [r, ...(news.get(r.id) ?? [])] : [r])),
  ];
  return out.every((r, i) => r === rows[i]) ? rows : out;
}

/** Each row's key is read once: reading a date's instant in every comparison of thousands of rows froze the table. */
export function sortRows<R extends OrderRow>(
  rows: R[],
  type: { fields: readonly OrderField[] } | undefined,
  view: DatabaseView,
  titles: Readonly<Record<string, string>> = {},
): R[] {
  const by = sortsOf(view).flatMap((s) => {
    const field = type?.fields.find((x) => x.id === s.field);
    return field ? [{ field, sign: s.desc ? -1 : 1 }] : [];
  });
  if (!by.length) return rows;
  const keyed = rows.map((row) => ({ row, keys: by.map((s) => keyOf(s.field, row, titles)) }));
  keyed.sort((a, b) => {
    for (const [i, s] of by.entries()) {
      const x = a.keys[i] ?? null;
      const y = b.keys[i] ?? null;
      if (x === y) continue;
      if (x === null) return 1;
      if (y === null) return -1;
      const c = compare(s.field, x, y);
      if (c) return c * s.sign;
    }
    return 0;
  });
  return keyed.map((k) => k.row);
}

const NUMBERS = new Set(["number", "money", "duration"]);
const DATES = new Set(["date", "datetime"]);
const isEmpty = (v: unknown) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** Whether a table can be grouped by a column (anything but a long text). */
export const groupable = (field: OrderField) => field.type !== "longtext";

/**
 * A table's rows grouped by a column (Notion's «Agrupar»), each group in the rows' order: a list's by its options'
 * order, a box ticked first, a relation's by the titles it points to, anything else by its value, words in the order
 * its rows have (`compareWords`); what has no title after them, and the rows without one last. A row with several values (a multiple list, a relation to many) is in each of their groups, as Notion's.
 * `key` is the value (an option's id, a related row's id, the text; a date's, the day, week or month it is in, `by`,
 * a date-time's in `zone`: `periodOf`), "" for the rows without one.
 */
export function groupRows<R extends OrderRow>(
  rows: readonly R[],
  field: OrderField,
  titles: Readonly<Record<string, string>>,
  zone: string,
  by: DayGroup = "day",
): { key: string; rows: R[] }[] {
  const groups = new Map<string, R[]>();
  const put = (key: string, r: R) => {
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  };
  for (const r of rows) {
    const v = r.values[field.id];
    if (field.type === "checkbox") put(v === true ? "true" : "false", r);
    else if (isEmpty(v)) put("", r);
    else if (Array.isArray(v)) for (const x of new Set(v)) put(x, r);
    else if (v && typeof v === "object") put(String((v as { amount: number }).amount), r);
    else if (DATES.has(field.type)) {
      const { day } = wallClock(String(v), zone);
      put(isDay(day) ? periodOf(day, by) : day, r);
    } else put(String(v), r);
  }
  const options = field.options?.map((o) => o.id) ?? [];
  const rank = (k: string) => {
    if (field.type === "checkbox") return k === "true" ? 0 : 1;
    const i = options.indexOf(k);
    return i < 0 ? options.length : i;
  };
  const numeric = NUMBERS.has(field.type);
  const text = (k: string) => (field.relation ? (titles[k] ?? "") : k);
  const compare = FIGURES.has(field.type)
    ? (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
    : (a: string, b: string) => +!a - +!b || compareWords(a, b);
  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (field.type !== "checkbox" && (a === "" || b === "")) return a === "" ? 1 : -1;
      const r = rank(a) - rank(b);
      if (r) return r;
      if (numeric) return Number(a) - Number(b);
      return compare(text(a), text(b));
    })
    .map(([key, rows]) => ({ key, rows }));
}
