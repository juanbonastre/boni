/** What the calendar says for the eye that does not see it: a day and an event named whole, in both languages. */
import {
  type CalEvent,
  type CivilDay,
  civilFromDays,
  formatMinute,
  type Locale,
  MS_DAY,
  monthNames,
  toLocal,
  weekday,
  weekdayNames,
} from "@boni/calendar";
import { dayText } from "./dateText.ts";
import { t } from "./i18n.ts";
import { otherClock, zoneName } from "./zones.ts";

/** «lunes, 22 de diciembre», "Monday, December 22". */
export function dayName(day: CivilDay, locale: Locale): string {
  const { m, d } = civilFromDays(day);
  // The names come capitalised for headings; inside a Spanish sentence they are not.
  const word = (s = "") => (locale === "es" ? s.toLowerCase() : s);
  return t(
    "day.whole",
    {
      weekday: word(weekdayNames(locale, "long")[weekday(day)]),
      d,
      month: word(monthNames(locale, "long")[m - 1]),
    },
    locale,
  );
}

/** An event's title (or «Sin título»), its day and its hours, and the one it is where its own zone says (D-141). */
export function eventName(ev: CalEvent, locale: Locale, h24: boolean): string {
  return [nameHere(ev, locale, h24), eventThere(ev, h24, locale)].filter(Boolean).join(", ");
}

function nameHere(ev: CalEvent, locale: Locale, h24: boolean): string {
  const title = ev.title || t("event.untitled", undefined, locale);
  const w = ev.when;
  if (w.kind === "allday") {
    const day = dayName(w.startDay, locale);
    if (w.endDay <= w.startDay) return t("event.nameAllDay", { title, day }, locale);
    return t("event.nameDays", { title, day, endDay: dayName(w.endDay, locale) }, locale);
  }
  const a = toLocal(w.start, w.tz);
  // An event that ends at midnight is still of the day before.
  const lastDay = toLocal(Math.max(w.start, w.end - 1), w.tz).day;
  const at = {
    title,
    day: dayName(a.day, locale),
    from: formatMinute(a.minute, h24, locale),
    to: formatMinute(toLocal(w.end, w.tz).minute, h24, locale),
  };
  if (lastDay === a.day) return t("event.name", at, locale);
  return t("event.nameAcross", { ...at, endDay: dayName(lastDay, locale) }, locale);
}

/** An event's hours: the real ones, also in the part of a day it only goes on in. */
export function eventHours(ev: CalEvent, h24: boolean, locale: Locale): string {
  if (ev.when.kind !== "timed") return "";
  const { start, end, tz } = ev.when;
  const at = (ms: number) => formatMinute(toLocal(ms, tz).minute, h24, locale);
  return `${at(start)}–${at(end)}`;
}

/** «18:00 en Nueva York»: when it starts in its own zone; "" where that says nothing its hours do not (`otherClock`). */
export function eventThere(ev: CalEvent, h24: boolean, locale: Locale): string {
  const zone = otherClock(ev);
  if (!zone || ev.when.kind !== "timed") return "";
  const { minute } = toLocal(ev.when.start, zone);
  const hour = formatMinute(minute, h24, locale);
  return t("event.zoneThere", { hour, zone: zoneName(zone, locale) }, locale);
}

/**
 * An event's hours in a list of days, or «Todo el día»: one that lasts a day or more also says the days it begins and
 * ends on («Mar 16 10:00–Jue 18 12:00»), as its hours alone would be of the day they are read under.
 */
export function eventSpan(ev: CalEvent, h24: boolean, locale: Locale): string {
  const w = ev.when;
  const allDay = w.kind === "allday" ? t("grid.allDay", undefined, locale) : "";
  if (w.kind === "allday" ? w.endDay <= w.startDay : w.end - w.start < MS_DAY)
    return allDay || eventHours(ev, h24, locale);
  const [from, to]: { day: CivilDay; minute?: number }[] =
    w.kind === "allday"
      ? [{ day: w.startDay }, { day: w.endDay }]
      : [toLocal(w.start, w.tz), toLocal(w.end, w.tz)];
  if (!from || !to) return allDay;
  const [a, b] = [civilFromDays(from.day), civilFromDays(to.day)];
  const text = (at: { day: CivilDay; minute?: number }) =>
    [
      // In one month the day of the week tells more than the month's name.
      a.y === b.y && a.m === b.m
        ? `${weekdayNames(locale, "short")[weekday(at.day)]}\u00a0${civilFromDays(at.day).d}`
        : dayText(at.day, locale, a.y, { bare: true, name: false }),
      at.minute === undefined ? "" : formatMinute(at.minute, h24, locale),
    ]
      .filter(Boolean)
      .join("\u00a0");
  const span = `${text(from)}–${text(to)}`;
  return allDay ? `${allDay}, ${span}` : span;
}
