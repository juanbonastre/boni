/** How the calendar writes a day and a moment in its fields and sentences, the same everywhere, in both languages. */
import {
  type CivilDay,
  civilFromDays,
  formatMinute,
  type Locale,
  monthNames,
  toLocal,
  weekday,
  weekdayNames,
} from "@boni/calendar";

/** A date is never broken over two lines. */
const NBSP = "\u00a0";

/** A month inside a text: «dic», "Dec" (at the head of something it is `monthNames`, «Dic»). */
export function monthWord(m: number, locale: Locale): string {
  const name = monthNames(locale, "short")[m - 1] ?? "";
  return locale === "es" ? name.toLowerCase() : name;
}

/**
 * «Mar 22 dic ’26», "Tue 22 Dec ’26". The year is whole when it is not `thisYear` («1 ene 1900»), and with `bare` it
 * is left out when it is.
 */
export function dayText(
  day: CivilDay,
  locale: Locale,
  thisYear: number,
  { bare = false, name = true }: { bare?: boolean; name?: boolean } = {},
): string {
  const { y, m, d } = civilFromDays(day);
  const year = y !== thisYear ? String(y) : bare ? "" : `’${String(y % 100).padStart(2, "0")}`;
  return [name ? weekdayNames(locale, "short")[weekday(day)] : "", d, monthWord(m, locale), year]
    .filter((x) => x !== "")
    .join(NBSP);
}

/** «21 dic 2026, 18:44», "21 Dec 2026, 6:44 PM": the day first, as in the event's dates beside it. */
export function stampText(ms: number, tz: string, locale: Locale, h24: boolean): string {
  const l = toLocal(ms, tz);
  const { y, m, d } = civilFromDays(l.day);
  const time = formatMinute(l.minute, h24, locale);
  return `${d} ${monthWord(m, locale)} ${y}, ${time}`.replaceAll(" ", () => NBSP);
}
