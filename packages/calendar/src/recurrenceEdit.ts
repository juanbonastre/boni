/**
 * Editing a repeated event with a scope (this one, this and the following, all): how the master and its occurrences
 * change.
 */
import type { CalEvent, When } from "./model.ts";
import { makeOccurrence, occurrencesBefore, parseOccurrenceId } from "./recurrence.ts";
import { moveRule } from "./rule.ts";
import { shiftWhenByDays, timedSpan, whenStartDay } from "./shift.ts";
import { type CivilDay, fromLocal, toLocal } from "./time.ts";

export type Scope = "this" | "following" | "all";

export interface EventChange {
  patch?: Partial<CalEvent>;
  remove?: boolean;
  /** Of the days its new `when` moves it in its own zone, those that whoever moved it did not see (`turnedBy`). */
  turned?: number;
}

export interface EditContext {
  newId: () => string;
  now: number;
}

/** How long an event is by the clock of its zone, in minutes: the night the clocks change is as long as the others. */
function clockLength(w: Extract<When, { kind: "timed" }>): number {
  const [a, b] = [toLocal(w.start, w.tz), toLocal(w.end, w.tz)];
  const length = (b.day - a.day) * 1440 + (b.minute - a.minute);
  // Within the hour October repeats, the clock may say that it ends before it starts.
  return length > 0 ? length : (w.end - w.start) / 60_000;
}

/**
 * Where the master (series start) must go so that the dragged occurrence lands on `to`: same wall-clock offset, same day
 * offset, and the new duration by the clock; one that was only moved leaves the master its own.
 */
export function moveSeriesWhen(master: When, from: When, to: When): When {
  if (master.kind === "allday" && from.kind === "allday" && to.kind === "allday") {
    const startDay = master.startDay + (to.startDay - from.startDay);
    const moved = to.endDay - to.startDay === from.endDay - from.startDay;
    const w = moved ? master : to;
    return { kind: "allday", startDay, endDay: startDay + (w.endDay - w.startDay) };
  }
  if (master.kind === "timed" && from.kind === "timed" && to.kind === "timed") {
    const o = toLocal(from.start, from.tz);
    const n = toLocal(to.start, to.tz);
    const m = toLocal(master.start, master.tz);
    const moved = to.end - to.start === from.end - from.start;
    const length = clockLength(moved ? master : to);
    const start = (m.day + (n.day - o.day)) * 1440 + m.minute + (n.minute - o.minute);
    const at = (minutes: number) => {
      const day = Math.floor(minutes / 1440);
      return { day, minute: minutes - day * 1440 };
    };
    // Put in another zone, so is the whole series; only moved, each of its events keeps the one it has.
    return timedSpan(at(start), at(start + length), to.tz === from.tz ? master.tz : to.tz);
  }
  // The kind changed (timed <-> all-day): the new shape, as many days from the master's as from this occurrence's.
  const days = whenStartDay(master) - whenStartDay(from);
  if (to.kind === "allday")
    return { ...to, startDay: to.startDay + days, endDay: to.endDay + days };
  const { day, minute } = toLocal(to.start, to.tz);
  const start = fromLocal(day + days, minute, to.tz);
  return { ...to, start, end: start + (to.end - to.start) };
}

const detach = (occ: CalEvent): CalEvent => {
  const { seriesId: _s, occurrenceDay: _d, exdates: _x, ...rest } = occ;
  return { ...rest, recurrence: null };
};

/**
 * Applies a change (or a deletion) to one occurrence of a series.
 *  - all: the change goes to the series' master;
 *  - this: the occurrence is removed from the series and, unless deleting, re-created as a plain event;
 *  - following: the series is cut before the occurrence and, unless deleting, a new series starts there.
 * `id` may also be a plain event id: then it is just patched or removed.
 */
export function editOccurrence(
  events: readonly CalEvent[],
  id: string,
  scope: Scope,
  change: EventChange,
  ctx: EditContext,
): CalEvent[] {
  const p = parseOccurrenceId(id);
  const master = p ? events.find((e) => e.id === p.seriesId) : undefined;
  if (!p || !master?.recurrence) {
    return change.remove
      ? events.filter((e) => e.id !== id)
      : events.map((e) => (e.id === id ? { ...e, ...change.patch, updated: ctx.now } : e));
  }

  const day = p.day;
  const occ = makeOccurrence(master, day);
  const r = master.recurrence;
  const startDay = whenStartDay(master.when);
  const { when: newWhen, ...rest } = change.patch ?? {};
  const target = newWhen ?? occ.when;
  const dayDelta = whenStartDay(target) - whenStartDay(occ.when);
  const going = moveRule(r, day, day + dayDelta, change.turned);
  const replace = (next: CalEvent[]) => events.filter((e) => e.id !== master.id).concat(next);

  const asAll = (): CalEvent[] => {
    if (change.remove) return events.filter((e) => e.id !== master.id);
    // The other days of a rule such as «the second Tuesday» do not all move the same, nor does its first.
    const apart = "recurrence" in rest ? 0 : going.day(startDay) - (startDay + dayDelta);
    return events.map((e) =>
      e.id !== master.id
        ? e
        : {
            ...e,
            ...rest,
            when: newWhen
              ? shiftWhenByDays(moveSeriesWhen(e.when, occ.when, newWhen), apart)
              : e.when,
            recurrence: "recurrence" in rest ? (rest.recurrence ?? null) : going.rule,
            // The days taken out of it go with it, or they would come back.
            ...(e.exdates ? { exdates: e.exdates.map(going.day) } : {}),
            updated: ctx.now,
          },
    );
  };

  if (scope === "all" || (scope === "following" && day === startDay)) return asAll();

  if (scope === "this") {
    const cut: CalEvent = {
      ...master,
      exdates: [...(master.exdates ?? []), day],
      updated: ctx.now,
    };
    if (change.remove) return replace([cut]);
    const plain: CalEvent = {
      ...detach(occ),
      ...rest,
      when: target,
      id: ctx.newId(),
      recurrence: null,
      created: ctx.now,
      updated: ctx.now,
    };
    return replace([cut, plain]);
  }

  // following
  const before = occurrencesBefore(master, day);
  const remaining = r.count != null ? Math.max(1, r.count - before) : null;
  const head: CalEvent = {
    ...master,
    recurrence: { ...r, until: day - 1, count: null },
    updated: ctx.now,
  };
  if (change.remove) return replace([head]);
  const { seriesId: _s, occurrenceDay: _d, ...occRest } = occ;
  const tail: CalEvent = {
    ...occRest,
    ...rest,
    id: ctx.newId(),
    when: target,
    recurrence: { ...going.rule, count: remaining },
    exdates: (master.exdates ?? []).filter((d) => d >= day).map(going.day),
    created: ctx.now,
    updated: ctx.now,
  };
  return replace([head, tail]);
}

export type { CivilDay };
