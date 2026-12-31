import type { CalEvent, Recurrence, When } from "./model.ts";
import { occurrenceDays } from "./recurrence.ts";
import { type EventChange, moveSeriesWhen, type Scope } from "./recurrenceEdit.ts";
import { moveRule } from "./rule.ts";
import { patchFrom, toldIn, zoneChange } from "./seen.ts";
import { shiftWhenByDays, timedSpan, whenStartDay } from "./shift.ts";
import { addMonths, type CivilDay, toLocal, weekday } from "./time.ts";

/**
 * Series kept as separate notes. Every note of a series is a plain event with the same `series.id`
 * and the rule it was made with; nothing expands. The functions here create the notes of a series,
 * keep an open-ended series going as time passes, and apply edits and deletions to the notes of a
 * series by scope. They take and return plain event lists (like `editOccurrence`).
 */

/** How far ahead the notes of a series are created: twelve months. */
export const SERIES_HORIZON_MONTHS = 12;

export const seriesHorizon = (today: CivilDay): CivilDay => addMonths(today, SERIES_HORIZON_MONTHS);

export interface SeriesContext {
  newId: () => string;
  now: number;
  today: CivilDay;
  /** The zone of whoever makes the change, and that of the hours of the events with none of their own (D-141). */
  tz?: string;
  home?: string;
}

const startDay = (e: CalEvent): CivilDay => whenStartDay(e.when);

/** The notes of each series, earliest first. */
export function seriesGroups(events: readonly CalEvent[]): Map<string, CalEvent[]> {
  const groups = new Map<string, CalEvent[]>();
  for (const e of events) {
    if (!e.series) continue;
    const list = groups.get(e.series.id);
    if (list) list.push(e);
    else groups.set(e.series.id, [e]);
  }
  for (const list of groups.values()) list.sort((a, b) => startDay(a) - startDay(b));
  return groups;
}

/** Whether the event belongs to a series with more than one note (editing it is a question of scope). */
export function inSeries(events: readonly CalEvent[], id: string): boolean {
  const e = events.find((x) => x.id === id);
  if (!e?.series) return false;
  let n = 0;
  for (const x of events) if (x.series?.id === e.series.id && ++n > 1) return true;
  return false;
}

const copyOf = (
  from: CalEvent,
  day: CivilDay,
  series: NonNullable<CalEvent["series"]>,
  ctx: SeriesContext,
): CalEvent => ({
  ...from,
  id: ctx.newId(),
  when: shiftWhenByDays(from.when, day - startDay(from)),
  done: false,
  created: ctx.now,
  updated: ctx.now,
  series,
  // The outside event the first one is linked to is that one's: all of them would show at its time.
  external: null,
});

/** Days (after `after`) on which `rule`, counted from `first`, has an occurrence up to `horizon`. */
function daysAfter(
  first: CalEvent,
  rule: Recurrence,
  after: CivilDay,
  horizon: CivilDay,
): CivilDay[] {
  const master: CalEvent = { ...first, recurrence: rule, exdates: undefined, series: undefined };
  // Those that begin after it: one that lasts into the next day touches that day too, and would be made again.
  return occurrenceDays(master, after + 1, horizon).filter((d) => d > after);
}

/** `base` and the notes that follow it, up to the horizon (and the rule's own end). Returns them, base first. */
export function makeSeries(
  base: CalEvent,
  rule: Recurrence,
  seriesId: string,
  ctx: SeriesContext,
): CalEvent[] {
  const series = { id: seriesId, rule };
  const first: CalEvent = { ...base, series, updated: ctx.now };
  const days = daysAfter(base, rule, startDay(base), seriesHorizon(ctx.today));
  return [first, ...days.map((d) => copyOf(base, d, series, ctx))];
}

/**
 * What was already made of each series, by its id: up to what day, with what rule, and where some of its notes began
 * then (its first, middle and last), which say by how much the whole series moved since.
 */
export type SeriesMade = Readonly<
  Record<string, readonly [day: CivilDay, rule: string, at: Readonly<Record<string, CivilDay>>]>
>;

/**
 * By how many days the end of a series was moved, with all of it or with «this and the following»: the last two notes it
 * is told by moved the same. One moved alone says nothing.
 */
function movedBy(list: readonly CalEvent[], at: Readonly<Record<string, CivilDay>>): number {
  const by = new Set(
    list
      .flatMap((e) => (at[e.id] === undefined ? [] : [startDay(e) - (at[e.id] as CivilDay)]))
      .slice(-2),
  );
  return by.size === 1 ? ([...by][0] as number) : 0;
}

/** Of the last notes of a series, how many may have been moved on their own before its pattern is no longer looked for. */
const STRAY_NOTES = 5;

