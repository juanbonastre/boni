// «Hoy» (docs/design-guide.md, «El móvil»): what the calendars hold today, read as Boni Calendar reads them, the tasks of
// today that are in no calendar (tasksOutside.ts), and what was left undone before it.
import {
  type CalEvent,
  daysAround,
  dayToIso,
  expandAll,
  externalCalendarOf,
  isExternalId,
  overlapsDays,
  pad2,
  seenIn,
  todayIn,
  toLocal,
  whenStartDay,
} from "@boni/calendar";
import type { UserStore } from "@boni/store";
import { recordUserRead } from "./audit.ts";
import { type CalendarSource, doneLookOf, taskDoneField } from "./calendarStore.ts";
import { daysApart, type Left, lastDay, leftUndone, modelOf, ownEvents } from "./leftUndone.ts";
import { tasksOutside } from "./tasksOutside.ts";

/**
 * Inicio's «Hoy» on the phone (docs/design-guide.md, «El móvil»): what the owner's calendars hold today and his tasks
 * of today that are in none (D-167), read as Boni Calendar reads them (the same model: times in the device's timezone,
 * all-day items as civil days, series expanded), with what a tap needs: the record's collection and, for a task, its done box. Today's few, never a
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
  /** How it looks once done, when it is not struck through (D-173). */
  look?: "dim" | "plain";
  /**
   * Of a series kept in one record, which of its times this is and that time's last day, both YYYY-MM-DD: what a tick
   * says back, as with one left undone, for the others to stay as they are (task 325), and the day its page opens on,
   * which «Solo este evento» is for (D-143). Null for any other.
   */
  time: string | null;
  day: string | null;
  /**
   * An event of an external calendar (task 386): `id` is its own in Boni Calendar, `collection` the calendar's name, and
   * `type` empty, since it is no record of his. Only looked at.
   */
  external?: true;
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
  /** How it looks as it is ticked, when it is not struck through (D-173). */
  look?: "dim" | "plain";
}

/** At most this many of each list: Inicio shows today, not an agenda. */
const MAX = 30;

const hour = (minute: number) => `${pad2(Math.floor(minute / 60))}:${pad2(minute % 60)}`;

/** Its hour when it starts that day at one, and where it goes among the rest: what takes the whole day first. */
function startOn(e: CalEvent, day: number, tz: string): { start: string | null; at: number } {
  const local = e.when.kind === "timed" ? toLocal(e.when.start, tz) : null;
  if (local?.day !== day) return { start: null, at: -1 };
  const minute = Math.floor(local.minute);
  return { start: hour(minute), at: minute };
}

/** When it is asked, and where: the zone says which day it is. */
interface When {
  tz: string;
  now: number;
  /** The events at the time of the outside ones they are linked to (`ExternalItems.linked`). */
  linked?: (own: CalEvent[]) => CalEvent[];
}

/** The account's external calendars as «Hoy» shows them, for an app that knows how to (`can=external`). */
export interface TodayExternal {
  calendars: readonly { id: string; name: string }[];
  /** The user's own events and theirs, each thing once (`ExternalItems.merged`), and those there is no copy of. */
  merged: (own: readonly CalEvent[]) => {
    events: readonly CalEvent[];
    missing: readonly { name: string }[];
  };
}

/** The user's own events as the calendar has them now, and the tasks that are in none (an account may have no calendar). */
async function eventsNow(
  store: UserStore,
  calendar: Pick<CalendarSource, "snapshot"> | null,
  opts: When,
) {
  const snap = (await calendar?.snapshot()) ?? { collections: [], views: [], rows: [] };
  const outside = tasksOutside(store, snap.rows);
  const model = modelOf(
    {
      collections: [...snap.collections, ...outside.collections],
      views: [...snap.views, ...outside.views],
    },
    opts.tz,
  );
  const tasks = ownEvents(model, outside.rows).filter((e) => e.isTask);
  const own = [...ownEvents(model, snap.rows), ...tasks];
  return { model, events: opts.linked?.(own) ?? own };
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
    const look = doneLookOf(store.schema(), def.id);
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
      ...(look ? { look } : {}),
    });
  }
  return { items, total: past.length - missed };
}

/** The same list alone, for its notice of each day (leftNotice.ts, task 331). */
export async function leftOf(
  store: UserStore,
  calendar: Pick<CalendarSource, "snapshot"> | null,
  opts: When,
): Promise<{ items: LeftItem[]; total: number }> {
  const day = todayIn(opts.tz, opts.now);
  const { model, events } = await eventsNow(store, calendar, opts);
  return leftList(store, leftUndone(events, model, day, opts.tz), opts.tz);
}

export async function todayOf(
  store: UserStore,
  calendar: Pick<CalendarSource, "snapshot"> | null,
  opts: When & { device: string; external?: TodayExternal },
): Promise<{
  day: string;
  items: TodayItem[];
  total: number;
  /**
   * With external calendars, those whose events are not here, by name: the server has no copy of them yet, and one is
   * on its way. Without any, it is not said.
   */
  missing?: string[];
  left: { items: LeftItem[]; total: number };
}> {
  const day = todayIn(opts.tz, opts.now);
  const { external } = opts;
  const now = await eventsNow(store, calendar, external ? { tz: opts.tz, now: opts.now } : opts);
  const { model } = now;
  const all = external?.merged(now.events);
  const events = all ? all.events.filter((e) => !isExternalId(e.id)) : now.events;
  const names = new Map(external?.calendars.map((c) => [c.id, c.name]));
  const types = store.schema().types;
  const items: (TodayItem & { at: number })[] = [];
  for (const e of expandAll(all?.events ?? events, ...daysAround(day, day))) {
    if (!overlapsDays(e, day, day, opts.tz)) continue;
    const id = e.seriesId ?? e.id;
    if (isExternalId(id)) {
      items.push({
        ...{ id: e.id, type: "", external: true },
        collection: names.get(externalCalendarOf(id) ?? "") ?? "",
        title: e.title,
        ...startOn(e, day, opts.tz),
        ...{ task: false, done: false, doneField: null, time: null, day: null },
      });
      continue;
    }
    const s = store.get(id);
    const def = s && s.entity.deleted === undefined ? types[s.entity.type] : undefined;
    if (!s || !def) continue;
    const time = e.occurrenceDay ?? null;
    // In a calendar that keeps no days taken out, one time of it alone cannot be ticked.
    const box =
      e.isTask && (time === null || daysApart(model, e)) ? taskDoneField(store, def.id) : null;
    const look = box && doneLookOf(store.schema(), def.id);
    items.push({
      id,
      type: def.id,
      collection: def.name,
      title: e.title,
      ...startOn(e, day, opts.tz),
      task: e.isTask,
      done: e.done,
      doneField: box?.id ?? null,
      ...(look ? { look } : {}),
      time: time === null ? null : dayToIso(time),
      day: time === null ? null : dayToIso(lastDay(e, opts.tz)),
    });
  }
  // All day first, then by the hour; what is done after what is not.
  items.sort((a, b) => Number(a.done) - Number(b.done) || a.at - b.at);
  const kept = items.slice(0, MAX);
  const left = leftList(store, leftUndone(events, model, day, opts.tz), opts.tz);
  const byType = new Map<string, Pick<TodayItem, "id" | "type" | "doneField">[]>();
  for (const it of [...kept.filter((x) => !x.external), ...left.items])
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
    ...(all && external?.calendars.length ? { missing: all.missing.map((c) => c.name) } : {}),
    left,
  };
}
