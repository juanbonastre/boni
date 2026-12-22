import type { When } from "./model.ts";
import { type CivilDay, fromLocal, MS_DAY, MS_HOUR, MS_MIN, toLocal } from "./time.ts";

/** Moves an event by whole days keeping its wall-clock times (so DST never shifts the hour). */
export function shiftWhenByDays(when: When, dayDelta: number): When {
  if (dayDelta === 0) return when;
  if (when.kind === "allday") {
    return { kind: "allday", startDay: when.startDay + dayDelta, endDay: when.endDay + dayDelta };
  }
  const a = toLocal(when.start, when.tz);
  const b = toLocal(when.end, when.tz);
  return {
    kind: "timed",
    start: fromLocal(a.day + dayDelta, a.minute, when.tz),
    end: fromLocal(b.day + dayDelta, b.minute, when.tz),
    tz: when.tz,
  };
}

/** First local day of an event. */
export function whenStartDay(when: When): CivilDay {
  return when.kind === "allday" ? when.startDay : toLocal(when.start, when.tz).day;
}

/**
 * Last local day of an event (inclusive). A timed event ending exactly at midnight does not
 * touch the next day.
 */
export function whenEndDay(when: When): CivilDay {
  if (when.kind === "allday") return when.endDay;
  const a = toLocal(when.start, when.tz);
  const b = toLocal(Math.max(when.end, when.start), when.tz);
  return b.day > a.day && b.minute === 0 ? b.day - 1 : b.day;
}

/** Changes one edge of an all-day span, never letting the end go before the start. */
export function resizeAllDay(
  when: Extract<When, { kind: "allday" }>,
  edge: "start" | "end",
  day: CivilDay,
): When {
  return edge === "start"
    ? { kind: "allday", startDay: Math.min(day, when.endDay), endDay: when.endDay }
    : { kind: "allday", startDay: when.startDay, endDay: Math.max(day, when.startDay) };
}

/** An all-day span between two days picked in any order. */
export function allDaySpan(a: CivilDay, b: CivilDay): When {
  return { kind: "allday", startDay: Math.min(a, b), endDay: Math.max(a, b) };
}

type TimedWhen = Extract<When, { kind: "timed" }>;

/**
 * The first instant after the start whose wall-clock time in the event's zone is `minute`. An hour that autumn's
 * clock change repeats counts twice, so both are looked at; one that spring's skips is where `fromLocal` puts it.
 */
function firstAfterStart({ start, tz }: TimedWhen, minute: number): number {
  const { day } = toLocal(start, tz);
  for (const d of [day, day + 1]) {
    const at = fromLocal(d, minute, tz);
    const same = [at - MS_HOUR, at, at + MS_HOUR].filter((ms) => {
      const local = toLocal(ms, tz);
      return local.day === d && local.minute === minute;
    });
    const next = (same.length > 0 ? same : [at]).find((ms) => ms > start);
    if (next !== undefined) return next;
  }
  return start + 15 * MS_MIN;
}

/**
 * A timed event once its start's time is typed as `minute` (0 to 1440; 1440, «24:00», is the midnight that ends the
 * day it starts on): it keeps its duration. One that already starts at midnight is left as it is by «24:00».
 */
export function startAtMinute(when: TimedWhen, minute: number): TimedWhen {
  const { start, end, tz } = when;
  const a = toLocal(start, tz);
  // Midnight, or the first time of a day whose midnight a clock change skips.
  if (minute === 1440 && (a.minute === 0 || start === fromLocal(a.day, 0, tz))) return when;
  const next = fromLocal(a.day, minute, tz);
  return { kind: "timed", start: next, end: next + (end - start), tz };
}

/**
 * The end of a timed event once its time is typed as `minute` (0 to 1440; 1440, «24:00», is the midnight that ends a
 * day). An event of up to a day ends the first time the clock says so after its start, so correcting a wrong hour
 * also takes back the day it added; a longer one keeps the day it ends on. Never at or before the start.
 */
export function endAtMinute(when: TimedWhen, minute: number): number {
  const { start, end, tz } = when;
  const clock = minute % 1440;
  const a = toLocal(start, tz);
  const b = toLocal(end, tz);
  if (end > start && clock === b.minute) return end;
  // A day by the clock is 25 hours when autumn's change falls inside it.
  const aDayLater = Math.max(start + MS_DAY, fromLocal(a.day + 1, a.minute, tz));
  if (end > aDayLater) {
    const kept = fromLocal(b.day, minute, tz);
    if (kept > start) return kept;
  }
  return firstAfterStart(when, clock);
}
