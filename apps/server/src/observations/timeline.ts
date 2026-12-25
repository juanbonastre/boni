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
import { type Roles, rolesOf, type Schema } from "@boni/entities";
import type { StoredEntity } from "@boni/store";
import type { CalendarSource } from "../calendarStore.ts";

export interface Dated {
  id: string;
  /** «2026-11-03T17:10», or a day alone; in the zone asked for. */
  start: string;
  end: string | null;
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
        },
      ];
    return [{ id, start: localText(w.start, tz), end: localText(w.end, tz) }];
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
