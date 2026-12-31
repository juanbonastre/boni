/**
 * An event as it is seen from a time zone. Every event keeps the zone its hours are told in (its own, its collection's
 * or its calendar file's): what repeats does so by that zone's clock, and what is saved is written in it. The screen
 * tells every hour in the zone the person chose, so an event seen from another one keeps its real moment (task 239).
 */
import { dayToIso, hhmmToMinute, isoToDay, minuteToHhmm } from "./codec.ts";
import { isZone } from "./icalZones.ts";
import type { CalEvent, Recurrence, When } from "./model.ts";
import { shiftRule } from "./rule.ts";
import { timedSpan, whenStartDay } from "./shift.ts";
import { type CivilDay, fromLocal, toLocal } from "./time.ts";

/** The moment told by the clock of `tz`; days stay as they are. */
const whenIn = (when: When, tz: string): When =>
  when.kind === "timed" && when.tz !== tz ? { ...when, tz } : when;

/** How many days later the event starts by the clock of `tz` than by its own (-1, 0 or 1). */
const daysApart = (when: When, tz: string): number =>
  when.kind === "timed" && when.tz !== tz ? whenStartDay(whenIn(when, tz)) - whenStartDay(when) : 0;

/** Of the days a series moves in its own zone, from `was` to `now`, those that are not a move as `tz` shows it. */
export const turnedBy = (was: When, now: When, tz: string): number =>
  daysApart(was, tz) - daysApart(now, tz);

/**
 * A day and its hours as a record's columns say them, by the clock of its own zone (`own`: what that column holds, a zone
 * or not), told by the clock of `tz`: where it is on the screen. `over`: there it ends on another day than it starts. A
 * whole day is the same one everywhere.
 */
export function clockIn(
  w: { day: string; start: string | null; end: string | null },
  own: unknown,
  tz: string,
): { day: string; start: string | null; end: string | null; over?: true } {
  const zone = typeof own === "string" ? own.trim() : "";
  const [day, from] = [isoToDay(w.day), hhmmToMinute(w.start)];
  if (day === null || from === null || !zone || zone === tz || !isZone(zone)) return w;
  const s = toLocal(fromLocal(day, from, zone), tz);
  const till = hhmmToMinute(w.end);
  const e = till === null ? null : toLocal(fromLocal(till <= from ? day + 1 : day, till, zone), tz);
  return {
    day: dayToIso(s.day),
    start: minuteToHhmm(s.minute),
    end: e && minuteToHhmm(e.minute),
    ...(e && e.day > s.day ? { over: true as const } : {}),
  };
}

let seenTz = "";
/** The events seen from `seenTz`: the same object each time, as whoever paints them caches on it. */
let seen = new WeakMap<CalEvent, CalEvent>();

/**
 * The event with its hours, and the days of its repetition, told in `tz`; the same object when that changes nothing. Its
 * id, `occurrenceDay` and `exdates` stay in its own zone: they are names, not something to show.
 */
export function seenIn(ev: CalEvent, tz: string): CalEvent {
  if (ev.when.kind !== "timed" || ev.when.tz === tz) return ev;
  if (tz !== seenTz) {
    seenTz = tz;
    seen = new WeakMap();
  }
  let out = seen.get(ev);
  if (!out) {
    const days = daysApart(ev.when, tz);
    out = { ...ev, when: whenIn(ev.when, tz) };
    if (days && ev.recurrence) out.recurrence = shiftRule(ev.recurrence, days, days);
    if (days && ev.series?.rule)
      out.series = { ...ev.series, rule: shiftRule(ev.series.rule, days, days) };
    seen.set(ev, out);
  }
  return out;
}

/**
 * The event as its detail tells it: one with a zone of its own by that place's clock, any other by that of `tz`. For one
 * thing at a time: `seenIn` is the one that remembers.
 */
export const toldIn = (ev: CalEvent, tz: string): CalEvent => (ev.zone ? ev : seenIn(ev, tz));

/** The days to expand so that none is missed of those that `tz` sees in [from, to]: another zone's day may be the next. */
export const daysAround = (from: CivilDay, to: CivilDay): [CivilDay, CivilDay] => [
  from - 1,
  to + 1,
];

/** A repetition chosen for an event as `tz` shows it, in the days of the event's own zone. */
export const ruleFrom = (ev: Pick<CalEvent, "when">, rule: Recurrence, tz: string): Recurrence => {
  const days = -daysApart(ev.when, tz);
  return shiftRule(rule, days, days);
};

/**
 * A change made to an event, as it is kept: its hours in the zone the event has, or gets with the change; one with none
 * of its own has its calendar's (`home`), and one that is all day, that of the hours it had (`had`). A repetition comes
 * in the days its detail shows (`toldIn`).
 */
export function patchFrom(
  ev: CalEvent,
  patch: Partial<CalEvent>,
  tz: string,
  home: string | undefined,
  had?: string,
): Partial<CalEvent> {
  const out = { ...patch };
  if (out.when?.kind === "timed") {
    const own = ev.when.kind === "timed" ? ev.when.tz : (ev.zone ?? had ?? home);
    out.when = whenIn(out.when, (out.zone === undefined ? own : (out.zone ?? home)) ?? out.when.tz);
  }
  if (out.recurrence) out.recurrence = ruleFrom(ev, out.recurrence, ev.zone ?? tz);
  return out;
}

/**
 * The change that gives an event the zone `zone`, or takes away the one it has (null): the hours its detail shows are
 * that place's from now on, so it is its moment that moves. Of an event as `toldIn` gives it.
 */
export function zoneChange(ev: CalEvent, zone: string | null, tz: string): Partial<CalEvent> {
  if (ev.when.kind !== "timed") return { zone };
  const [from, to] = [toLocal(ev.when.start, ev.when.tz), toLocal(ev.when.end, ev.when.tz)];
  return { zone, when: timedSpan(from, to, zone ?? tz) };
}

/**
 * The event as a calendar whose hours are all in `zone` keeps it (none: as it comes): made or moved there from another
 * zone, the days of its repetition go with its start. A record linked to an outside event has that one's hours, not
 * the ones its repetition is told by.
 */
export function keptIn(ev: CalEvent, zone: string | undefined): CalEvent {
  if (!zone || ev.when.kind !== "timed" || ev.when.tz === zone) return ev;
  const kept = { ...ev, when: whenIn(ev.when, zone) };
  const days = ev.linked ? 0 : daysApart(ev.when, zone);
  if (days && ev.recurrence) kept.recurrence = shiftRule(ev.recurrence, days, days);
  if (days && ev.exdates) kept.exdates = ev.exdates.map((d) => d + days);
  if (days && ev.series?.rule)
    kept.series = { ...ev.series, rule: shiftRule(ev.series.rule, days, days) };
  return kept;
}
