/**
 * When a record is, for what a person changes by hand in it: a table's cell, a property, a correction on a card. A
 * start that moves takes its end with it, so it lasts the same, as Boni Calendar does; an end before its start is not
 * taken (task 222, problems 116, 132, 137 and 302). By the roles its fields play (docs/clases.md §6).
 */
import {
  clockIn,
  dayToIso,
  END_PARTS,
  endsBeforeStart,
  isoToDay,
  minuteToHhmm,
  moveEnd,
  parseInstant,
  START_PARTS,
  toLocal,
  WHEN_PARTS,
  type WhenPart,
  type WhenParts,
} from "@boni/calendar";
import type { DataType, DataValue } from "./agent.ts";

/** The parts of a record's when among its values, by field id. */
export const whenOf = (type: DataType, values: Record<string, DataValue>): WhenParts =>
  Object.fromEntries(
    WHEN_PARTS.map((part) => [part, values[type.roles?.[part] ?? ""] ?? null] as const),
  );

/**
 * What one changed value writes: itself and, when it moves the start, the end that goes with it. Null when it would leave
 * the end before the start; a record that was already so may have its start corrected in steps.
 */
export function withItsEnd(
  type: DataType,
  before: Record<string, DataValue>,
  field: string,
  value: DataValue,
  tz: string,
): Record<string, DataValue> | null {
  const part = WHEN_PARTS.find((p) => type.roles?.[p] === field);
  const out: Record<string, DataValue> = { [field]: value };
  if (!part) return out;
  const was = whenOf(type, before);
  const starts = START_PARTS.includes(part);
  if (starts) {
    const now = whenOf(type, { ...before, ...out });
    const moved = moveEnd(was, now, { tz, endDay: !!type.roles?.endDate });
    for (const end of END_PARTS) {
      const id = type.roles?.[end];
      if (id && end in moved && (moved[end] ?? null) !== (before[id] ?? null))
        out[id] = moved[end] ?? null;
    }
  }
  if (!endsBeforeStart(whenOf(type, { ...before, ...out }), tz)) return out;
  return starts && endsBeforeStart(was, tz) ? out : null;
}

/**
 * What several values changed at once write: each start with the end that goes with it, unless that end is among them. Null
 * when they would leave the end before the start.
 */
export function withTheirEnds(
  type: DataType,
  before: Record<string, DataValue>,
  values: Record<string, DataValue>,
  tz: string,
): Record<string, DataValue> | null {
  let out: Record<string, DataValue> = {};
  // The ends last: a start moved over them would take them with it.
  const isEnd = (f: string) => END_PARTS.some((p) => type.roles?.[p] === f);
  const all = Object.entries(values).sort(([a], [b]) => Number(isEnd(a)) - Number(isEnd(b)));
  for (const [f, v] of all)
    out = { ...out, ...(withItsEnd(type, { ...before, ...out }, f, v, tz) ?? { [f]: v }) };
  const wrong = (v: Record<string, DataValue>) => endsBeforeStart(whenOf(type, v), tz);
  return wrong({ ...before, ...out }) && !wrong(before) ? null : out;
}

/** A when as a card says it: its day and its hours on the clock, whichever kind of field holds them. */
export function saidWhen(
  v: WhenParts,
  tz: string,
): { day: string | null; start: string | null; end: string | null } {
  const text = (part: WhenPart) => (typeof v[part] === "string" ? (v[part] as string) : null);
  const day = isoToDay(v.date);
  if (day !== null) return { day: dayToIso(day), start: text("time"), end: text("endTime") };
  const at = (part: WhenPart) => {
    const s = text(part);
    if (!s) return null;
    if (s.trim().length === 10) return { day: isoToDay(s), hour: null };
    const i = parseInstant(s, tz);
    if (i === null) return null;
    const l = toLocal(i, tz);
    return { day: l.day, hour: minuteToHhmm(l.minute) };
  };
  const start = at("start");
  return {
    day: start?.day != null ? dayToIso(start.day) : null,
    start: start?.hour ?? null,
    end: start?.hour ? (at("end")?.hour ?? null) : null,
  };
}

/** The same by the clock of `tz`, of one whose day and hours are told by the clock of its own zone (D-141). */
export function seenWhen(v: WhenParts, own: unknown, tz: string, whole = false) {
  const { day, start, end } = saidWhen(v, tz);
  // Ticked to last the whole day, no hour it keeps counts: it is that day everywhere.
  if (whole && v.date) return { day, start: null, end: null };
  // A day and an hour in one field are an instant: it is told by the clock of here already.
  return day === null || !v.date ? { day, start, end } : clockIn({ day, start, end }, own, tz);
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/**
 * Whether two entries of one day coincide, as the server reads it: an entry with no end lasts an hour, and one that ends
 * before it starts goes on past midnight.
 */
export function coincide(
  a: { start: string | null; end: string | null },
  b: { start: string | null; end: string | null },
): boolean {
  if (!a.start || !b.start) return false;
  const span = (x: { start: string | null; end: string | null }): [number, number] => {
    const s = minutes(x.start as string);
    const e = x.end ? minutes(x.end) : s + 60;
    return [s, e < s ? 24 * 60 : Math.max(e, s + 1)];
  };
  const [as, ae] = span(a);
  const [bs, be] = span(b);
  return as < be && bs < ae;
}
