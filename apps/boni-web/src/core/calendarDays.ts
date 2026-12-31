// The days a row takes in the «Calendario» view of a table: from its start to its end, by the roles its fields play (docs/clases.md §6).
import {
  dayToIso,
  fromLocal,
  hhmmToMinute,
  isoToDay,
  isZone,
  minuteToHhmm,
  toLocal,
} from "@boni/calendar";
import { addDays, type Day, isDay, wallClock } from "@boni/views";
import type { DataField, DataRow, DataType } from "./agent.ts";

/**
 * Where a collection's rows go in the calendar by its date field `df`: the first day and the last, both included, and
 * the time they start at («» for all day). The end is the one its roles give that date: the end day and time of a day,
 * the end instant of an instant. What ends at 0:00 does not take that day, nor does an end before the start. As Boni
 * Calendar, by the clock of `zone`; one that says its own zone is where that moment falls there (D-141).
 */
export function rowDays(
  type: DataType,
  df: DataField,
  zone: string,
): (row: DataRow) => { day: Day; last: Day; time: string } | null {
  const { roles } = type;
  const split = roles?.date === df.id;
  // The start time (a collection may also have an end time, as the agenda's).
  const times = type.fields.filter((f) => f.type === "time");
  const time =
    (split ? roles.time : undefined) ??
    (times.find((f) => /start|inicio|comienzo|empieza/i.test(`${f.id} ${f.name}`)) ?? times[0])?.id;
  const end = split ? roles.endDate : roles?.start === df.id ? roles.end : undefined;
  const endTime = split ? roles.endTime : undefined;
  const text = (r: DataRow, id: string | undefined) => {
    const v = id ? r.values[id] : null;
    return typeof v === "string" ? v : "";
  };
  /** A day and an hour told by the clock of `own`, by that of `zone`. */
  const here = (d: { day: Day; time: string }, own: string) => {
    const [day, minute] = [isoToDay(d.day), hhmmToMinute(d.time)];
    if (day === null || minute === null) return d;
    const at = toLocal(fromLocal(day, minute, own), zone);
    return { day: dayToIso(at.day), time: minuteToHhmm(at.minute) };
  };
  return (r) => {
    const v = text(r, df.id);
    if (!v) return null;
    // A date-time is on the day and at the time its cell shows.
    let from = wallClock(v, zone);
    let at = text(r, time).slice(0, 5) || from.time;
    let to = wallClock(text(r, end), zone);
    let until = split ? text(r, endTime).slice(0, 5) : to.time;
    const own = split ? text(r, type.zoneField).trim() : "";
    if (at && own && own !== zone && isZone(own)) {
      to = here({ day: isDay(to.day) ? to.day : from.day, time: until || at }, own);
      from = here({ day: from.day, time: at }, own);
      at = from.time;
      until = until && to.time;
    }
    const last =
      !isDay(to.day) || to.day <= from.day
        ? from.day
        : at && until === "00:00"
          ? addDays(to.day, -1)
          : to.day;
    return { day: from.day, last, time: at };
  };
}
