/**
 * What moving the start of a repeated event by some days does to its rule, and the days a rule counts in each month: «the
 * second Tuesday», «the second and the fourth», «the 1st and the 15th».
 */
import type { MonthDay, Recurrence } from "./model.ts";
import { type CivilDay, civilFromDays, daysFromCivil, daysInMonth, weekday } from "./time.ts";

/** Whether its days are counted in each month, and not from its start: «the second Tuesday», «the 1st and the 15th». */
export const byMonth = (r: Recurrence): boolean => !!r.nth || !!r.on;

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
        (r.offset ?? 0) + (r.freq === "weekly" || byMonth(r) ? days : turned),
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

/** What a rule counted in each month counts there. */
const countedDays = (r: Recurrence): MonthDay[] =>
  r.on ?? (r.nth ? [{ n: r.nth, wd: countedWeekday(r) }] : []);

/** That day of a month (`monthOf`); null in one that has none. */
function monthDay(month: number, { n, wd }: MonthDay): CivilDay | null {
  if (wd !== null) return nthWeekday(month, wd, n);
  const [y, m] = [Math.floor(month / 12), (month % 12) + 1];
  const length = daysInMonth(y, m);
  return n > length ? null : daysFromCivil(y, m, n < 0 ? length : n);
}

/** The days a rule counted in each month has in one (`monthOf`), in order, told where it is counted. */
export function daysOfMonth(r: Recurrence, month: number): CivilDay[] {
  const days = countedDays(r).flatMap((x) => monthDay(month, x) ?? []);
  return [...new Set(days)].sort((a, b) => a - b);
}

/** Whether a rule counted in each month falls on `day`, wherever it begins. */
export const isMonthDay = (r: Recurrence, day: CivilDay): boolean => {
  const at = day - (r.offset ?? 0);
  return daysOfMonth(r, monthOf(at)).includes(at);
};

/** A monthly rule on `days`, each said once and in order: only one weekday of the month is `nth`. */
export function monthDaysRule(
  days: readonly MonthDay[],
): Pick<Recurrence, "byWeekday" | "nth" | "on"> {
  const key = (x: MonthDay) => (x.n < 0 ? 99 : x.n) * 10 + (((x.wd ?? 0) + 6) % 7);
  const on = [...new Map(days.map((x) => [key(x), x])).values()].sort((a, b) => key(a) - key(b));
  const [only] = on;
  return on.length === 1 && only && only.wd !== null
    ? { byWeekday: [only.wd], nth: only.n }
    : { on };
}

/**
 * Whether several days of the month are always as many and in the same order: a fifth one or the 30th is not in every
 * month, the second Tuesday may be before the second Monday or after it, and the fourth one may be the last.
 */
function steady(days: readonly MonthDay[]): boolean {
  const most = days[0]?.wd === null ? 28 : 4;
  const n = new Set(days.map((x) => x.n));
  return n.size === days.length && Math.max(...n) <= most && !(n.has(-1) && n.has(most));
}

/** Where each of several days of the month goes when all move `by` days in `month`; null if they are none of a month. */
function movedDays(
  days: readonly MonthDay[],
  month: number,
  by: number,
  to: number,
): MonthDay[] | null {
  const next = days.flatMap((x): MonthDay[] => {
    const at = (monthDay(month, x) ?? Number.NaN) + by;
    if (Number.isNaN(at) || monthOf(at) !== to) return [];
    const { nth, last } = nthOf(at);
    if (x.wd !== null) return [{ n: (last && x.n < 0) || nth === 5 ? -1 : nth, wd: weekday(at) }];
    const { y, m, d } = civilFromDays(at);
    if (x.n > 0) return [{ n: d, wd: null }];
    return d === daysInMonth(y, m) ? [x] : [];
  });
  return next.length === days.length && steady(days) && steady(next) ? next : null;
}

/** What a series becomes when one of its days is put on another: its rule, and where each of its days goes. */
export interface MovedRule {
  rule: Recurrence;
  day: (was: CivilDay) => CivilDay;
}

/**
 * The series whose event of the day `from` is put on `to`, with all the others (`turned`: as in `shiftRule`). Every
 * second Tuesday put on a Wednesday is every second Wednesday, or the third one if that is what it was put on: its days
 * do not all move the same. Of several days of the month, each goes to its own («the second and the fourth Wednesday»);
 * where that is not as many days in every month, they stay so many days from the ones they were. A day that was none of
 * the rule's moves as that one did.
 */
export function moveRule(r: Recurrence, from: CivilDay, to: CivilDay, turned = 0): MovedRule {
  const by = to - from;
  const alike = () => ({ rule: shiftRule(r, by, turned), day: (d: CivilDay) => d + by });
  if (!byMonth(r) || by === turned) return alike();
  const was = r.offset ?? 0;
  // Several days put back on the ones they are counted by are those again.
  if (r.on && was && !turned && by === -was) return alike();
  const offset = was + turned;
  const [a, b] = [monthOf(from - was), monthOf(to - offset)];
  const days = countedDays(r);
  const { offset: _was, until, ...rest } = r;
  const said = offset ? { offset } : {};
  let next: MonthDay[] | null;
  let rule: Recurrence;
  if (r.nth) {
    const { nth, last } = nthOf(to - offset);
    const n = (last && r.nth < 0) || (nth === 5 && r.nth !== 5) ? -1 : nth;
    next = [{ n, wd: weekday(to - offset) }];
    rule = { ...rest, byWeekday: [weekday(to)], nth: n, ...said };
  } else {
    next = movedDays(days, a, by - turned, b);
    if (!next) return alike();
    rule = { ...rest, ...monthDaysRule(next), ...said };
  }
  const day = (d: CivilDay) => {
    const month = monthOf(d - was);
    const i = days.findIndex((x) => monthDay(month, x) === d - was);
    const at = i < 0 ? null : monthDay(month + b - a, next[i] as MonthDay);
    return at === null ? d + by : at + offset;
  };
  if (until == null) return { rule: until === undefined ? rule : { ...rule, until }, day };
  // It ends at the same event as before: the last one by then.
  let end: CivilDay | undefined;
  for (let back = 0; back < 12 && end === undefined; back++)
    end = daysOfMonth(r, monthOf(until - was) - back).findLast((d) => d + was <= until);
  return { rule: { ...rule, until: day(end === undefined ? until : end + was) }, day };
}
