/** The repetition presets of the event detail (none, daily, weekly…) and how a repetition reads in words. */
import {
  type CivilDay,
  civilFromDays,
  countedWeekday,
  daysInMonth,
  type Locale,
  type MonthDay,
  monthDaysRule,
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

/** On which days of the month a monthly repetition falls: the event's own (nothing), or the ones counted in it. */
export type MonthlyOn = Pick<Recurrence, "byWeekday" | "nth" | "on" | "offset">;

/** How several days of the month are picked: which ones of the event's weekday, or by their number. */
export type PickBy = "weekday" | "number";
export const PICKS: Record<PickBy, readonly number[]> = {
  weekday: [1, 2, 3, 4, -1],
  number: [...Array.from({ length: 31 }, (_, i) => i + 1), -1],
};
/** Which of those the event's own day is: the last one may be the fourth too. */
export function ownPicks(day: CivilDay, by: PickBy): number[] {
  const { y, m, d } = civilFromDays(day);
  const { nth, last } = nthOf(day);
  const [n, end] = by === "weekday" ? [nth, last] : [d, d === daysInMonth(y, m)];
  return [n, ...(end ? [-1] : [])].filter((x) => PICKS[by].includes(x));
}
/** The ones picked of a repetition of an event on `day`; null when it is not made of those. */
export function picksOf(r: Recurrence | null, day: CivilDay): { by: PickBy; n: number[] } | null {
  if (!r?.on || r.offset) return null;
  const by = r.on[0]?.wd === null ? "number" : "weekday";
  const n = r.on.map((x) => x.n);
  const all = r.on.every(
    (x) => (by === "number" || x.wd === weekday(day)) && PICKS[by].includes(x.n),
  );
  return all && ownPicks(day, by).some((x) => n.includes(x)) ? { by, n } : null;
}
/**
 * The repetition those make: with only the event's own, the one that it alone is, unless some month has no such day (each
 * month «on the 31st» falls on the last one there, and the 31st as one of these is skipped).
 */
export function pickedOn(by: PickBy, n: readonly number[], day: CivilDay): MonthlyOn {
  const { d } = civilFromDays(day);
  if (by === "number" && n.length === 1 && n[0] === d && d <= 28) return {};
  return monthDaysRule(n.map((x) => ({ n: x, wd: by === "weekday" ? weekday(day) : null })));
}

/** The ones to choose from for an event on `day`, and the one its repetition `r` has, if it is another. */
export function monthlyChoices(day: CivilDay, r?: Recurrence | null): MonthlyOn[] {
  const { nth, last } = nthOf(day);
  const byWeekday = [weekday(day)];
  const out: MonthlyOn[] = [
    {},
    ...(nth < 5 ? [{ byWeekday, nth }] : []),
    ...(last ? [{ byWeekday, nth: -1 }] : []),
  ];
  if (r && (r.nth || (r.on && !picksOf(r, day))) && !out.some((x) => sameOn(x, r)))
    out.push({
      ...(r.nth ? { byWeekday: r.byWeekday ?? [], nth: r.nth } : { on: r.on ?? [] }),
      ...(r.offset ? { offset: r.offset } : {}),
    });
  return out;
}
export const sameOn = (a: MonthlyOn, b: MonthlyOn): boolean =>
  a.nth === b.nth &&
  JSON.stringify(a.on) === JSON.stringify(b.on) &&
  (!a.nth || a.byWeekday?.[0] === b.byWeekday?.[0]) &&
  ((!a.nth && !a.on) || (a.offset ?? 0) === (b.offset ?? 0));

const dayName = (wd: number, locale: Locale): string => {
  const name = weekdayNames(locale, "long")[wd] ?? "";
  return locale === "es" ? name.toLowerCase() : name;
};
const ORDINALS: Record<string, string> = { one: "st", two: "nd", few: "rd" };
/** A day of the month as its sentence says it: «15», "15th". */
const dateName = (n: number, locale: Locale): string =>
  locale === "es"
    ? String(n)
    : `${n}${ORDINALS[new Intl.PluralRules("en", { type: "ordinal" }).select(n)] ?? "th"}`;

/** One of several to pick, whole («segundo martes», «día 15») and as its button says it («2.º», «15»). */
export function pickName(by: PickBy, n: number, day: CivilDay, locale: Locale) {
  if (n < 0) {
    const whole = by === "weekday" ? nthName(n, dayName(weekday(day), locale), locale) : null;
    return { whole: whole ?? t("rec.date.last", undefined, locale), short: t("rec.last") };
  }
  return by === "weekday"
    ? {
        whole: nthName(n, dayName(weekday(day), locale), locale),
        short: locale === "es" ? `${n}.º` : dateName(n, locale),
      }
    : { whole: t("rec.date", { n: dateName(n, locale) }, locale), short: String(n) };
}
/** «varios martes», «varios días». */
export function severalText(by: PickBy, day: CivilDay, locale: Locale): string {
  if (by === "number") return t("rec.severalDays", undefined, locale);
  const name = dayName(weekday(day), locale);
  return t("rec.several", { days: name.endsWith("s") ? name : `${name}s` }, locale);
}

const nthName = (n: number, day: string, locale: Locale): string =>
  t(`rec.nth.${n < 0 ? "last" : n}` as "rec.nth.1", { day }, locale).trim();

/** «segundo y el cuarto martes», «día 1 y el 15», «primer lunes y el segundo jueves». */
function severalNames(on: readonly MonthDay[], locale: Locale): string {
  const [first] = on;
  const one = on.every((x) => x.wd === first?.wd);
  const names = on.map(({ n, wd }, i) => {
    if (wd !== null) return nthName(n, one ? "" : dayName(wd, locale), locale);
    if (n < 0) return t("rec.date.last", undefined, locale);
    return i ? dateName(n, locale) : t("rec.date", { n: dateName(n, locale) }, locale);
  });
  const said = names.map((nth, i) => (i ? t("rec.and", { nth }, locale) : nth));
  const list = new Intl.ListFormat(locale === "es" ? "es" : "en").format(said);
  return one && first && first.wd !== null ? `${list} ${dayName(first.wd, locale)}` : list;
}

/** «el segundo martes», «el segundo y el cuarto martes», «el día después del segundo martes». */
export function nthText(r: MonthlyOn, locale: Locale): string {
  const nth = r.on
    ? severalNames(r.on, locale)
    : nthName(r.nth ?? 1, dayName(countedWeekday(r as Recurrence), locale), locale);
  const n = Math.abs(r.offset ?? 0);
  if (!n) return t("rec.nth.on", { nth }, locale);
  return t((r.offset ?? 0) > 0 ? "rec.nth.after" : "rec.nth.before", { n, nth }, locale);
}

const WEEKDAYS = [1, 2, 3, 4, 5];

/** `day`: the event's, which a preset by the weekday of the month goes by. */
export function presetOf(r: Recurrence | null | undefined, day?: CivilDay): RecPreset {
  if (!r) return "none";
  const plain = r.interval === 1 && r.until == null && r.count == null;
  if (!plain || r.on) return "custom";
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
  if (r.nth || r.on) base += `, ${nthText(r, locale)}`;
  if (r.until != null) {
    const date = dayText(r.until, locale, thisYear, { bare: true, name: false });
    base += `, ${t("rec.label.until", { date }, locale)}`;
  } else if (r.count != null) {
    base += `, ${t("rec.label.count", { n: r.count }, locale)}`;
  }
  return base;
}