/**
 * How a series goes on (`list`: its notes, earliest first): the note its days are counted from, and the last one that
 * follows them, which the next ones copy. Not always its first and its last: one of them may have been moved on its
 * own, and «this and the following» or a new rule leaves the first notes on other days (task 254). It is the note from
 * which the rule gives the longest run of notes up to the end.
 */
function goesOn(list: readonly CalEvent[]): { from: CalEvent; like: CalEvent } | null {
  const last = list.at(-1);
  const rule = last?.series?.rule;
  if (!last || !rule) return null;
  const { until: _u, count: _c, ...pattern } = rule;
  const own = list.filter((e) => jsonEq(e.series?.rule, rule));
  for (let end = own.length - 1; end > 0 && end >= own.length - STRAY_NOTES; end--) {
    const like = own[end] as CalEvent;
    let best: { from: CalEvent; run: number } | null = null;
    for (const [i, from] of own.slice(0, end).entries()) {
      const master = { ...from, recurrence: pattern, exdates: undefined, series: undefined };
      const days = new Set(occurrenceDays(master, startDay(from), startDay(like)));
      let run = 0;
      while (run <= end - i && days.has(startDay(own[end - run] as CalEvent))) run++;
      if (run > (best?.run ?? 1)) best = { from, run };
      // All there are since it: no later one has a longer run.
      if (run > end - i) break;
    }
    if (best) return { from: best.from, like };
  }
  return { from: last, like: last };
}

/**
 * The day a rule that ends after some times ends, counted from `first`, among the days its events are really on
 * (`days`, earliest first): the nearest one, as either `first` or the others may have been moved since.
 */
function countedEnd(
  first: CalEvent,
  rule: Recurrence,
  days: readonly CivilDay[],
  horizon: CivilDay,
): CivilDay {
  if (rule.count == null) return Number.POSITIVE_INFINITY;
  const told = [startDay(first), ...daysAfter(first, rule, startDay(first), horizon + 31)];
  const end = told[rule.count - 1];
  if (end === undefined) return Number.POSITIVE_INFINITY;
  return days.reduce((a, b) => (Math.abs(b - end) < Math.abs(a - end) ? b : a), startDay(first));
}

/** What `extendSeries` leaves made: every series with a rule, up to the horizon. */
export function seriesMade(events: readonly CalEvent[], ctx: SeriesContext): SeriesMade {
  const horizon = seriesHorizon(ctx.today);
  return Object.fromEntries(
    [...seriesGroups(events)].flatMap(([id, list]) => {
      const rule = list.at(-1)?.series?.rule;
      if (!rule) return [];
      const told = [list[0], list[list.length >> 1], list.at(-1)].flatMap((e) => (e ? [e] : []));
      const at = Object.fromEntries(told.map((e) => [e.id, startDay(e)]));
      return [[id, [horizon, JSON.stringify(rule), at] as const]];
    }),
  );
}

/**
 * The notes that open-ended series are missing up to the horizon. Only the stretch after the last
 * note is filled: a gap in the middle is a note somebody deleted, not one that was never made. With `made`, what was
 * made once is not made again either: the last note moved to an earlier day or deleted in Boni leaves such a gap at the end.
 */
export function extendSeries(
  events: readonly CalEvent[],
  ctx: SeriesContext,
  made: SeriesMade = {},
): CalEvent[] {
  const out: CalEvent[] = [];
  for (const list of seriesGroups(events).values()) {
    const on = goesOn(list);
    const last = list[list.length - 1];
    const rule = last?.series?.rule;
    if (!on || !last || !rule) continue;
    const [until, by, at] = made[last.series?.id ?? ""] ?? [];
    // Ended since, before what was made: nothing is missing, also where its last note was moved to an earlier day.
    if (until !== undefined && rule.until != null && rule.until <= until) continue;
    const from =
      until !== undefined && by === JSON.stringify(rule)
        ? Math.max(startDay(last), until + movedBy(list, at ?? {}))
        : startDay(last);
    const { count: _c, ...pattern } = rule;
    const horizon = seriesHorizon(ctx.today);
    const ahead = daysAfter(on.from, pattern, from, horizon);
    const end = countedEnd(list[0] as CalEvent, rule, [startDay(last), ...ahead], horizon);
    for (const d of ahead.filter((d) => d <= end)) {
      out.push(copyOf(on.like, d, last.series as NonNullable<CalEvent["series"]>, ctx));
    }
  }
  return out;
}

const withEnd = (e: CalEvent, until: CivilDay): CalEvent =>
  e.series?.rule
    ? { ...e, series: { ...e.series, rule: { ...e.series.rule, until, count: null } } }
    : e;

