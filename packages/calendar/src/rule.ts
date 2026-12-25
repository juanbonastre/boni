/** What moving the start of a repeated event by some days does to its rule, and «the second Tuesday» of a month. */
import type { Recurrence } from "./model.ts";
import { type CivilDay, civilFromDays, daysFromCivil, daysInMonth, weekday } from "./time.ts";

/** Whether the day its weeks begin on matters: every two weeks or more, on several days. */
const byWeeks = (r: Recurrence) =>
  r.freq === "weekly" && r.interval > 1 && new Set(r.byWeekday).size > 1;

/** The rule counted `offset` days from its days; a week more or less is the same rule. */
export function withOffset(r: Recurrence, offset: number): Recurrence {
  const { offset: _was, ...rest } = r;
  const days =
    r.freq === "weekly" ? ((((offset + 3) % 7) + 7) % 7) - 3 : r.freq === "daily" ? 0 : offset;
  return days && (r.freq !== "weekly" || byWeeks(r)) ? { ...rest, offset: days } : rest;
}

/**
 * A repetition whose start moved `days`: its weekdays, the weeks it counts and its last day with it. `turned` is how
 * many of those days are only another clock's: every month on the 1st moved to the 2nd is every month on the 2nd, but
 * told by a clock where it is still the last day of the month before, it goes on being the day before each 1st. The day
 * after each second Tuesday is no Wednesday in particular: it goes on being that, counted from the Tuesday.
 */
export const shiftRule = (r: Recurrence, days: number, turned = 0): Recurrence =>
  days || turned
    ? withOffset(
        {
          ...r,
          ...(r.byWeekday?.length
            ? { byWeekday: r.byWeekday.map((w) => (((w + days) % 7) + 7) % 7) }
            : {}),
          ...(r.until != null ? { until: r.until + days } : {}),
        },
        (r.offset ?? 0) + (r.freq === "weekly" || r.nth ? days : turned),
      )
    : r;

/** The months since the year 0, to add some to one. */
const monthOf = (day: CivilDay): number => {
  const { y, m } = civilFromDays(day);
  return y * 12 + m - 1;
};

/** The `nth` such weekday of a month (`monthOf`), -1 the last; null in one that has no fifth. */
export function nthWeekday(month: number, wd: number, nth: number): CivilDay | null {
  const [y, m] = [Math.floor(month / 12), (month % 12) + 1];
  const first = daysFromCivil(y, m, 1);
  const day = first + ((wd - weekday(first) + 7) % 7) + 7 * (nth > 0 ? nth - 1 : 3);
  const end = first + daysInMonth(y, m);
  if (nth < 0) return day + 7 < end ? day + 7 : day;
  return day < end ? day : null;
}

/** Which of its month's a day is among those of its weekday (1 to 5), and whether it is the last one. */
export function nthOf(day: CivilDay): { nth: number; last: boolean } {
  const { y, m, d } = civilFromDays(day);
  return { nth: Math.ceil(d / 7), last: d + 7 > daysInMonth(y, m) };
}

/** The weekday a rule by the weekday of the month counts from, told where the rule is: its days are `offset` from it. */
export const countedWeekday = (r: Recurrence): number =>
  ((((r.byWeekday?.[0] ?? 0) - (r.offset ?? 0)) % 7) + 7) % 7;

/** The day that a rule by the weekday of the month has in the month of `day` moved by `months`. */
function nthNear(r: Recurrence, day: CivilDay, months = 0): CivilDay | null {
  const offset = r.offset ?? 0;
  const at = nthWeekday(monthOf(day - offset) + months, countedWeekday(r), r.nth ?? 1);
  return at === null ? null : at + offset;
}

/** Whether a rule by the weekday of the month falls on `day`, wherever it begins. */
export const isNthDay = (r: Recurrence, day: CivilDay): boolean => nthNear(r, day) === day;

/** What a series becomes when one of its days is put on another: its rule, and where each of its days goes. */
export interface MovedRule {
  rule: Recurrence;
  day: (was: CivilDay) => CivilDay;
}

/**
 * The series whose event of the day `from` is put on `to`, with all the others (`turned`: as in `shiftRule`). Every
 * second Tuesday put on a Wednesday is every second Wednesday, or the third one if that is what it was put on: its days
 * do not all move the same. A day that was none of the rule's moves as that one did.
 */
export function moveRule(r: Recurrence, from: CivilDay, to: CivilDay, turned = 0): MovedRule {
  const by = to - from;
  if (!r.nth || by === turned)
    return { rule: shiftRule(r, by, turned), day: (d: CivilDay) => d + by };
  const offset = (r.offset ?? 0) + turned;
  const { nth, last } = nthOf(to - offset);
  const { offset: _was, until, ...rest } = r;
  const rule: Recurrence = {
    ...rest,
    byWeekday: [weekday(to)],
    nth: (last && r.nth < 0) || (nth === 5 && r.nth !== 5) ? -1 : nth,
    ...(offset ? { offset } : {}),
  };
  const months = monthOf(to - offset) - monthOf(from - (r.offset ?? 0));
  const day = (d: CivilDay) =>
    (isNthDay(r, d) ? nthNear(rule, d - (r.offset ?? 0) + offset, months) : null) ?? d + by;
  if (until == null) return { rule: until === undefined ? rule : { ...rule, until }, day };
  // It ends at the same event as before: the last one by then.
  let end: CivilDay | null = null;
  for (let back = 0; back < 12 && (end === null || end > until); back++)
    end = nthNear(r, until, -back);
  return { rule: { ...rule, until: day(end ?? until) }, day };
}
