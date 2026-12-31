/**
 * A repeated event changed or deleted where it is a record and not an event: Boni's rows. The same scopes and the same
 * code as the calendar's (`editSeries`, `editOccurrence`), over the records as they are kept, by the ids of their
 * fields; what comes out is what to write in each record. The server does it with the account's records, and a device
 * without network with those of its copy (task 390, D-143).
 */

import { parseRule } from "./codec.ts";
import { type Collection, makeModel, type Row, type WhenMapping } from "./collections.ts";
import type { CalEvent, PropValue, When } from "./model.ts";
import { eventToRow, rowToEvent } from "./projection.ts";
import { occurrenceDays, occurrenceId, occurrencesBefore } from "./recurrence.ts";
import {
  type EditContext,
  type EventChange,
  editOccurrence,
  moveSeriesWhen,
  type Scope,
} from "./recurrenceEdit.ts";
import { turnedBy } from "./seen.ts";
import { editSeries } from "./series.ts";
import { shiftWhenByDays, whenStartDay } from "./shift.ts";
import type { CivilDay } from "./time.ts";

/** Where a collection's records keep when they are and how they repeat: the ids of its fields. */
export interface Repeats {
  when: WhenMapping;
  /** The zone of the hours of a record that says none. */
  tz: string;
  /** One record per day: the name they share, and their rule. */
  series?: { id: string; rule: string };
  /** One record for all of them: its rule, and the days taken out of it. */
  master?: { rule: string; out: string };
  /** What is of each event alone: its box, the outside event it goes with. */
  alone?: string[];
}

type Values = Readonly<Record<string, unknown>>;
export interface SeriesRecord {
  id: string;
  /** Its collection. */
  type: string;
  values: Values;
}

/** How a record repeats: one of several (`records`), itself all of them (`rule`), or not at all. */
export function repeatsAs(r: Repeats | undefined, values: Values): "records" | "rule" | null {
  if (r?.series && String(values[r.series.id] ?? "").trim()) return "records";
  return r?.master && parseRule(values[r.master.rule] as PropValue) ? "rule" : null;
}

/** Whether a change of these fields is a change of the event, which its series may share. */
export function sharedChange(r: Repeats, fields: readonly string[]): boolean {
  const own = [r.series?.id, r.series?.rule, r.master?.rule, r.master?.out, ...(r.alone ?? [])];
  return fields.some((f) => !own.includes(f));
}
const whenFields = ({ kind: _, ...fields }: WhenMapping): string[] => Object.values(fields);

export interface SeriesAsk {
  /** `day`: of one record for all of them, which of its days was in sight; without it, its first. */
  of: readonly { id: string; day?: CivilDay }[];
  scope: Scope;
  /** What was written in it, one alone; without this, they are deleted. */
  values?: Values;
}
export interface SeriesDone {
  gone: string[];
  set: { id: string; values: Record<string, PropValue> }[];
  /** A copy of the record `from`, with these values over its own: a day set apart, or the ones that follow it. */
  made: { id: string; from: string; values: Record<string, PropValue> }[];
}

const TITLE = "$title";
/** What an event is called while it is worked out which ones a change reaches. */
const REACHED = "$reached";
const isSet = (v: unknown) => v !== null && v !== undefined && v !== "";
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The first day of a series from `from` on that was not taken out; null when it has none left. */
export function nextDay(e: CalEvent, from: CivilDay): CivilDay | null {
  for (const far of [400, 4000, 40_000]) {
    const day = occurrenceDays(e, from, from + far).find((d) => d >= from);
    if (day !== undefined) return day;
  }
  return null;
}

/** So many days are looked at to know that a series begun later goes on along the same ones. */
const LOOKED = 3000;
/**
 * A series whose first day was taken out begins at the next one: its record says the day it begins, and nobody looks at
 * a day that is not there. Where its days are counted from the first (each month on its 31st), it stays as it was. Null
 * when no day is left.
 */
function fromItsFirst(e: CalEvent): CalEvent | null {
  const start = whenStartDay(e.when);
  if (!e.recurrence || !e.exdates?.includes(start)) return e;
  const day = nextDay(e, start);
  if (day === null) return null;
  const { count } = e.recurrence;
  const later: CalEvent = {
    ...e,
    when: shiftWhenByDays(e.when, day - start),
    recurrence: {
      ...e.recurrence,
      ...(count != null ? { count: count - occurrencesBefore(e, day) } : {}),
    },
    exdates: e.exdates.filter((d) => d > day),
  };
  const days = (x: CalEvent) => occurrenceDays(x, day, day + LOOKED);
  return same(days(later), days(e)) ? later : e;
}