/** The day a series cut after these notes ends: its last one's, as a day after it may be one that somebody deleted. */
const lastDay = (left: readonly CalEvent[]): CivilDay => Math.max(...left.map(startDay));

const jsonEq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Where a note goes when the one that was changed with it has another zone, and the change is not a move but its zone or
 * its first hours: each keeps, or gets, the hours its own detail shows (D-141). Null for any other change.
 */
function inOwnZone(
  e: CalEvent,
  to: When,
  { zone }: Partial<CalEvent>,
  { tz, home }: SeriesContext,
): When | null {
  if (to.kind !== "timed" || !tz || !home) return null;
  if (zone !== undefined && e.when.kind === "timed")
    return patchFrom(e, zoneChange(toldIn(e, tz), zone, tz), tz, home).when ?? null;
  if (zone !== undefined || e.when.kind !== "allday") return null;
  const [from, till] = [toLocal(to.start, to.tz), toLocal(to.end, to.tz)];
  const day = whenStartDay(e.when);
  return timedSpan(
    { day, minute: from.minute },
    { day: day + till.day - from.day, minute: till.minute },
    e.zone ?? home,
  );
}

/**
 * Applies an edit or a deletion of event `id` to the notes of its series.
 *  - this: only that note; following: it and the later ones; all: every note (for a deletion, those
 *    from today on, plus the one asked for: past notes are history).
 * A deletion that takes the end of the series also ends the series (the remaining notes get an
 * `until`), so the next top-up does not bring the notes back. An edit moves the whole scope by the same
 * change: same wall-clock offset, same day offset, new duration (like a master). Marking a task done
 * only ever touches the note itself.
 */
export function editSeries(
  events: readonly CalEvent[],
  id: string,
  scope: Scope,
  change: EventChange,
  ctx: SeriesContext,
): CalEvent[] {
  const target = events.find((e) => e.id === id);
  if (!target?.series) return [...events];
  const sid = target.series.id;
  const day = startDay(target);
  const siblings = events.filter((e) => e.series?.id === sid);
  // Only notes of this series are ever in scope: an edit maps over every event, not over `siblings`.
  const inScope = (e: CalEvent): boolean =>
    e === target ||
    (e.series?.id === sid &&
      ((scope === "following" && startDay(e) >= day) ||
        (scope === "all" && (change.remove ? startDay(e) >= ctx.today : true))));

  if (change.remove) {
    const gone = new Set(siblings.filter(inScope));
    const rest = events.filter((e) => !gone.has(e));
    const survivors = siblings.filter((e) => !gone.has(e));
    const endsSeries = scope !== "this" || survivors.every((e) => startDay(e) < day);
    if (!endsSeries) return rest;
    const until = lastDay(survivors);
    return rest.map((e) => (survivors.includes(e) ? withEnd(e, until) : e));
  }

  const { when: newWhen, done, series: _s, ...rest } = change.patch ?? {};
  const changedProps = rest.props
    ? Object.fromEntries(Object.entries(rest.props).filter(([k, v]) => !jsonEq(v, target.props[k])))
    : null;
  const removedProps = rest.props
    ? Object.keys(target.props).filter((k) => !(k in (rest.props ?? {})))
    : [];
  const dayDelta = newWhen ? whenStartDay(newWhen) - day : 0;
  // Moved to another calendar from this one on: the notes left behind end here, or more would be made after them.
  const leaves =
    scope === "following" && !!rest.calendarId && rest.calendarId !== target.calendarId;
  const left = leaves ? siblings.filter((e) => !inScope(e)) : [];
  return events.map((e) => {
    if (!inScope(e)) return left.includes(e) ? withEnd(e, lastDay(left)) : e;
    const { props: _p, ...generic } = rest;
    const next: CalEvent = { ...e, ...generic, updated: ctx.now };
    if (newWhen) next.when = e === target ? newWhen : moveSeriesWhen(e.when, target.when, newWhen);
    const apart =
      newWhen && (e.zone ?? null) !== (target.zone ?? null) && inOwnZone(e, newWhen, rest, ctx);
    if (apart) {
      next.when = apart;
      const days = startDay(next) - startDay(e);
      if (days && e.series?.rule)
        next.series = {
          ...e.series,
          rule: moveRule(e.series.rule, startDay(e), startDay(next), days).rule,
        };
    }
    // Its rule goes to the days it moved to, or the notes made later would fall on the old ones.
    else if (e.series?.rule && scope !== "this" && (dayDelta || change.turned)) {
      const to = moveRule(e.series.rule, day, day + dayDelta, change.turned);
      next.series = { ...e.series, rule: to.rule };
      // «The second Tuesday» put on a Wednesday: each month's own.
      const own = to.day(startDay(e)) - (startDay(e) + dayDelta);
      if (e !== target) next.when = shiftWhenByDays(next.when, own);
    }
    if (changedProps) {
      const props = { ...e.props, ...changedProps };
      for (const k of removedProps) delete props[k];
      next.props = props;
    }
    if (e === target && done !== undefined) next.done = done;
    return next;
  });
}

