// «Hoy» (docs/design-guide.md, «El móvil»): what the calendars hold today, read as Boni Calendar reads them, and what was
// left undone before it.
import {
  type CalEvent,
  daysAround,
  dayToIso,
  expandAll,
  overlapsDays,
  pad2,
  seenIn,
  todayIn,
  toLocal,
  whenStartDay,
} from "@boni/calendar";
import type { UserStore } from "@boni/store";
import { recordUserRead } from "./audit.ts";
import { type CalendarSource, taskDoneField } from "./calendarStore.ts";
import { daysApart, type Left, lastDay, leftUndone, modelOf, ownEvents } from "./leftUndone.ts";

/**
 * Inicio's «Hoy» on the phone (docs/design-guide.md, «El móvil»): what the owner's calendars hold today, read as Boni
 * Calendar reads them (the same model: times in the device's timezone, all-day items as civil days, series
 * expanded), with what a tap needs: the record's collection and, for a task, its done box. Today's few, never a
 * whole collection; what is shown is recorded as read, like any list of rows.
 */
export interface TodayItem {
  /** The record (a series' own record for each of its days). */
  id: string;
  type: string;
  /** The collection's name. */
  collection: string;
  title: string;
  /** "HH:MM" when it starts today at a time; null for all day (or one that began before today). */
  start: string | null;
  task: boolean;
  done: boolean;
  /** The checkbox that marks it done (a task's), by its id. */
  doneField: string | null;
  /**
   * Of a series kept in one record, which of its times this is and that time's last day, both YYYY-MM-DD: what a tick
   * says back, as with one left undone, for the others to stay as they are (task 325). Null for any other.
   */
  time: string | null;
  day: string | null;
}

/** A task whose day passed with its box unticked (task 323; leftUndone.ts). */
export interface LeftItem {
  id: string;
  type: string;
  collection: string;
  title: string;
  /** Its day where the device is, YYYY-MM-DD: the last one, if it had several. */
  day: string;
  /** "HH:MM" when it started that day at a time; null for all day. */
  start: string | null;
  /** Of a series kept in one record, which of its times: what a tick or «Pasar a hoy» says back. */
  time: string | null;
  /** Whether it can be put on today: not one at the time of an outside event, which that calendar rules. */
  moves: boolean;
  /** The checkbox that marks it done, by its id: what a tick made with no connection writes when there is one. */
  doneField: string;
}

/** At most this many of each list: Inicio shows today, not an agenda. */
const MAX = 30;

const hour = (minute: number) => `${pad2(Math.floor(minute / 60))}:${pad2(minute % 60)}`;

/** When it is asked, and where: the zone says which day it is. */
interface When {
  tz: string;
  now: number;
  /** The events at the time of the outside ones they are linked to (`ExternalItems.linked`). */
  linked?: (own: CalEvent[]) => CalEvent[];
}

/** The day it is there, and the user's own events as the calendar has them now. */
async function eventsNow(calendar: Pick<CalendarSource, "snapshot">, opts: When) {
  const snap = await calendar.snapshot();
  const model = modelOf(snap, opts.tz);
  return { model, events: ownEvents(model, snap.rows, opts.linked) };
}

/** What was left undone as «Hoy» lists it, the first ones, and how many there are in all. */
function leftList(
  store: UserStore,
  past: readonly Left[],
  tz: string,
): { items: LeftItem[]; total: number } {
  const types = store.schema().types;
  const items: LeftItem[] = [];
  let missed = 0;
  for (const { ev, day: last } of past.slice(0, MAX)) {
    const id = ev.seriesId ?? ev.id;
    const def = types[store.get(id)?.entity.type ?? ""];
    const box = def && taskDoneField(store, def.id);
    if (!def || !box) {
      missed++;
      continue;
    }
    const { when } = seenIn(ev, tz);
    const timed = when.kind === "timed" && whenStartDay(when) === last;
    items.push({
      id,
      type: def.id,
      collection: def.name,
      title: ev.title,
      day: dayToIso(last),
      start: timed ? hour(Math.floor(toLocal(when.start, tz).minute)) : null,
      time: ev.occurrenceDay === undefined ? null : dayToIso(ev.occurrenceDay),
      moves: !ev.linked,
      doneField: box.id,
    });
  }
  return { items, total: past.length - missed };
}

/** The same list alone, for its notice of each day (leftNotice.ts, task 331). */
export async function leftOf(
  store: UserStore,
  calendar: Pick<CalendarSource, "snapshot">,
  opts: When,
): Promise<{ items: LeftItem[]; total: number }> {
  const day = todayIn(opts.tz, opts.now);
  const { model, events } = await eventsNow(calendar, opts);
  return leftList(store, leftUndone(events, model, day, opts.tz), opts.tz);
}

export async function todayOf(
  store: UserStore,
  calendar: Pick<CalendarSource, "snapshot">,
  opts: When & { device: string },
): Promise<{
  day: string;
  items: TodayItem[];
  total: number;
  left: { items: LeftItem[]; total: number };
}> {
  const day = todayIn(opts.tz, opts.now);
  const { model, events } = await eventsNow(calendar, opts);
  const types = store.schema().types;
  const items: (TodayItem & { at: number })[] = [];
  for (const e of expandAll(events, ...daysAround(day, day))) {
    if (!overlapsDays(e, day, day, opts.tz)) continue;
    const id = e.seriesId ?? e.id;
    const s = store.get(id);
    const def = s && s.entity.deleted === undefined ? types[s.entity.type] : undefined;
    if (!s || !def) continue;
    const local = e.when.kind === "timed" ? toLocal(e.when.start, opts.tz) : null;
    const timed = local !== null && local.day === day;
    const minute = local ? Math.floor(local.minute) : 0;
    const time = e.isTask ? (e.occurrenceDay ?? null) : null;
    // In a calendar that keeps no days taken out, one time of it alone cannot be ticked.
    const box =
      e.isTask && (time === null || daysApart(model, e)) ? taskDoneField(store, def.id) : null;
    items.push({
      id,
      type: def.id,
      collection: def.name,
      title: e.title,
      start: timed ? hour(minute) : null,
      task: e.isTask,
      done: e.done,
      doneField: box?.id ?? null,
      time: time === null ? null : dayToIso(time),
      day: time === null ? null : dayToIso(lastDay(e, opts.tz)),
      at: timed ? minute : -1,
    });
  }
  // All day first, then by the hour; what is done after what is not.
  items.sort((a, b) => Number(a.done) - Number(b.done) || a.at - b.at);
  const kept = items.slice(0, MAX);
  const left = leftList(store, leftUndone(events, model, day, opts.tz), opts.tz);
  const byType = new Map<string, Pick<TodayItem, "id" | "type" | "doneField">[]>();
  for (const it of [...kept, ...left.items])
    byType.set(it.type, [...(byType.get(it.type) ?? []), it]);
  for (const [type, list] of byType) {
    const def = types[type];
    if (!def) continue;
    recordUserRead(
      store,
      opts.device,
      "data.rows",
      type,
      list.map((x) => x.id),
      false,
      opts.now,
      [def.titleField, ...list.flatMap((x) => (x.doneField ? [x.doneField] : []))],
    );
  }
  // How many there are, for the list to say so when some are left out.
  return {
    day: dayToIso(day),
    items: kept.map(({ at: _, ...it }) => it),
    total: items.length,
    left,
  };
}