const modelOf = (kinds: Readonly<Record<string, Repeats>>) =>
  makeModel(
    Object.keys(kinds).map((id): Collection => ({ id, name: "", columns: [] })),
    Object.entries(kinds).map(([id, k]) => ({
      id,
      collectionId: id,
      accountId: "",
      color: "",
      visible: true,
      tz: k.tz,
      mapping: {
        title: TITLE,
        when: k.when,
        ...(k.series ? { series: k.series } : {}),
        ...(k.master ? { recurrence: k.master.rule, exdates: k.master.out } : {}),
      },
    })),
  );
const rowOf = (r: SeriesRecord, values: Values = r.values): Row => ({
  id: r.id,
  collectionId: r.type,
  values: { ...values, [TITLE]: "" } as Row["values"],
  created: 0,
  updated: 0,
});

/** The day a record is on; of one that is a whole series, the first it has. Null when it is on none. */
export function recordDay(r: Repeats, values: Values): CivilDay | null {
  const type = "it";
  const e = rowToEvent(modelOf({ [type]: r }), rowOf({ id: type, type, values }));
  return e && (e.recurrence ? nextDay(e, whenStartDay(e.when)) : whenStartDay(e.when));
}

/**
 * What a change or a deletion with a scope writes in these records, of `rows`: all those of the collections in `kinds`.
 * `tz`: the zone the hours were in sight in.
 */
