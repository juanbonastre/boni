/**
 * An event as it is seen from a time zone. Every event keeps the zone its hours are told in (its own, its collection's
 * or its calendar file's): what repeats does so by that zone's clock, and what is saved is written in it. The screen
 * tells every hour in the zone the person chose, so an event seen from another one keeps its real moment (task 239).
 */
import type { CalEvent, Recurrence, When } from "./model.ts";
import { whenStartDay } from "./shift.ts";
import type { CivilDay } from "./time.ts";

/** A repetition whose start moved `days`: its weekdays and its last day with it. */
export const shiftRule = (r: Recurrence, days: number): Recurrence =>
  days
    ? {
        ...r,
        ...(r.byWeekday?.length
          ? { byWeekday: r.byWeekday.map((w) => (((w + days) % 7) + 7) % 7) }
          : {}),
        ...(r.until != null ? { until: r.until + days } : {}),
      }
    : r;

/** The moment told by the clock of `tz`; days stay as they are. */
const whenIn = (when: When, tz: string): When =>
  when.kind === "timed" && when.tz !== tz ? { ...when, tz } : when;

/** How many days later the event starts by the clock of `tz` than by its own (-1, 0 or 1). */
const daysApart = (when: When, tz: string): number =>
  when.kind === "timed" && when.tz !== tz ? whenStartDay(whenIn(when, tz)) - whenStartDay(when) : 0;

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
    if (days && ev.recurrence) out.recurrence = shiftRule(ev.recurrence, days);
    if (days && ev.series?.rule)
      out.series = { ...ev.series, rule: shiftRule(ev.series.rule, days) };
    seen.set(ev, out);
  }
  return out;
}

/** The days to expand so that none is missed of those that `tz` sees in [from, to]: another zone's day may be the next. */
export const daysAround = (from: CivilDay, to: CivilDay): [CivilDay, CivilDay] => [
  from - 1,
  to + 1,
];

/** A repetition chosen for an event as `tz` shows it, in the days of the event's own zone. */
export const ruleFrom = (ev: Pick<CalEvent, "when">, rule: Recurrence, tz: string): Recurrence =>
  shiftRule(rule, -daysApart(ev.when, tz));

/**
 * A change made to an event as `tz` shows it, as it is kept: the hours in the zone the event had, or in `zone` (its
 * calendar's) for one that had none.
 */
export function patchFrom(
  ev: CalEvent,
  patch: Partial<CalEvent>,
  tz: string,
  zone: string | undefined,
): Partial<CalEvent> {
  const out = { ...patch };
  if (out.when?.kind === "timed")
    out.when = whenIn(out.when, ev.when.kind === "timed" ? ev.when.tz : (zone ?? out.when.tz));
  if (out.recurrence) out.recurrence = ruleFrom(ev, out.recurrence, tz);
  return out;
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
  if (days && ev.recurrence) kept.recurrence = shiftRule(ev.recurrence, days);
  if (days && ev.exdates) kept.exdates = ev.exdates.map((d) => d + days);
  if (days && ev.series?.rule)
    kept.series = { ...ev.series, rule: shiftRule(ev.series.rule, days) };
  return kept;
}
