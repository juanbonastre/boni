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

/** A number without the dust of binary sums (57,56999999999999 is 57,57). */
export const tidy = (n: number): number => Number(n.toPrecision(15));

/** A value's number where nobody types in it, with every decimal it has: «1.234,5», «0,0625». */
export const wholeNumber = (n: number, locale = here(), least = 0): string =>
  number(tidy(n), 15, locale, least);

/** A civil day («2026-10-24»): «24 oct 2026», «24 Oct 2026»; as it came when it is not one. */
export function day(iso: string, locale = here()): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : dateFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(d);
}

// The hour with its two figures, as a cell's of hours, the calendar and the automations write it.
const DAY_AND_TIME = {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
} as const;

/** An instant (its text, or epoch ms), on the device's clock: «1 ene 2027, 09:00». */
export function dayAndTime(at: string | number, locale = here()): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? String(at) : dateFormat(locale, DAY_AND_TIME).format(d);
}

/** The day of an instant, on the device's clock: «1 ene 2027». */
export const dayOfInstant = (ms: number, locale = here()): string =>
  dateFormat(locale, { dateStyle: "medium" }).format(ms);

/** The hour of an instant, on the device's clock: «09:00». */
export const hourOf = (ms: number, locale = here()): string =>
  dateFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(ms);

const todays = new Map<string, string>();
/** «Hoy», «Today», made once for each language: a table asks it for every cell. */
function todayWord(locale: string): string {
  let word = todays.get(locale);
  if (word === undefined) {
    const said = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "day");
    word = said.charAt(0).toLocaleUpperCase(locale) + said.slice(1);
    todays.set(locale, word);
  }
  return word;
}

/**
 * A moment where many are listed (an activity, a run, a chip): «Hoy, 21:40» when it is of today, else «1 ene, 09:00»,
 * with its year only when it is not this one (`now`), as a list's days (core/recordLine.ts).
 */
export function moment(ms: number, locale = here(), now = Date.now()): string {
  if (dayOfInstant(ms, locale) === dayOfInstant(now, locale))
    return `${todayWord(locale)}, ${hourOf(ms, locale)}`;
  const year = dateFormat(locale, { year: "numeric" });
  if (year.format(ms) !== year.format(now)) return dayAndTime(ms, locale);
  const { year: _this, ...short } = DAY_AND_TIME;
  return dateFormat(locale, short).format(ms);
}
