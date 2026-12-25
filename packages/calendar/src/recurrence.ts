/**
 * Repeated events kept as one master: the days of a series (daily, weekly, monthly, yearly; until, count, exceptions),
 * its occurrences in a window (`expandAll`) and their ids.
 */
import type { CalEvent, Recurrence } from "./model.ts";
import { countedWeekday, nthWeekday, shiftRule } from "./rule.ts";
import { shiftWhenByDays, whenEndDay, whenStartDay } from "./shift.ts";
import {
  type CivilDay,
  civilFromDays,
  daysFromCivil,
  daysInMonth,
  startOfWeek,
  weekday,
} from "./time.ts";

const MAX_STEPS = 60_000;
/**
 * Occurrences after which `expandAll` opens no more series: years of hundreds of daily series. A calendar from outside may
 * hold thousands of series, each with every one of its days lasting a century, and all of them touch any window (A-55).
 */
export const EXPANDED_MAX = 200_000;

export const occurrenceId = (seriesId: string, day: CivilDay): string => `${seriesId}~${day}`;

export function parseOccurrenceId(id: string): { seriesId: string; day: CivilDay } | null {
  const i = id.lastIndexOf("~");
  if (i < 0) return null;
  const day = Number(id.slice(i + 1));
  return Number.isInteger(day) ? { seriesId: id.slice(0, i), day } : null;
}

/**
 * Start days of a series in order, honouring `until` and `count` (not the exdates). With `from`, the ones before it may
 * be left out: they are counted, not walked, so a series begun a century ago answers for today at once (A-55).
 */
function* seriesDays(
  start: CivilDay,
  r: Recurrence,
  from = Number.NEGATIVE_INFINITY,
): Generator<CivilDay> {
  if (r.offset) {
    // Counted where the rule is told, each day brought back from there.
    const { offset } = r;
    const told = shiftRule(r, -offset, -offset);
    const days = seriesDays(start - offset, told, from - offset);
    for (const day of days) yield day + offset;
    return;
  }
  const interval = Math.max(1, Math.floor(r.interval || 1));
  const { y, m, d } = civilFromDays(start);
  /** The step to begin at: the last one sure not to leave out a day from `from` on. */
  const skipTo = (steps: number) => (steps > 0 ? Math.min(Math.floor(steps), MAX_STEPS) : 0);
  /** Those skipped are not among its times: with a number of them, all are walked. */
  const counts = (!!r.skips || !!r.nth) && r.count != null;
  let emitted = 0;
  const ok = (day: CivilDay) =>
    (r.until == null || day <= r.until) && (r.count == null || emitted < r.count);

  if (r.freq === "daily") {
    emitted = skipTo((from - start) / interval);
    for (let i = emitted; i < MAX_STEPS; i++) {
      const day = start + i * interval;
      if (!ok(day)) return;
      emitted++;
      yield day;
    }
  } else if (r.freq === "weekly") {
    const wds = [...new Set(r.byWeekday?.length ? r.byWeekday : [weekday(start)])]
      .map((w) => (w + 6) % 7) // Monday-first offsets
      .sort((a, b) => a - b);
    const week0 = startOfWeek(start, 1);
    const w0 = skipTo((from - 6 - week0) / (7 * interval));
    if (w0) emitted = wds.filter((o) => week0 + o >= start).length + (w0 - 1) * wds.length;
    for (let w = w0; w < MAX_STEPS; w++) {
      for (const off of wds) {
        const day = week0 + w * 7 * interval + off;
        if (day < start) continue;
        if (!ok(day)) return;
        emitted++;
        yield day;
      }
    }
  } else if (r.freq === "monthly") {
    const f = Number.isFinite(from) ? civilFromDays(from) : null;
    emitted = f && !counts ? skipTo((f.y * 12 + f.m - (y * 12 + m)) / interval) : 0;
    for (let k = emitted; k < MAX_STEPS; k++) {
      const total = y * 12 + (m - 1) + k * interval;
      const ny = Math.floor(total / 12);
      const nm = (total % 12) + 1;
      if (r.nth) {
        const day = nthWeekday(total, countedWeekday(r), r.nth);
        if (day === null || day < start) continue;
        if (!ok(day)) return;
        emitted++;
        yield day;
        continue;
      }
      if (r.skips && d > daysInMonth(ny, nm)) continue;
      const day = daysFromCivil(ny, nm, Math.min(d, daysInMonth(ny, nm)));
      if (!ok(day)) return;
      emitted++;
      yield day;
    }
  } else {
    emitted = Number.isFinite(from) && !counts ? skipTo((civilFromDays(from).y - y) / interval) : 0;
    for (let k = emitted; k < MAX_STEPS; k++) {
      const ny = y + k * interval;
      if (r.skips && d > daysInMonth(ny, m)) continue;
      const day = daysFromCivil(ny, m, Math.min(d, daysInMonth(ny, m)));
      if (!ok(day)) return;
      emitted++;
      yield day;
    }
  }
}

