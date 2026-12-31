/**
 * «Todo lo fechable entre A y B» (docs/datos.md DT-27): the records with a day, whatever their collection, as a calendar
 * would place them (repeated ones on each of their days), for the answer that puts them beside what Boni records. Who
 * asks says which collections he may read: nothing here decides it.
 */
import {
  type CalEvent,
  daysAround,
  dayToIso,
  expandAll,
  fromLocal,
  isoToDay,
  isProposalId,
  makeModel,
  overlapsDays,
  rowToEvent,
  toLocal,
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
import { type CalendarSource, calendarDefs } from "../calendarStore.ts";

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

/** The records of a collection that is no calendar, by the roles of its fields (docs/clases.md §6). */
export function rolesDated(
  schema: Schema,
  type: string,
  rows: Iterable<StoredEntity>,
  from: number,
  to: number,
  tz: string,
  /** The fields who asks may read: a day in another one says nothing. */
  may: (field: string) => boolean = () => true,
): Dated[] {
  const roles = Object.fromEntries(
    Object.entries(rolesOf(schema, type)).filter(([, f]) => may(f)),
  ) as Roles;
  const out: Dated[] = [];
  const [first, last] = [fromLocal(from, 0, tz), fromLocal(to + 1, 0, tz)];
  const instant = (v: unknown) => (typeof v === "string" ? Date.parse(v) : Number.NaN);
  for (const { entity: e } of rows) {
    const v = (r: keyof Roles) => (roles[r] ? e.values[roles[r] as string] : undefined);
    const at = instant(v("start"));
    if (Number.isFinite(at)) {
      const end = instant(v("end"));
      const until = end > at ? end : at;
      if (at < last && until >= first)
        out.push({
          id: e.id,
          start: localText(at, tz),
          end: until > at ? localText(until, tz) : null,
        });
      continue;
    }
    const day = v("date");
    const starts = typeof day === "string" ? isoToDay(day.slice(0, 10)) : null;
    if (starts === null) continue;
    const endDay = v("endDate");
    const ends = (typeof endDay === "string" ? isoToDay(endDay.slice(0, 10)) : null) ?? starts;
    if (starts > to || Math.max(ends, starts) < from) continue;
    const time = v("time");
    const day0 = dayToIso(starts);
    out.push({
      id: e.id,
      start: typeof time === "string" && time ? `${day0}T${time}` : day0,
      end: ends > starts ? dayToIso(ends) : null,
    });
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
  const all = o.base.schema().types;
  const fields = (t: TypeDef | undefined) =>
    new Set((t?.fields ?? []).filter((f) => !f.hidden && !f.archived).map((f) => f.id));
  // His calendars place a record by every field it has (its end, its repetition): with one kept from who asks, it is
  // placed by the others alone (D-100).
  const inCalendars = new Set(
    o.calendars
      ? calendarDefs(o.base)
          .flatMap((p) => branch(schema, p.type))
          .filter((id) => {
            const seen = fields(schema.types[id]);
            return all[id]?.fields.every((f) => f.hidden || f.archived || seen.has(f.id));
          })
      : [],
  );
  const dated = (o.calendars ? await o.calendars(from, to) : []).filter((d) =>
    inCalendars.has(o.whole.get(d.id)?.entity.type ?? ""),
  );
  const may = (t: TypeDef) => {
    const seen = fields(t);
    const roles = Object.fromEntries(
      Object.entries(rolesOf(schema, t.id)).filter(([, f]) => seen.has(f)),
    ) as Roles;
    return interfacesOf(roles).includes("dated") ? seen : null;
  };
  for (const t of o.types) {
    const seen = inCalendars.has(t.id) ? null : may(t);
    if (seen)
      dated.push(
        ...rolesDated(schema, t.id, o.whole.list(t.id, { body: false }), from, to, o.tz, (f) =>
          seen.has(f),
        ),
      );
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
