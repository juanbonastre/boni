/**
 * What was left undone, for «Hoy» (task 323): the tasks whose day passed with their box unticked, in a calendar or in none
 * (D-167), and what one press does to one of them, ticking it or putting it on today.
 */
import { randomUUID } from "node:crypto";
import {
  byMonth,
  type CalEvent,
  type CivilDay,
  type CollectionSnapshot,
  dayToIso,
  editOccurrence,
  eventToRow,
  isMonthDay,
  isoToDay,
  isProposalId,
  type Model,
  makeModel,
  makeOccurrence,
  occurrenceDays,
  type Row,
  type RowChange,
  rowToEvent,
  seenIn,
  shiftWhenByDays,
  todayIn,
  weekday,
  whenEndDay,
  whenStartDay,
} from "@boni/calendar";
import type { UserStore } from "@boni/store";
import type { CalendarSource } from "./calendarStore.ts";
import { tasksOutside, writeOutside } from "./tasksOutside.ts";

/** A task whose day passed: the event (of a series kept in one record, that day's) and its last day where he is. */
export interface Left {
  ev: CalEvent;
  day: CivilDay;
}

/** The user's own events, and by their id, as the calendar keeps them; `linked`: at the time of the outside ones. */
export function ownEvents(
  model: Model,
  rows: readonly Row[],
  linked?: (own: CalEvent[]) => CalEvent[],
): CalEvent[] {
  const own: CalEvent[] = [];
  for (const row of rows) {
    if (isProposalId(row.id)) continue;
    const ev = rowToEvent(model, row);
    if (ev) own.push(ev);
  }
  return linked?.(own) ?? own;
}
export const modelOf = (
  snap: Pick<CollectionSnapshot, "collections" | "views">,
  tz: string,
): Model => makeModel(snap.collections, snap.views, { defaultTz: tz });

export const lastDay = (ev: CalEvent, tz: string): CivilDay => whenEndDay(seenIn(ev, tz).when);

/** Whether a rule puts an event on `day`: one of a series moved on its own is on no day of its rule. */
const onItsRule = (ev: CalEvent, day: CivilDay): boolean => {
  const rule = ev.series?.rule;
  if (!rule) return false;
  if (byMonth(rule)) return isMonthDay(rule, day);
  return !rule.byWeekday?.length || rule.byWeekday.includes(weekday(day));
};

/** What is there of a series kept as records: its last one that passed, its first one, and the day the last begins. */
interface Kept {
  past: Left | null;
  first: CalEvent;
  end: CivilDay;
}

/**
 * Whether a later time of a series kept as records has passed too and is not there: it was moved to another day or
 * deleted, so this one, older, is not brought up in its place. Its days are counted from its first (a month without a
 * 31st changes nothing), and one put by hand on a day that is none of them has no later time to look for.
 */
function dealtSince({ ev }: Left, { first, end }: Kept, today: CivilDay): boolean {
  const rule = ev.series?.rule;
  const start = whenStartDay(ev.when);
  if (!rule || !onItsRule(ev, start)) return false;
  const span = whenEndDay(ev.when) - start;
  const { count, ...pattern } = rule;
  const master = { ...first, recurrence: pattern, exdates: undefined, series: undefined };
  const days = occurrenceDays(master, start, today - 1 - span);
  // One that ends after some times may have ended with the last there is: only a gap before it is a time dealt with.
  return days.includes(start) && days.some((d) => d > start && (count == null || d < end));
}

/** Whether one day of a series kept in one record can be dealt with alone: its calendar keeps the days taken out. */
export const daysApart = (model: Model, ev: CalEvent): boolean =>
  !!model.views.get(ev.calendarId)?.mapping.exdates;

/** Of a series kept in one record, its last time that passed; null when that one was taken out of it. */
function lastTime(master: CalEvent, today: CivilDay, tz: string): Left | null {
  const whole = { ...master, exdates: undefined };
  const out = new Set(master.exdates);
  // Near today first: only one that ended long ago, or comes every few years, has its days walked from the first.
  for (const from of [today - 40, today - 800, Number.NEGATIVE_INFINITY]) {
    for (const d of occurrenceDays(whole, from, today).reverse()) {
      const ev = makeOccurrence(master, d);
      const day = lastDay(ev, tz);
      if (day < today) return out.has(d) ? null : { ev, day };
    }
  }
  return null;
}

/**
 * The tasks whose day is before `today` where he is and whose box is unticked, the latest first. Of one that repeats, only
 * its last time counts: done, moved or deleted, the ones before it are not brought up.
 */