/** Days (of occurrence starts) of `e` that touch [from, to], without the deleted ones. */
export function occurrenceDays(e: CalEvent, from: CivilDay, to: CivilDay): CivilDay[] {
  const r = e.recurrence;
  if (!r) return [];
  const start = whenStartDay(e.when);
  const span = whenEndDay(e.when) - start;
  const skip = new Set(e.exdates ?? []);
  const out: CivilDay[] = [];
  for (const day of seriesDays(start, r, from - span)) {
    if (day > to) break;
    if (day + span < from || skip.has(day)) continue;
    out.push(day);
  }
  return out;
}

/** Number of occurrences that start before `day`, deleted ones included (what `count` counts). */
export function occurrencesBefore(e: CalEvent, day: CivilDay): number {
  const r = e.recurrence;
  if (!r) return 0;
  let n = 0;
  for (const d of seriesDays(whenStartDay(e.when), r)) {
    if (d >= day) break;
    n++;
  }
  return n;
}

/**
 * How many events `after` has less than `before`, each day of a series one of them; null: a series with no end lost its
 * end, or went whole, and there is no such number.
 */
export function eventsLost(before: readonly CalEvent[], after: readonly CalEvent[]): number | null {
  const left = new Map(after.map((e) => [e.id, e]));
  const endless = (e: CalEvent) => !!e.recurrence && !e.recurrence.count && !e.recurrence.until;
  const size = (e: CalEvent | undefined, r = e?.recurrence) =>
    !e ? 0 : r ? occurrenceDays(e, whenStartDay(e.when), Number.POSITIVE_INFINITY).length : 1;
  let lost = 0;
  for (const e of before) {
    const now = left.get(e.id);
    if (now === e) continue;
    if (!endless(e)) lost += size(e) - size(now);
    else if (now && endless(now)) lost += (now.exdates?.length ?? 0) - (e.exdates?.length ?? 0);
    else return null;
  }
  return lost;
}

export function makeOccurrence(master: CalEvent, day: CivilDay): CalEvent {
  const start = whenStartDay(master.when);
  return {
    ...master,
    id: occurrenceId(master.id, day),
    seriesId: master.id,
    occurrenceDay: day,
    when: shiftWhenByDays(master.when, day - start),
  };
}

/** Occurrence objects per master, so repeated expansions return the same objects (and callers can cache on them). */
export type OccurrenceCache = WeakMap<CalEvent, Map<CivilDay, CalEvent>>;

/**
 * Replaces every recurring event by its occurrences touching [from, to]. Plain events pass
 * through untouched (the caller filters them by range as it always did). Past `EXPANDED_MAX` occurrences the series
 * left are not opened.
 */
export function expandAll(
  events: readonly CalEvent[],
  from: CivilDay,
  to: CivilDay,
  cache?: OccurrenceCache,
): CalEvent[] {
  const out: CalEvent[] = [];
  let made = 0;
  for (const e of events) {
    if (!e.recurrence) {
      out.push(e);
      continue;
    }
    if (made >= EXPANDED_MAX) continue;
    let byDay = cache?.get(e);
    if (cache && !byDay) {
      byDay = new Map();
      cache.set(e, byDay);
    }
    for (const day of occurrenceDays(e, from, to)) {
      made++;
      let occ = byDay?.get(day);
      if (!occ) {
        occ = makeOccurrence(e, day);
        byDay?.set(day, occ);
      }
      out.push(occ);
    }
  }
  return out;
}

/**
 * An external event's id with the day of its series said one way: that day is `<series>~<day>` while it follows the
 * series and `<series>:<day>` once the calendar changed it on its own (`ical.ts`), and it is the same day (task 278).
 */
export const occurrenceKey = (id: string): string =>
  id.startsWith("ext:") ? id.replace(/:(-?\d+)$/, "~$1") : id;

/** The occurrence `id` points to, built on demand (no range needed), as the calendar has it now. */
export function resolveOccurrence(events: readonly CalEvent[], id: string): CalEvent | null {
  const direct = events.find((e) => e.id === id);
  if (direct && !direct.recurrence) return direct;
  const key = occurrenceKey(id);
  const p = parseOccurrenceId(key);
  if (!p) return direct ?? null;
  if (id.startsWith("ext:")) {
    const changed = events.find((e) => e.id === `${p.seriesId}:${p.day}`);
    if (changed) return changed;
  }
  const master = events.find((e) => e.id === p.seriesId);
  if (!master?.recurrence) return null;
  const days = occurrenceDays(master, p.day, p.day);
  return days.includes(p.day) ? makeOccurrence(master, p.day) : null;
}