export function changeRecords(
  kinds: Readonly<Record<string, Repeats>>,
  rows: readonly SeriesRecord[],
  ask: SeriesAsk,
  ctx: EditContext & { today: CivilDay; tz: string },
): SeriesDone {
  const asked = new Set(ask.of.map((x) => x.id));
  const nameOf = (r: SeriesRecord) => {
    const field = kinds[r.type]?.series?.id;
    return field ? String(r.values[field] ?? "").trim() : "";
  };
  const names = new Set(rows.flatMap((r) => (asked.has(r.id) && nameOf(r) ? [nameOf(r)] : [])));
  const used = rows.filter((r) => asked.has(r.id) || names.has(nameOf(r)));
  const model = modelOf(kinds);
  const byId = new Map(used.map((r) => [r.id, r]));
  const before = new Map(
    used.flatMap((r) => {
      const e = kinds[r.type] && rowToEvent(model, rowOf(r));
      return e ? [[r.id, e] as const] : [];
    }),
  );
  const plain: string[] = [];
  const from = new Map<string, string>();
  const { values: typed } = ask;
  /**
   * The columns of `row`'s collection that say when it is, of those written. Its zone alone moves nothing: it is written
   * in each as it is, and their hours stay.
   */
  const moved = (type: string): string[] => {
    const when = kinds[type]?.when;
    const its = when && typed ? whenFields(when).filter((f) => f in typed) : [];
    return its.every((f) => f === when?.timezone) ? [] : its;
  };
  /** Of the events something was written in, the columns that say when they are: no other takes them as written. */
  const own = new Set(rows.flatMap((r) => (asked.has(r.id) ? moved(r.type) : [])));
  let events = [...before.values()];
  for (const { id, day } of ask.of) {
    const row = byId.get(id);
    if (!row) continue;
    const kind = kinds[row.type];
    if (!before.has(id) || !kind || !repeatsAs(kind, row.values)) {
      plain.push(id);
      continue;
    }
    const e = events.find((x) => x.id === id);
    // Gone already with another of its series.
    if (!e) continue;
    const { values } = ask;
    const change: EventChange = values ? { patch: { title: REACHED } } : { remove: true };
    const start = whenStartDay(e.when);
    const its = e.recurrence ? (day ?? nextDay(e, start)) : null;
    // That day was taken out of it meanwhile, or none is left: nothing of it is on the screen any more.
    if (e.recurrence && (its === null || !occurrenceDays(e, its, its).includes(its))) continue;
    if (values && moved(row.type).length) {
      const into = rowToEvent(model, rowOf(row, { ...row.values, ...values }));
      const to = into?.when;
      if (to && !same(to, e.when)) {
        const one = its === null ? e.when : shiftWhenByDays(e.when, its - start);
        const when = same(one, e.when) ? to : moveSeriesWhen(one, e.when, to);
        change.patch = { ...change.patch, when };
        // Written with its hours, its zone goes with them: theirs are that place's (D-141).
        const zone = kind.when.timezone;
        if (zone && zone in values) change.patch.zone = into.zone ?? null;
        change.turned = kind.when.kind === "range" ? turnedBy(one, when, ctx.tz) : 0;
      }
    }
    const had = new Set(events.map((x) => x.id));
    events =
      its === null
        ? editSeries(events, id, ask.scope, change, { ...ctx, home: kind.tz })
        : editOccurrence(events, occurrenceId(id, its), ask.scope, change, ctx);
    for (const x of events) if (!had.has(x.id)) from.set(x.id, id);
    if (its !== null) events = events.flatMap((x) => (x.id === id ? (fromItsFirst(x) ?? []) : [x]));
  }

  /** What `now` writes that is not what `row`, being `was`, says. */
  const written = (row: SeriesRecord, was: CalEvent, now: CalEvent) => {
    const { when } = kinds[row.type] as Repeats;
    const [a, b] = [was, now].map((e) => eventToRow(model, rowOf(row), e).values);
    const out: Record<string, PropValue> = {};
    for (const f of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]))
      if (f !== TITLE && !same(a?.[f], b?.[f])) out[f] = b?.[f] ?? null;
    if (now.title !== REACHED || !ask.values) return out;
    const { values } = ask;
    const here = moved(row.type);
    for (const [f, v] of Object.entries(values))
      if (!own.has(f)) out[f] = v as PropValue;
      // Said or emptied in one, it is in the others, each with its own: never that one's day or hour (D-143).
      else if (here.includes(f) && !same(row.values[f], isSet(v) ? b?.[f] : null))
        out[f] = isSet(v) ? (b?.[f] ?? null) : null;
    // One that says no end goes on saying none.
    const end = when.kind === "split" ? when.endTime : when.end;
    if (end && !isSet(row.values[end]) && !isSet(values[end])) delete out[end];
    // The one it was written in has it as it was written.
    if (asked.has(now.id)) {
      const to = rowToEvent(model, rowOf(row, { ...row.values, ...values }))?.when;
      if (same(to, now.when) || !to) {
        for (const f of whenFields(when)) delete out[f];
        for (const f of whenFields(when)) if (f in values) out[f] = values[f] as PropValue;
      }
    }
    return out;
  };
  const now = new Map(events.map((e) => [e.id, e]));
  const { values } = ask;
  const done: SeriesDone = {
    gone: [...(values ? [] : plain), ...[...before.keys()].filter((id) => !now.has(id))],
    set: values
      ? plain.map((id) => ({ id, values: { ...values } as Record<string, PropValue> }))
      : [],
    made: [],
  };
  for (const e of events) {
    const was = before.get(e.id);
    if (was === e) continue;
    const row = byId.get(was ? e.id : (from.get(e.id) ?? ""));
    const old = was ?? (row && before.get(row.id));
    if (!row || !old) continue;
    const out = written(row, old, e);
    if (!was) done.made.push({ id: e.id, from: row.id, values: out });
    else if (Object.keys(out).length) done.set.push({ id: e.id, values: out });
  }
  return done;
}

/** A collection's columns, as far as a value of another's may go in them. */
export interface Columns {
  id: string;
  titleField: string;
  fields: readonly {
    id: string;
    type: string;
    options?: readonly { id: string }[] | undefined;
    relation?: { target: string } | undefined;
  }[];
}
/** Of what a series' event of the collection `to` is left with, written in one of `from`: what `to` has a place for. */
export function inColumns<V>(
  from: Columns | undefined,
  to: Columns | undefined,
  values: Readonly<Record<string, V>>,
): Record<string, V> {
  if (!from || !to || from.id === to.id) return { ...values };
  const out: Record<string, V> = {};
  for (const [f, v] of Object.entries(values)) {
    const name = f === from.titleField ? to.titleField : f;
    const [a, b] = [from.fields.find((x) => x.id === f), to.fields.find((x) => x.id === name)];
    if (!b || (a && (a.type !== b.type || a.relation?.target !== b.relation?.target))) continue;
    const options = b.options?.map((o) => o.id);
    const has = (x: unknown) => !options || !isSet(x) || options.includes(String(x));
    if ((Array.isArray(v) ? v : [v]).every(has)) out[name] = v;
  }
  return out;
}