export function leftUndone(
  events: readonly CalEvent[],
  model: Model,
  today: CivilDay,
  tz: string,
): Left[] {
  const out: Left[] = [];
  const series = new Map<string, Kept>();
  for (const ev of events) {
    if (!ev.isTask || (ev.done && !ev.series)) continue;
    if (ev.recurrence) {
      const last = daysApart(model, ev) ? lastTime(ev, today, tz) : null;
      if (last) out.push(last);
      continue;
    }
    const day = lastDay(ev, tz);
    if (!ev.series) {
      if (day < today) out.push({ ev, day });
      continue;
    }
    const start = whenStartDay(ev.when);
    const kept = series.get(ev.series.id) ?? { past: null, first: ev, end: start };
    series.set(ev.series.id, kept);
    if (start < whenStartDay(kept.first.when)) kept.first = ev;
    if (start > kept.end) kept.end = start;
    const { past } = kept;
    if (day < today && (!past || day > past.day || (day === past.day && past.ev.done)))
      kept.past = { ev, day };
  }
  for (const kept of series.values()) {
    const { past } = kept;
    if (past && !past.ev.done && !dealtSince(past, kept, today)) out.push(past);
  }
  const at = (x: Left) => (x.ev.when.kind === "timed" ? x.ev.when.start : 0);
  return out.sort((a, b) => b.day - a.day || at(b) - at(a));
}

/** What the app asks of one of them: which (its record, its day and, of a series in one record, which time) and what. */
interface Ask {
  id: string;
  day: string;
  time: string | null;
  to: "done" | "today";
}
function askOf(body: unknown): Ask | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.id !== "string" || typeof b.day !== "string") return null;
  if (isoToDay(b.day) === null || (b.to !== "done" && b.to !== "today")) return null;
  const time = b.time ?? null;
  if (time !== null && (typeof time !== "string" || isoToDay(time) === null)) return null;
  return { id: b.id, day: b.day, time, to: b.to };
}

export type LeftDone = { undo: number[] } | { error: "bad-request" | "changed" | "read-only" };

/** The row with what changed in the event (or of a day of it set apart, with its id), and nothing else of it written again. */
function changedRow(model: Model, row: Row, was: CalEvent, now: CalEvent): Row {
  const [a, b] = [eventToRow(model, row, was).values, eventToRow(model, row, now).values];
  const values = { ...row.values };
  for (const [k, v] of Object.entries(b))
    if (JSON.stringify(a[k]) !== JSON.stringify(v)) values[k] = v;
  return { ...row, id: now.id, values };
}

/**
 * Ticks one of them, or puts it on today at the hour it had, as Boni Calendar does with that event alone: the rest of its
 * series stays. `undo`: the changes it made, for «Deshacer». «changed»: it is not as he saw it any more.
 */
export async function changeLeft(
  store: UserStore,
  calendar: Pick<CalendarSource, "snapshot" | "apply" | "writable"> | null,
  body: unknown,
  o: { tz: string; now: number; device: string; linked?: (own: CalEvent[]) => CalEvent[] },
): Promise<LeftDone> {
  const ask = askOf(body);
  if (!ask) return { error: "bad-request" };
  const snap = await calendar?.snapshot();
  // In no calendar, it is written in its collection as its table does (tasksOutside.ts).
  const outside = snap?.rows.some((r) => r.id === ask.id) ? null : tasksOutside(store, snap?.rows);
  const from = outside ?? snap;
  const row = from?.rows.find((r) => r.id === ask.id);
  if (!from || !row) return { error: "changed" };
  if (!outside && !calendar?.writable) return { error: "read-only" };
  const model = modelOf(from, o.tz);
  const kept = rowToEvent(model, row);
  const shown = kept && (o.linked?.([kept]).find((e) => e.id === kept.id) ?? kept);
  const time = ask.time === null ? null : (isoToDay(ask.time) as CivilDay);
  if (!kept || !shown?.isTask || shown.done) return { error: "changed" };
  // The time he saw of a series kept in one record: still one of its days.
  if (!!kept.recurrence !== (time !== null)) return { error: "changed" };
  if (time !== null && !(daysApart(model, kept) && occurrenceDays(kept, time, time).includes(time)))
    return { error: "changed" };
  const one = time === null ? shown : makeOccurrence(shown, time);
  if (dayToIso(lastDay(one, o.tz)) !== ask.day) return { error: "changed" };
  // At an outside event's time: that calendar says when it is.
  if (ask.to === "today" && shown.linked) return { error: "changed" };
  const by = todayIn(o.tz, o.now) - whenStartDay(seenIn(one, o.tz).when);
  const patch: Partial<CalEvent> =
    ask.to === "done" ? { done: true } : { when: shiftWhenByDays(one.when, by) };
  const ctx = { newId: () => `left-${randomUUID()}`, now: o.now };
  const edited = editOccurrence([kept], one.id, "this", { patch }, ctx);
  const since = store.version();
  if (outside)
    writeOutside(
      store,
      row,
      edited.map((e) => changedRow(model, row, kept, e)),
      o.device,
    );
  else {
    const changes = edited.map(
      (e): RowChange => ({
        op: "upsert",
        row: e.id === kept.id ? changedRow(model, row, kept, e) : eventToRow(model, null, e),
      }),
    );
    const r = await calendar?.apply(snap?.version ?? 0, changes, `today:${o.device}`, o.device);
    if (!r?.ok) return { error: "changed" };
  }
  const undo = Array.from({ length: store.version() - since }, (_, i) => since + 1 + i);
  return undo.length ? { undo } : { error: "changed" };
}
