/**
 * When a number of an answer is a year, which has no thousands («2026», never «2.026»; task 309). An answer does not say
 * what each number is, so it is told by what is known of it: its column's kind and name, the other numbers of that
 * column, what the answer calls it; and where nothing says it, by the number itself. In what this gives, null is that:
 * nothing says it.
 */
import type { DataType, Painted } from "./agent.ts";
import { fold } from "./formLogic.ts";

/** A whole number from 1900 to 2099, which with nothing else said is taken for a year. */
export const maybeYear = (n: number): boolean => Number.isInteger(n) && n >= 1900 && n <= 2099;

/** What is named for the year, folded: «Año», «Año de publicación», «year_read». Never «Años» nor «Año 2025». */
const NAMED = /^\s*(ano|year)(?![a-z\d]|\s*\d)/;
const past = (n: number) => Number.isInteger(n) && n > 0 && n <= 2099;

/** The numbers of a list's or a table's column: `f`, as its records name it; `type`: their collection, when it is known. */
export function yearColumn(
  items: readonly Painted[],
  f: string,
  type?: Pick<DataType, "fields" | "roles">,
): boolean | null {
  const said = items.flatMap((x) => {
    const p = x.t === "rec" ? x.fields[f] : undefined;
    return p?.t === "v" && typeof p.value === "number" ? [p.value] : [];
  });
  if (!said.length) return null;
  const field = type?.fields.find((x) => x.key === f || `field_${x.id}` === f);
  // A duration, or the collection's amount: known not to be one.
  if (field && (field.type !== "number" || type?.roles?.amount === field.id)) return false;
  if (NAMED.test(fold(field?.name ?? f))) return said.every(past);
  // Of long ago too, beside one of now («1605», «1955»); with a small, a larger or a broken number they are amounts.
  return said.every((n) => past(n) && n >= 1000) && said.some(maybeYear);
}

/** A figure alone, by what the answer says of it: its unit, its title, or that it counts or adds up rows (`counted`). */
export function yearFigure(
  p: Painted,
  { unit, title = "", counted }: { unit?: string; title?: string; counted?: boolean },
): boolean | null {
  if (unit || counted) return false;
  return NAMED.test(fold(title)) && p.t === "v" && typeof p.value === "number" && past(p.value)
    ? true
    : null;
}

/** A figure inside a sentence, by what goes right before and after it: «en el año 1492», «2000 €». */
export function yearInText(
  p: Painted,
  { before, after, counted }: { before: string; after: string; counted: boolean },
): boolean | null {
  if (counted || /^\s*[€$£¥%]/.test(after)) return false;
  return /(^|[^a-z])(ano|year)\s+$/.test(fold(before)) && p.t === "v" && typeof p.value === "number"
    ? past(p.value)
    : null;
}