/** Whether two rules, each counted from its day, repeat on the same days, whenever each ends. */
function sameDays(a: Recurrence, aDay: CivilDay, b: Recurrence, bDay: CivilDay): boolean {
  const days = (r: Recurrence, day: CivilDay) =>
    r.freq === "weekly" || r.nth
      ? [...new Set(r.byWeekday?.length ? r.byWeekday : [weekday(day)])]
      : [];
  const told = (r: Recurrence, day: CivilDay) => [
    r.freq,
    r.interval,
    r.nth ?? 0,
    r.on ?? [],
    r.offset ?? 0,
    days(r, day).sort(),
  ];
  return jsonEq(told(a, aDay), told(b, bDay));
}

/**
 * The series of `target` with another end from it on (`rule`: the one it had but for that): the later notes stay as they
 * are, on the days they are on and with what was written in each, up to the new end; the ones a later end asks for are
 * made.
 */
function setSeriesEnd(
  events: readonly CalEvent[],
  target: CalEvent,
  later: readonly CalEvent[],
  end: Recurrence,
  ctx: SeriesContext,
): CalEvent[] {
  /** A note's own pattern (moved with «this and the following», another one than the target's) with the new end. */
  const told = (e: CalEvent): NonNullable<CalEvent["series"]> => {
    const { until: _u, count: _c, ...pattern } = e.series?.rule ?? end;
    const until = end.until != null ? { until: end.until } : {};
    const count = end.count != null ? { count: end.count } : {};
    return { id: e.series?.id ?? "", rule: { ...pattern, ...until, ...count } };
  };
  const day = startDay(target);
  const horizon = seriesHorizon(ctx.today);
  const { from, like } = goesOn([target, ...later]) ?? { from: target, like: target };
  const { until: _u, count: _c, ...pattern } = told(like).rule as Recurrence;
  const after = Math.max(day, ...later.map(startDay));
  const ahead = daysAfter(from, pattern, after, horizon);
  const last = end.until ?? countedEnd(target, end, [...later.map(startDay), ...ahead], horizon);
  const kept = new Set([target, ...later.filter((e) => startDay(e) <= last)]);
  const gone = new Set(later.filter((e) => !kept.has(e)));
  return [
    ...events
      .filter((e) => !gone.has(e))
      .map((e) => (kept.has(e) ? { ...e, series: told(e), updated: ctx.now } : e)),
    ...ahead.filter((d) => d <= last).map((d) => copyOf(like, d, told(like), ctx)),
  ];
}

/**
 * Gives the series of `id` a new rule from that note on: the later notes are replaced by the ones the
 * new rule makes (so edits made to them are lost), earlier ones stay. A rule that only ends at another time keeps them
 * (`setSeriesEnd`). A null rule ends the series at this note, which stops being part of it. Without a series yet,
 * `rule` starts one.
 */
export function setSeriesRule(
  events: readonly CalEvent[],
  id: string,
  rule: Recurrence | null,
  seriesId: string,
  ctx: SeriesContext,
): CalEvent[] {
  const target = events.find((e) => e.id === id);
  if (!target) return [...events];
  const day = startDay(target);
  const sid = target.series?.id;
  const later = (e: CalEvent) => !!sid && e.series?.id === sid && startDay(e) > day;
  const was = target.series?.rule;
  const after = events.filter(later).sort((a, b) => startDay(a) - startDay(b));
  // Its days are the ones the others follow, also where this note was moved to another on its own.
  const from =
    target.series && goesOn([target, ...after].filter((e) => jsonEq(e.series?.rule, was)));
  if (rule && was && from && after.length > 0 && sameDays(was, startDay(from.from), rule, day)) {
    if (!jsonEq([was.until, was.count], [rule.until, rule.count]))
      return setSeriesEnd(events, target, after, rule, ctx);
    if (after.every((e) => jsonEq(e.series?.rule, was))) return [...events];
  }
  const kept = events.filter((e) => !later(e));
  if (rule === null) {
    return kept.map((e) => (e === target ? { ...e, series: undefined, updated: ctx.now } : e));
  }
  const made = makeSeries(target, rule, sid ?? seriesId, ctx);
  const replaced = kept.map((e) => (e === target ? (made[0] as CalEvent) : e));
  return [...replaced, ...made.slice(1)];
}
