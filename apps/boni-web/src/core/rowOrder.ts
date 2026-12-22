/**
 * The order a view gives its rows: by each of its fields in turn (task 219), a list's values in the order they are kept
 * in, date-times by their instant, whatever offset each was written with. Rows with no value in a field go last in it,
 * whichever way it is sorted.
 */
import { type DatabaseView, instantMs, sortsOf } from "@boni/views";
import type { DataField, DataRow, DataType } from "./agent.ts";

/** What a value is compared by; null when there is none. */
function keyOf(f: DataField, r: DataRow): string | number | null {
  const v = r.values[f.id];
  // A box with nothing in it is not ticked.
  if (f.type === "checkbox") return String(v === true);
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
  if (typeof v === "number") return v;
  if (typeof v === "object" && !Array.isArray(v)) return v.amount;
  if (f.type === "select" && typeof v === "string")
    return f.options?.findIndex((o) => o.id === v) ?? 0;
  const at = f.type === "datetime" ? instantMs(v) : null;
  if (at !== null) return new Date(at).toISOString();
  return String(v).toLowerCase();
}

/** Each row's key is read once: reading a date's instant in every comparison of thousands of rows froze the table. */
export function sortRows(
  rows: DataRow[],
  type: DataType | undefined,
  view: DatabaseView,
): DataRow[] {
  const by = sortsOf(view).flatMap((s) => {
    const field = type?.fields.find((x) => x.id === s.field);
    return field ? [{ field, sign: s.desc ? -1 : 1 }] : [];
  });
  if (!by.length) return rows;
  const keyed = rows.map((row) => ({ row, keys: by.map((s) => keyOf(s.field, row)) }));
  keyed.sort((a, b) => {
    for (const [i, s] of by.entries()) {
      const x = a.keys[i] ?? null;
      const y = b.keys[i] ?? null;
      if (x === y) continue;
      if (x === null) return 1;
      if (y === null) return -1;
      return x < y ? -s.sign : s.sign;
    }
    return 0;
  });
  return keyed.map((k) => k.row);
}
