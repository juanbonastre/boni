/**
 * «Todo lo fechable entre A y B» (docs/datos.md DT-27): the records with a day, whatever their collection, as a calendar
 * would place them (repeated ones on each of their days), for the answer that puts them beside what Boni records. Who
 * asks says which collections he may read: nothing here decides it.
 */
import {
  type CalEvent,
  type CivilDay,
  daysAround,
  dayToIso,
  expandAll,
  fromLocal,
  isoToDay,
  isProposalId,
  isZone,
  makeModel,
  overlapsDays,
  readWhen,
  rowToEvent,
  toLocal,
  type When,
} from "@boni/calendar";
import {
  branch,
  interfacesOf,
  type Roles,
  rolesOf,
  type Schema,
  type TypeDef,
} from "@boni/entities";
import type { StoredEntity, UserStore } from "@boni/store";
import { fieldNamed } from "../byName.ts";
import {
  type CalendarSource,
  calendarDefs,
  isEmptyValue,
  matches,
  storedCalendarDefs,
  type Where,
} from "../calendarStore.ts";

export interface Dated {
  id: string;
  /** «2026-11-03T17:10», or a day alone; in the zone asked for. */
  start: string;
  end: string | null;
  /** The event itself, when one of his calendars placed it: what «when is he free» counts by (`freeSeen`). */
  event?: CalEvent;
}

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(Math.floor(minute % 60)).padStart(2, "0")}`;
/** An instant as its day and time in a zone. */
export function localText(at: number, tz: string): string {
  const { day, minute } = toLocal(at, tz);
  return `${dayToIso(day)}T${clock(minute)}`;
}

/** What the calendars hold on the days `[from, to]`. */
export async function calendarDated(
  calendar: Pick<CalendarSource, "snapshot">,
  from: number,
  to: number,
  tz: string,
): Promise<Dated[]> {
  const snap = await calendar.snapshot();
  const model = makeModel(snap.collections, snap.views, { defaultTz: tz });
  const events = snap.rows.flatMap((r): CalEvent[] => {
    const e = isProposalId(r.id) ? null : rowToEvent(model, r);
    return e ? [e] : [];
  });
  return expandAll(events, ...daysAround(from, to)).flatMap((e): Dated[] => {
    if (!overlapsDays(e, from, to, tz)) return [];
    const id = e.seriesId ?? e.id;
    const w = e.when;
    if (w.kind === "allday")
      return [
        {
          id,
          start: dayToIso(w.startDay),
          end: w.endDay > w.startDay ? dayToIso(w.endDay) : null,
          event: e,
        },
      ];
    return [{ id, start: localText(w.start, tz), end: localText(w.end, tz), event: e }];
  });
}

/** A calendar's definition, as kept (`split`) or as it is shown (`path`: one of those a split makes). */
type Def = { type: string; where?: Where; split?: unknown; path?: unknown };
/** The collections a calendar takes its records from: one with no condition holds its own alone, not those inside it. */
export const heldBy = (schema: Schema, p: Def): readonly string[] =>
  p.where || p.split ? branch(schema, p.type) : [p.type];

/** Who asks, as what is told of a calendar goes by: the columns they have, and whether any record is hidden from them. */
export interface Asker {
  schema: Schema;
  hidden: boolean;
}
export const askerOf = (o: DatedAsk): Asker => ({
  schema: o.store.schema(),
  hidden: o.base.access
    .parts()
    .some((p) => !!p.filter && p.level === "none" && !!o.as?.includes(p.actor)),
});
/**
 * Whether a calendar holds a record, by what who asks reads of it alone (`e` is as they have it); null when that does
 * not say: the field its condition goes by is kept from them, or is a link that may name a record that is (D-100). One of
 * the parts of a split one holds it all the same: it is in one of them.
 */
export function holds(who: Asker, p: Def, e: StoredEntity["entity"]): boolean | null {
  if (!heldBy(who.schema, p).includes(e.type)) return false;
  if (p.split || !p.where) return true;
  const says = [p.where, ...(p.where.also ?? [])].map((w) =>
    unsaid(who, w.field, e) ? null : matches(e, w),
  );
  return says.includes(false) ? false : says.includes(null) ? (p.path ? true : null) : true;
}
/** Whether what a field of a record holds is not to be known: it is kept, or it says no link, as one to a kept record. */
export const unsaid = (who: Asker, field: string, e: StoredEntity["entity"]): boolean => {
  const f = who.schema.types[e.type]?.fields.find((x) => x.id === field);
  return !f || (who.hidden && f.type === "relation" && isEmptyValue(e.values[f.id]));
};

/** What a calendar says of when its records are that no role does: their own zone, a whole day, and the calendar's zone. */
export interface WhenBeside {
  timezone?: string;
  allDay?: string;
  /** A calendar holds the record, and its hours are in this zone when it says none. */
  held?: { home?: string };
}
/**
 * The same, of a record for who asks: only the fields it reads, and by the definitions alone, never by where the
 * calendars put it (D-100). One inside another collection has the fields for it of the outer one's calendar, though that
 * calendar does not hold it. Empty when the collection has none.
 */
export function whenBeside(base: UserStore, who: Asker): (e: StoredEntity["entity"]) => WhenBeside {
  const { schema } = who;
  const defs = storedCalendarDefs(base);
  return (e) => {
    const holding =
      defs.find((x) => holds(who, x, e)) ?? defs.find((x) => holds(who, x, e) === null);
    const d = holding ?? defs.find((x) => branch(schema, x.type).includes(e.type));
    const raw = (d?.raw ?? {}) as {
      tz?: unknown;
      columns?: { id?: unknown; name?: unknown }[];
      mapping?: { when?: Record<string, unknown> };
    };
    // The field a column shows is the one of its name (calendarStore.ts); then, whether who asks reads that one.
    const seen = (column: "timezone" | "allDay") => {
      const c = raw.mapping?.when?.[column];
      if (typeof c !== "string") return {};
      const named = raw.columns?.find((x) => x.id === c)?.name;
      const id = fieldNamed(
        base.schema().types[e.type]?.fields ?? [],
        typeof named === "string" ? named : c,
      )?.id;
      const f = schema.types[e.type]?.fields.find((x) => x.id === id);
      return f && !f.hidden && !f.archived ? { [column]: f.id } : {};
    };
    const home = typeof raw.tz === "string" && isZone(raw.tz) ? { home: raw.tz } : {};
    return { ...seen("timezone"), ...seen("allDay"), ...(holding ? { held: home } : {}) };
  };
}

type RowValues = Parameters<typeof readWhen>[1];
/** When a record is, as far as who asks may read it. */
export interface Placed {
  when: When;
  /** Whether the end of an hour is said, or is the one its calendar gives what says none; else `when.end` is nobody's. */
  ends: boolean;
  /** The day it ends on, when a field says it. */
  lastDay: CivilDay | null;
}
/** When a record is by the roles of its fields, as its calendar would read it; null with no day it can be placed on. */
export function whenByRoles(
  roles: Roles,
  v: RowValues,
  tz: string,
  beside: WhenBeside,
): Placed | null {
  const timezone = beside.timezone ? { timezone: beside.timezone } : {};
  const { date, start } = roles;
  const day = date && !isEmptyValue(v[date]) ? date : null;
  const by = day ? roles.endTime : roles.end;
  const w = day
    ? {
        kind: "split" as const,
        date: day,
        ...(roles.time ? { startTime: roles.time } : {}),
        ...(roles.endTime ? { endTime: roles.endTime } : {}),
        ...(roles.endDate ? { endDate: roles.endDate } : {}),
        ...(beside.allDay ? { allDay: beside.allDay } : {}),
        ...timezone,
      }
    : start && {
        kind: "range" as const,
        start,
        ...(roles.end ? { end: roles.end } : {}),
        ...timezone,
      };
  const when = w ? readWhen(w, v, beside.held?.home ?? tz) : null;
  if (!when) return null;
  const said = !!by && !isEmptyValue(v[by]);
  return {
    when,
    // An end that is not after its start is of a day kept from who asks.
    ends: !!by && (said || !!beside.held) && (when.kind === "allday" || when.end > when.start),
    lastDay: day && roles.endDate ? isoToDay(v[roles.endDate]) : null,
  };
}

/** The records no calendar places, by the roles of their fields (docs/clases.md §6). */
export function rolesDated(
  schema: Schema,
  type: string,
  rows: Iterable<StoredEntity>,
  from: number,
  to: number,
  tz: string,
  /** The fields who asks may read: a day in another one says nothing. */
  may: (field: string) => boolean = () => true,
  beside: (e: StoredEntity["entity"]) => WhenBeside = () => ({}),
): Dated[] {
  const roles = Object.fromEntries(
    Object.entries(rolesOf(schema, type)).filter(([, f]) => may(f)),
  ) as Roles;
  const out: Dated[] = [];
  const [first, next] = [fromLocal(from, 0, tz), fromLocal(to + 1, 0, tz)];
  for (const { entity: e } of rows) {
    const values = e.values as RowValues;
    const also = beside(e);
    const read = whenByRoles(roles, values, tz, also);
    if (!read) continue;
    const { when, ends } = read;
    if (when.kind === "allday") {
      if (when.startDay > to || when.endDay < from) continue;
      const end = when.endDay > when.startDay ? dayToIso(when.endDay) : null;
      out.push({ id: e.id, start: dayToIso(when.startDay), end });
      continue;
    }
    const { day } = toLocal(when.start, tz);
    // With no hour said for its end, the day it ends on is all there is to say.
    const last = ends ? day : Math.max(day, read.lastDay ?? day);
    // As a calendar has it (`overlapsDays`): one that ends as the first day begins is not on it.
    if (when.start >= next || (when.start < first && (ends ? when.end <= first : last < from)))
      continue;
    const end = ends ? localText(when.end, tz) : last > day ? dayToIso(last) : null;
    out.push({ id: e.id, start: localText(when.start, tz), end });
  }
  return out;
}

/** The most days one question may ask for. */
export const MAX_DATED_DAYS = 31;

/** The columns by which a calendar places its records: when they are, how they repeat and which days are left out. */
const columnsThatPlace = ({
  mapping: m,
}: ReturnType<typeof calendarDefs>[number]["def"]): string[] => {
  const { kind: _, ...when } = m.when;
  return [...Object.values(when), m.recurrence, m.exdates, m.series?.id, m.series?.rule].filter(
    (c): c is string => typeof c === "string",
  );
};

/** Who asks what is dated: an assistant by the MCP (`timeline`) or the owner in the chat (`entities.dated`). */
export interface DatedAsk {
  /** The account's store, and as who asks has it (`access.as`: the same one for the owner's own chat). */
  base: UserStore;
  store: UserStore;
  /** Only the records a model reads whole (`readWhole`), over `store`. */
  whole: Pick<UserStore, "get" | "list">;
  /** Who asks, when it is not the owner: what he hid from them is by this name (`access.parts`). */
  as?: readonly string[];
  /** The collections who asks may know of. */
  types: readonly TypeDef[];
  /** What his calendars hold on those days (`calendarDated`), when the server has them. */
  calendars?: ((from: number, to: number) => Promise<Dated[]>) | undefined;
  tz: string;
}

/**
 * Everything with a day between two, of every collection, in order, each with its record: only what who asks reads whole,
 * since which day one is on says what it holds. `placedBy`: the fields that say when a record of each collection is, a
 * repeated event's rule and its exceptions among them. One code for the chat and the MCP, so both answer the same (D-113).
 */
export async function datedRecords(
  o: DatedAsk,
  from: number,
  to: number,
): Promise<{ found: { d: Dated; s: StoredEntity }[]; placedBy: Map<string, string[]> }> {
  const schema = o.store.schema();
  const who = askerOf(o);
  const all = o.base.schema().types;
  const fields = (t: TypeDef | undefined) =>
    new Set((t?.fields ?? []).filter((f) => !f.hidden && !f.archived).map((f) => f.id));
  // His calendars place a record by every field it has (its end, its repetition): with one kept from who asks, it is
  // placed by the others alone (D-100). So is one that no calendar holds, by its condition or for being inside another.
  const defs = o.calendars ? calendarDefs(o.base) : [];
  const whole = new Map<string, boolean>();
  const readsAll = (id: string) => {
    const seen = fields(schema.types[id]);
    return !!all[id]?.fields.every((f) => f.hidden || f.archived || seen.has(f.id));
  };
  const inCalendar = (e: StoredEntity["entity"]) => {
    if (!whole.has(e.type)) whole.set(e.type, readsAll(e.type));
    if (!whole.get(e.type)) return false;
    const says = defs.map((p) => holds(who, p, e));
    return says.includes(true) && !says.includes(null);
  };
  const dated = (o.calendars ? await o.calendars(from, to) : []).filter((d) => {
    const s = o.whole.get(d.id);
    return !!s && inCalendar(s.entity);
  });
  const may = (t: TypeDef) => {
    const seen = fields(t);
    const roles = Object.fromEntries(
      Object.entries(rolesOf(schema, t.id)).filter(([, f]) => seen.has(f)),
    ) as Roles;
    return interfacesOf(roles).includes("dated") ? seen : null;
  };
  const beside = o.calendars ? whenBeside(o.base, who) : undefined;
  for (const t of o.types) {
    const seen = may(t);
    if (!seen) continue;
    const rows = o.whole.list(t.id, { body: false }).filter((s) => !inCalendar(s.entity));
    dated.push(...rolesDated(schema, t.id, rows, from, to, o.tz, (f) => seen.has(f), beside));
  }
  const placedBy = new Map<string, string[]>();
  const placing = (o.calendars ? calendarDefs(o.base) : []).map((p) => ({
    types: branch(schema, p.type),
    columns: columnsThatPlace(p.def),
  }));
  for (const t of o.types) {
    if (!may(t)) continue;
    const roles = Object.entries(rolesOf(schema, t.id)).flatMap(([r, f]) =>
      r === "title" ? [] : [f],
    );
    const columns = placing.flatMap((p) => (p.types.includes(t.id) ? p.columns : []));
    const mapped = t.fields.filter((f) => columns.includes(f.id) || columns.includes(f.key));
    placedBy.set(t.id, [...new Set([...roles, ...mapped.map((f) => f.id)])]);
  }
  dated.sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0));
  const found = dated.flatMap((d) => {
    const s = o.whole.get(d.id);
    const t = s && schema.types[s.entity.type];
    return s && s.entity.deleted === undefined && t && may(t) ? [{ d, s }] : [];
  });
  return { found, placedBy };
}
