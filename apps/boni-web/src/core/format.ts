/**
 * How the app writes money, numbers, dates and durations: one set for tables, charts, figures and records, in the
 * app's language («1.234,50 €», «€1,234.50»). Each takes its language; one that names none gets the app's, which the
 * store says here before it paints with it (`setFormatLanguage`), so a chart's drawing needs no language of its own.
 */
export type FormatLang = "es" | "en";
let current: FormatLang = "es";
export const setFormatLanguage = (lang: string): void => {
  current = lang === "en" ? "en" : "es";
};
export const formatLanguage = (): FormatLang => current;

export const localeOf = (lang: string): string => (lang === "en" ? "en-GB" : "es-ES");
const here = () => localeOf(current);

// Made once each: building one per cell cost most of a table's render.
const numbers = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string, o: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale} ${JSON.stringify(o)}`;
  let f = numbers.get(key);
  if (!f) {
    // Always grouped: Spanish leaves «1234,50» without its dot, and a column would write its amounts in two ways.
    f = new Intl.NumberFormat(locale, { useGrouping: "always", ...o });
    numbers.set(key, f);
  }
  return f;
}
const dates = new Map<string, Intl.DateTimeFormat>();
export function dateFormat(locale: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale} ${JSON.stringify(o)}`;
  let f = dates.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, o);
    dates.set(key, f);
  }
  return f;
}

/** «0,00 €», «€0.00»: with its cents, or to the unit (`decimals: false`). A currency Intl does not know, its number. */
export function money(
  amount: number,
  { currency = "EUR", locale = here(), decimals = true } = {},
): string {
  try {
    return numberFormat(locale, {
      style: "currency",
      currency,
      ...(decimals ? {} : { maximumFractionDigits: 0 }),
    }).format(amount);
  } catch {
    const digits = decimals ? 2 : 0;
    return numberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  }
}

/** «1.234,5», «1,234.5»; `least`: with at least that many decimals. */
export const number = (n: number, digits = 2, locale = here(), least = 0): string =>
  numberFormat(locale, { minimumFractionDigits: least, maximumFractionDigits: digits }).format(n);

/** A civil day («2026-10-24»): «24 oct 2026», «24 Oct 2026»; as it came when it is not one. */
export function day(iso: string, locale = here()): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : dateFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(d);
}

/** An instant, on the device's clock: «1 ene 2027, 17:00». */
export function dayAndTime(iso: string, locale = here()): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : dateFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(d);
}
