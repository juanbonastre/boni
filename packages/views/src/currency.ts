/**
 * Which currency an amount is in (task 277): its own when it is kept with one, or what its record's currency column says
 * when the amount is a plain number that plays the amount's part. Euros when nothing says another.
 */
export const EURO = "EUR";
/**
 * The keys of the column that says a record's currency, his own first and then the one the bank's movements make
 * (`places.ts` of the server); it keeps its key when the owner calls the column another way.
 */
const COLUMNS = ["currency", "money-currency"];
const EUROS = new Set(["", "eur", "euro", "euros", "€"]);

export interface CurrencyField {
  id: string;
  key?: string;
  options?: readonly { id: string; name: string }[];
}

/** A currency as it is compared and written: «eur», «€» and nothing at all are EUR; a code goes in capitals. */
export function currencyCode(v: unknown): string {
  const text = typeof v === "string" ? v.trim() : "";
  if (EUROS.has(text.toLowerCase())) return EURO;
  return /^[a-z]{3}$/i.test(text) ? text.toUpperCase() : text;
}

/** Whether a column by one of these keys says a record's currency (a hidden one: what its amount is in is not known). */
export const saysCurrency = (keys: readonly string[] | undefined): boolean =>
  !!keys?.some((k) => COLUMNS.includes(k));

/** The currency of the amount `v` of a record, by the columns of its collection. */
export function currencyOf(
  fields: readonly CurrencyField[],
  values: Readonly<Record<string, unknown>>,
  v: unknown,
): string {
  if (v && typeof v === "object") return currencyCode((v as { currency?: unknown }).currency);
  const column = COLUMNS.map((k) => fields.find((f) => f.key === k)).find((f) => f);
  const said = column && values[column.id];
  return currencyCode(column?.options?.find((o) => o.id === said)?.name ?? said);
}

/** The one most of these are in: euros, or the first by its code, when as many are in another. */
export function mainCurrency(currencies: Iterable<string>): string {
  const count = new Map<string, number>();
  for (const c of currencies) count.set(c, (count.get(c) ?? 0) + 1);
  const first = (a: string, b: string) => (a === EURO ? -1 : b === EURO ? 1 : a < b ? -1 : 1);
  return [...count].sort(([a, n], [b, m]) => m - n || first(a, b))[0]?.[0] ?? EURO;
}
