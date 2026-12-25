/**
 * The order a view gives its rows: by each of its fields in turn (task 219), a list's values in the order they are kept
 * in, a relation by the titles it shows and never by their ids, words as a dictionary has them («árbol» before «casa»;
 * task 257), date-times by their instant, whatever offset each was written with. Rows with no value in a field go last in it,
 * whichever way it is sorted.
 */
import { type DatabaseView, instantMs, sortsOf } from "@boni/views";
import type { DataField, DataRow, DataType } from "./agent.ts";
import { compareWords } from "./wordOrder.ts";

/** What a value is compared by; null when there is none. */
function keyOf(
  f: DataField,
  r: DataRow,
  titles: Readonly<Record<string, string>>,
): string | number | null {
  const v = r.values[f.id];
  // A box with nothing in it is not ticked.
  if (f.type === "checkbox") return String(v === true);
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
  if (typeof v === "number") return v;
  if (typeof v === "object" && !Array.isArray(v)) return v.amount;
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
export const FIGURES: ReadonlySet<string> = new Set([
  "date",
  "datetime",
  "dates",
  "time",
  "checkbox",
]);
const compare = (f: DataField, x: string | number, y: string | number) =>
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
export function keepOrder(rows: DataRow[], seen: readonly string[]): DataRow[] {
  const place = new Map(seen.map((id, i) => [id, i]));
  const held = rows.filter((r) => place.has(r.id));
  const news = new Map<string, DataRow[]>();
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
export function sortRows(
  rows: DataRow[],
  type: DataType | undefined,
  view: DatabaseView,
  titles: Readonly<Record<string, string>> = {},
): DataRow[] {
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
