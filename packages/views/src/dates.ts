/**
 * Civil dates as "YYYY-MM-DD" (UTC arithmetic only: no local getters), and where a date-time falls in a time zone
 * the caller gives (`wallClock`: the core knows no zone of its own, and never the machine's).
 */

import { isDay } from "@boni/entities";

export type Day = string;
export { isDay };

/** The person's day and the IANA zone it is theirs in: what «hoy» is, and where a date-time is placed. */
export interface DayClock {
  today: Day;
  zone: string;
}

// By place where it is written whole: `split` was half the time of counting random charts point by point.
const parts = (d: Day): [number, number, number] =>
  d.length === 10 && d[4] === "-" && d[7] === "-"
    ? [Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8))]
    : (d.split("-").map(Number) as [number, number, number]);
const fmt = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const toUtc = (d: Day) => {
  const [y, m, dd] = parts(d);
  // Not Date.UTC: it reads the years 0 to 99 (a year half typed) as 1900 to 1999.
  return new Date(0).setUTCFullYear(y, m - 1, dd);
};
const fromUtc = (ms: number) => {
  const t = new Date(ms);
  return fmt(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
};

export const year = (d: Day) => parts(d)[0];
export const month = (d: Day) => parts(d)[1];
export const dayOf = (d: Day) => parts(d)[2];
export const make = fmt;

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export const lastDay = (y: number, m: number) => fmt(y, m, daysInMonth(y, m));
export const addDays = (d: Day, n: number) => fromUtc(toUtc(d) + n * 86_400_000);
export const diffDays = (a: Day, b: Day) => Math.round((toUtc(a) - toUtc(b)) / 86_400_000);

/** Python's shift_months: the same day n months later, clamped to the month's length. */
export function shiftMonths(d: Day, n: number): Day {
  const [y0, m0, dd] = parts(d);
  const total = y0 * 12 + m0 - 1 + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12 + 1;
  return fmt(y, m, Math.min(dd, daysInMonth(y, m)));
}

/** Monday = 1 … Sunday = 7 (Python's isoweekday). */
export function isoWeekday(d: Day): number {
  const wd = new Date(toUtc(d)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** ISO year and week (Python's isocalendar). */
export function isoWeek(d: Day): [number, number] {
  const thursday = addDays(d, 4 - isoWeekday(d));
  const y = year(thursday);
  const week = Math.floor(diffDays(thursday, fmt(y, 1, 1)) / 7) + 1;
  return [y, week];
}

export function monthsBetween(start: Day, end: Day): [number, number][] {
  const out: [number, number][] = [];
  let [y, m] = [year(start), month(start)];
  const [ey, em] = [year(end), month(end)];
  while (y < ey || (y === ey && m <= em)) {
    out.push([y, m]);
    [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
  }
  return out;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** A date-time's text; the second, with the Z or the offset that makes it an instant. */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ZONED = /(?:Z|[+-]\d{2}:\d{2})$/;

/** An instant's text (ISO 8601 with Z or an offset: a «Fecha y hora» field's value) in epoch ms; null for anything else. */
export function instantMs(v: unknown): number | null {
  if (typeof v !== "string" || !DATE_TIME.test(v) || !ZONED.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : ms;
}

interface Clock {
  format: Intl.DateTimeFormat;
  /** What each text said: a table reads the same values on every change of it, and Intl takes 5 µs each. */
  read: Map<string, { day: Day; time: string }>;
}
const CLOCKS = new Map<string, Clock>();
const MAX_READ = 20_000;

/**
 * The day and the time ("HH:MM") a date or a date-time says to a person in `zone`: an instant, however it was
 * written (Z or any offset), as their clock had it; a civil day, or a date-time with no zone, as it is written.
 */
export function wallClock(v: string, zone: string): { day: Day; time: string } {
  const ms = instantMs(v);
  if (ms === null) return { day: v.slice(0, 10), time: DATE_TIME.test(v) ? v.slice(11, 16) : "" };
  let clock = CLOCKS.get(zone);
  if (!clock) {
    const format = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clock = { format, read: new Map() };
    CLOCKS.set(zone, clock);
  }
  let out = clock.read.get(v);
  if (!out) {
    const p: Record<string, string> = {};
    for (const { type, value } of clock.format.formatToParts(ms)) p[type] = value;
    out = {
      day: fmt(Number(p.year), Number(p.month), Number(p.day)),
      time: `${p.hour}:${p.minute}`,
    };
    if (clock.read.size >= MAX_READ) clock.read.clear();
    clock.read.set(v, out);
  }
  return out;
}

/**
 * The days a month ("YYYY-MM") or a period ("YYYY-MM-DD/YYYY-MM-DD", ISO 8601's interval, its first day not after
 * its last) spans, both included; null for anything else. A page's month and period values (pageValues.ts) and the
 * table rules that read them (filter.ts) take their days from here.
 */
export function spanOf(v: unknown): { start: Day; end: Day } | null {
  if (typeof v !== "string") return null;
  const m = MONTH.exec(v);
  if (m) return { start: `${v}-01`, end: lastDay(Number(m[1]), Number(m[2])) };
  const [start, end, rest] = v.split("/");
  if (rest !== undefined || !isDay(start) || !isDay(end) || start > end) return null;
  return { start, end };
}

/** The ranges of days counted from today a filter's date rule may ask for, by name (task 220). */
export const DAY_RANGES = ["this_week", "this_month", "next_7_days", "last_7_days"] as const;
export type DayRange = (typeof DAY_RANGES)[number];
export const isDayRange = (v: unknown): v is DayRange =>
  (DAY_RANGES as readonly unknown[]).includes(v);

/**
 * What a rule asks of a date, as days (`spanOf` reads them): «today» and a range by name, from the person's today (a
 * week starts on Monday; the seven days, ahead or behind, count today). Anything else, as it is.
 */
export function daysAsked<V>(v: V, today: Day): V | string {
  if (v === "today") return today;
  if (!isDayRange(v)) return v;
  if (v === "next_7_days") return `${today}/${addDays(today, 6)}`;
  if (v === "last_7_days") return `${addDays(today, -6)}/${today}`;
  return periodOf(today, v === "this_week" ? "week" : "month");
}

/** How a table groups its rows by a date (task 220): each day, each week or each month. */
export const DAY_GROUPS = ["day", "week", "month"] as const;
export type DayGroup = (typeof DAY_GROUPS)[number];

/** The day, the week (from its Monday, "YYYY-MM-DD/YYYY-MM-DD") or the month ("YYYY-MM") a day is in. */
export function periodOf(day: Day, by: DayGroup): string {
  if (by === "day") return day;
  if (by === "month") return day.slice(0, 7);
  const monday = addDays(day, 1 - isoWeekday(day));
  return `${monday}/${addDays(monday, 6)}`;
}
