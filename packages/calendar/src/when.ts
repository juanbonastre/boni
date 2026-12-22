import {
  dayToIso,
  formatInstant,
  hhmmToMinute,
  isoToDay,
  minuteToHhmm,
  parseInstant,
} from "./codec.ts";
import { fromLocal, toLocal } from "./time.ts";

/**
 * When a record is, as its fields hold it: a day with hours and an end day, or two ends that are each a day or an
 * instant. Moving its start keeps its duration, as Boni Calendar's detail does, and its end is never before its start.
 * The Bandeja's card and the server correct a proposal with these (problem 26), so both give the same.
 */

/** The parts of a record's when, named as the roles its fields play (docs/clases.md §6). */
export const WHEN_PARTS = ["date", "time", "endTime", "endDate", "start", "end"] as const;
export type WhenPart = (typeof WHEN_PARTS)[number];
/** The parts that say when it starts; the others say when it ends. */
export const START_PARTS: readonly WhenPart[] = ["date", "time", "start"];
export const END_PARTS: readonly WhenPart[] = ["endTime", "endDate", "end"];

/** What each part holds; a part with no value (or no field) is null or missing. */
export type WhenParts = Partial<Record<WhenPart, unknown>>;

const DAY_MIN = 1440;

/** A day and hours as wall-clock minutes from its first midnight: what a person compares, also on a day of 23 hours. */
function hoursOf(v: WhenParts): { day: number; start: number; end: number } | null {
  const day = isoToDay(v.date);
  const start = hhmmToMinute(v.time);
  const end = hhmmToMinute(v.endTime);
  if (day === null || start === null || end === null) return null;
  return { day, start, end: ((isoToDay(v.endDate) ?? day) - day) * DAY_MIN + end };
}

/** A value that is a whole day, not an instant. */
const wholeDay = (v: unknown) =>
  typeof v === "string" && v.trim().length === 10 ? isoToDay(v) : null;

/** Whether it ends before it starts. With no end, or no start, it does not. */
export function endsBeforeStart(v: WhenParts, tz: string): boolean {
  const day = isoToDay(v.date);
  if (day !== null) {
    const endDay = isoToDay(v.endDate);
    if (endDay !== null && endDay < day) return true;
    const h = hoursOf(v);
    return h !== null && h.end < h.start;
  }
  const a = wholeDay(v.start);
  if (a !== null) {
    const b = isoToDay(v.end);
    return b !== null && b < a;
  }
  const start = parseInstant(v.start, tz);
  const end = parseInstant(v.end, tz);
  return start !== null && end !== null && end < start;
}

/** Whether it has a start and an end, in order: how long it lasts, which a start that moves keeps. */
export function hasLength(v: WhenParts, tz: string): boolean {
  if (endsBeforeStart(v, tz)) return false;
  if (isoToDay(v.date) !== null)
    return hhmmToMinute(v.endTime) !== null
      ? hhmmToMinute(v.time) !== null
      : isoToDay(v.endDate) !== null;
  if (wholeDay(v.start) !== null) return isoToDay(v.end) !== null;
  return parseInstant(v.start, tz) !== null && parseInstant(v.end, tz) !== null;
}

/**
 * The end's parts after its start moved from `before` to `after`, so it lasts the same: only the ones that change
 * (null empties one). Nothing when it had no end, had it before its start, or no longer has a start. Hours that pass
 * midnight take the end day; a collection with no field for it (`endDay` false) ends that day, at 23:59.
 */
export function moveEnd(
  before: WhenParts,
  after: WhenParts,
  o: { tz: string; endDay: boolean },
): Partial<Record<WhenPart, string | null>> {
  if (endsBeforeStart(before, o.tz)) return {};
  const day = isoToDay(after.date);
  const was = hoursOf(before);
  const startMin = hhmmToMinute(after.time);
  if (day !== null && was && startMin !== null) {
    if (day === was.day && startMin === was.start) return {};
    // In instants, as the calendar moves an event: across a change of hour it lasts the same.
    const length = fromLocal(was.day, was.end, o.tz) - fromLocal(was.day, was.start, o.tz);
    const e = toLocal(fromLocal(day, startMin, o.tz) + length, o.tz);
    let end = (e.day - day) * DAY_MIN + Math.round(e.minute);
    // An hour that happens twice, written the same both times: by the clock on the wall.
    if (end < startMin) end = startMin + (was.end - was.start);
    const days = Math.floor(end / DAY_MIN);
    if (days > 0 && !o.endDay) return { endTime: "23:59" };
    return {
      endTime: minuteToHhmm(end - days * DAY_MIN),
      ...(days > 0 || before.endDate ? { endDate: days > 0 ? dayToIso(day + days) : null } : {}),
    };
  }
  const from = isoToDay(before.date);
  const endDay = isoToDay(before.endDate);
  if (day !== null && from !== null && endDay !== null)
    return day === from ? {} : { endDate: dayToIso(endDay + (day - from)) };
  const a = wholeDay(before.start);
  const b = wholeDay(after.start);
  const last = isoToDay(before.end);
  if (a !== null && b !== null && last !== null)
    return a === b ? {} : { end: dayToIso(last + (b - a)) };
  if (a !== null || b !== null) return {};
  const s0 = parseInstant(before.start, o.tz);
  const s1 = parseInstant(after.start, o.tz);
  const e0 = parseInstant(before.end, o.tz);
  if (s0 === null || s1 === null || e0 === null || s0 === s1) return {};
  return { end: formatInstant(s1 + (e0 - s0)) };
}
