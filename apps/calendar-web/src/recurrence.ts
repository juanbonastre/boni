/** The repetition presets of the event detail (none, daily, weekly…) and how a repetition reads in words. */
import {
  type CivilDay,
  countedWeekday,
  type Locale,
  nthOf,
  type Recurrence,
  weekday,
  weekdayNames,
} from "@boni/calendar";
import { dayText } from "./dateText.ts";
import { t } from "./i18n.ts";

export type RecPreset =
  | "none"
  | "daily"
  | "weekly"
  | "monthly"
  /** «El segundo martes» and «el último martes» of the month, by the event's own day. */
  | "nth"
  | "last"
  | "yearly"
  | "weekdays"
  | "custom";

/** On which day of the month a monthly repetition falls: the event's own (nothing), or a weekday counted in it. */
export type MonthlyOn = Pick<Recurrence, "byWeekday" | "nth" | "offset">;

/** The ones to choose from for an event on `day`, and the one its repetition `r` has, if it is another. */
export function monthlyChoices(day: CivilDay, r?: Recurrence | null): MonthlyOn[] {
  const { nth, last } = nthOf(day);
  const byWeekday = [weekday(day)];
  const out: MonthlyOn[] = [
    {},
    ...(nth < 5 ? [{ byWeekday, nth }] : []),
    ...(last ? [{ byWeekday, nth: -1 }] : []),
  ];
  if (r?.nth && !out.some((x) => sameOn(x, r)))
    out.push({
      byWeekday: r.byWeekday ?? [],
      nth: r.nth,
      ...(r.offset ? { offset: r.offset } : {}),
    });
  return out;
}
export const sameOn = (a: MonthlyOn, b: MonthlyOn): boolean =>
  a.nth === b.nth &&
  (!a.nth || (a.byWeekday?.[0] === b.byWeekday?.[0] && (a.offset ?? 0) === (b.offset ?? 0)));

/** «el segundo martes», «el día después del segundo martes». */
export function nthText(r: MonthlyOn, locale: Locale): string {
  const name = weekdayNames(locale, "long")[countedWeekday(r as Recurrence)] ?? "";
  const day = locale === "es" ? name.toLowerCase() : name;
  const nth = t(`rec.nth.${(r.nth ?? 1) < 0 ? "last" : r.nth}` as "rec.nth.1", { day }, locale);
  const n = Math.abs(r.offset ?? 0);
  if (!n) return t("rec.nth.on", { nth }, locale);
  return t((r.offset ?? 0) > 0 ? "rec.nth.after" : "rec.nth.before", { n, nth }, locale);
}

const WEEKDAYS = [1, 2, 3, 4, 5];

/** `day`: the event's, which a preset by the weekday of the month goes by. */
export function presetOf(r: Recurrence | null | undefined, day?: CivilDay): RecPreset {
  if (!r) return "none";
  const plain = r.interval === 1 && r.until == null && r.count == null;
  if (!plain) return "custom";
  if (r.nth) {
    const own = day !== undefined && monthlyChoices(day).some((x) => sameOn(x, r));
    return !own ? "custom" : r.nth < 0 ? "last" : "nth";
  }
  if (r.freq === "weekly" && r.byWeekday?.length) {
    const sorted = [...r.byWeekday].sort();
    return sorted.length === 5 && sorted.every((d, i) => d === WEEKDAYS[i]) ? "weekdays" : "custom";
  }
  return r.freq;
}

export function ruleOf(preset: RecPreset, day: CivilDay): Recurrence | null {
  switch (preset) {
    case "none":
    case "custom":
      return null;
    case "weekdays":
      return { freq: "weekly", interval: 1, byWeekday: [...WEEKDAYS] };
    case "nth":
    case "last":
      return {
        freq: "monthly",
        interval: 1,
        byWeekday: [weekday(day)],
        nth: preset === "last" ? -1 : nthOf(day).nth,
      };
    default:
      return { freq: preset, interval: 1 };
  }
}

/** "Cada semana (Lun, Mié), hasta el 12 oct": the end says its year when it is not `thisYear`. */
export function recurrenceLabel(
  r: Recurrence | null | undefined,
  locale: Locale,
  thisYear: number,
): string {
  if (!r) return t("rec.none", undefined, locale);
  const preset = presetOf(r);
  let base: string;
  if (preset !== "custom" && preset !== "none") {
    base = t(`rec.${preset}` as "rec.daily", undefined, locale);
  } else {
    const unit = t(`rec.unit.${r.freq}` as "rec.unit.daily", undefined, locale);
    base =
      r.interval === 1
        ? t(`rec.${r.freq}` as "rec.daily", undefined, locale)
        : t("rec.label.every", { n: r.interval, unit }, locale);
  }
  if (r.freq === "weekly" && r.byWeekday?.length && preset !== "weekdays") {
    const names = weekdayNames(locale, "short");
    base += ` (${[...r.byWeekday]
      .sort()
      .map((d) => names[d])
      .join(", ")})`;
  }
  if (r.nth) base += `, ${nthText(r, locale)}`;
  if (r.until != null) {
    const date = dayText(r.until, locale, thisYear, { bare: true, name: false });
    base += `, ${t("rec.label.until", { date }, locale)}`;
  } else if (r.count != null) {
    base += `, ${t("rec.label.count", { n: r.count }, locale)}`;
  }
  return base;
}
