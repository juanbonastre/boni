/**
 * When a record is, read from its collection's own fields and written into them: a day and its hours, each in a field, or
 * day and hour in one (`start` and `end`, instants), which here are told by the store's clock as the others are.
 */
import {
  dayToIso,
  formatInstant,
  fromLocal,
  isoToDay,
  minuteToHhmm,
  parseInstant,
  toLocal,
} from "@boni/calendar";
import { rolesOf, type TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import type { Span } from "./invitation.ts";

type Values = Readonly<Record<string, unknown>>;
const text = (v: unknown) => (typeof v === "string" ? v : "");
/** The day `iso` moved by some days. */
export const moved = (iso: string, days: number) => dayToIso((isoToDay(iso) ?? 0) + days);

export const daysFrom = (a: string, b: string) => (isoToDay(b) ?? 0) - (isoToDay(a) ?? 0);

/** The fields that say when a record is, by their ids; `from` and `to`: its day and hour in one, by the clock of `zone`. */
export interface WhenFields {
  day: string | null;
  start: string | null;
  end: string | null;
  endDay: string | null;
  from: string | null;
  to: string | null;
  zone: string;
}

/** The fields that say when a record is; its day, in a collection with no role for it, is the one that held `day`. */
export function whenFields(
  store: UserStore,
  type: string,
  values: Values,
  day: string,
): WhenFields {
  const roles = rolesOf(store.schema(), type);
  const dates = store.schema().types[type]?.fields.filter((f) => f.type === "date" && !f.archived);
  const from = roles.start ?? null;
  return {
    day: from ? null : (roles.date ?? dates?.find((f) => values[f.id] === day)?.id ?? null),
    start: roles.time ?? null,
    end: roles.endTime ?? null,
    endDay: roles.endDate ?? null,
    from,
    to: from && (roles.end ?? null),
    zone: store.zone,
  };
}

/** The moment two instants say: at midnight and with no other hour, whole days, whose end is the next midnight. */
function spanAt(from: unknown, to: unknown, zone: string): Span | null {
  const start = parseInstant(from, zone);
  if (start === null) return null;
  const s = toLocal(start, zone);
  const till = parseInstant(to, zone);
  const e = till === null || till <= start ? null : toLocal(till, zone);
  if (s.minute === 0 && (!e || e.minute === 0)) {
    const last = e ? e.day - 1 : s.day;
    return {
      day: dayToIso(s.day),
      start: null,
      end: null,
      endDay: last > s.day ? dayToIso(last) : null,
    };
  }
  return {
    day: dayToIso(s.day),
    start: minuteToHhmm(s.minute),
    end: e && minuteToHhmm(e.minute),
    endDay: e && e.day > s.day ? dayToIso(e.day) : null,
  };
}

/** When a record is, as those fields say it. */
export function spanIn(f: WhenFields, v: Values): Span {
  if (f.from)
    return (
      spanAt(v[f.from], f.to && v[f.to], f.zone) ?? {
        day: "",
        start: null,
        end: null,
        endDay: null,
      }
    );
  return {
    day: text(f.day && v[f.day]),
    start: text(f.start && v[f.start]) || null,
    end: text(f.end && v[f.end]) || null,
    endDay: text(f.endDay && v[f.endDay]) || null,
  };
}

const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** What those fields hold for a moment; an end on another day is left out where there is no field for that day. */
export function held(f: WhenFields, s: Span): Record<string, string | null> {
  if (f.from) {
    const at = (day: string, minute: number) =>
      formatInstant(fromLocal(isoToDay(day) ?? 0, minute, f.zone));
    const last = s.endDay ?? s.day;
    const end = s.start ? s.end && at(last, minuteOf(s.end)) : at(moved(last, 1), 0);
    return {
      [f.from]: at(s.day, s.start ? minuteOf(s.start) : 0),
      ...(f.to ? { [f.to]: end } : {}),
    };
  }
  const lost = s.endDay !== null && !f.endDay;
  return {
    ...(f.day ? { [f.day]: s.day } : {}),
    ...(f.start ? { [f.start]: s.start } : {}),
    ...(f.end ? { [f.end]: lost ? null : s.end } : {}),
    ...(f.endDay ? { [f.endDay]: s.endDay } : {}),
  };
}

/** Whether a collection keeps the hour of what it keeps. */
export const keepsHour = (f: WhenFields) => !!(f.from || f.start);
/** Whether a collection keeps the day something ends, when it is another. */
export const keepsEndDay = (f: WhenFields) => !!(f.to || f.endDay);

/** A moment as those fields can hold it. */
export const fit = (f: WhenFields, s: Span): Span => ({
  day: s.day,
  start: keepsHour(f) ? s.start : null,
  end: f.to || (f.end && (f.endDay || !s.endDay)) ? s.end : null,
  endDay: keepsEndDay(f) ? s.endDay : null,
});

/** Whether two values say the same: an instant may be written in more than one way. */
function says(a: unknown, b: unknown, zone: string): boolean {
  if ((a ?? null) === (b ?? null)) return true;
  const at = parseInstant(a, zone);
  return at !== null && at === parseInstant(b, zone);
}

/** What of those fields a record does not hold yet. */
export const unlike = (f: WhenFields, v: Values, next: Record<string, string | null>) =>
  Object.fromEntries(Object.entries(next).filter(([id, value]) => !says(v[id], value, f.zone)));

/** A moment as the fields of `def` that hold day and hour in one keep it, by their keys; null where it has none. */
export function instantsOf(store: UserStore, def: TypeDef, s: Span): Record<string, string> | null {
  const f = whenFields(store, def.id, {}, "");
  if (!f.from) return null;
  const key = (id: string) => def.fields.find((x) => x.id === id)?.key;
  return Object.fromEntries(
    Object.entries(held(f, s)).flatMap(([id, v]) => {
      const k = key(id);
      return k && v ? [[k, v]] : [];
    }),
  );
}

type Rows = { arg: string; value?: unknown }[];
/**
 * The rows of a proposal, or of a saved record, with its day and hour told apart where its collection keeps them in one
 * field: whoever reads when it is finds a day and hours whatever the collection.
 */
export function clockRows(store: UserStore, def: TypeDef | undefined, rows: Rows): Rows {
  const roles = def ? rolesOf(store.schema(), def.id) : {};
  if (!def || !roles.start) return rows;
  const arg = (id: string | undefined) =>
    id ? `values.${def.fields.find((f) => f.id === id)?.key}` : "";
  const [from, to] = [arg(roles.start), arg(roles.end)];
  const of = (a: string) => rows.find((r) => r.arg === a)?.value;
  const s = spanAt(of(from), to && of(to), store.zone);
  if (!s) return rows;
  const said = [s.day, s.start, s.start && s.end].flatMap((value) =>
    value ? [{ arg: "values.", value }] : [],
  );
  return [...rows.filter((r) => r.arg !== from && r.arg !== to), ...said];
}

/** How many days after it begins it ends. */
export const nights = (s: Span) => (s.endDay ? daysFrom(s.day, s.endDay) : 0);
export const alike = (a: Span, b: Span | undefined) => JSON.stringify(a) === JSON.stringify(b);

/**
 * His event `his`, which the invitation said was `before` and now is `to`, on the day `day`: only what the invitation
 * changed changes.
 */
export function merged(his: Span, before: Span, to: Span, day: string): Span {
  const pick = <T>(h: T, b: T, t: T): T => (b === t ? h : t);
  const at = (start: string | null, end: string | null, n: number): Span => ({
    day,
    start,
    end,
    endDay: n > 0 ? moved(day, n) : null,
  });
  const n = pick(nights(his), nights(before), nights(to));
  const s = at(pick(his.start, before.start, to.start), pick(his.end, before.end, to.end), n);
  // His end would come before the new start: the invitation's hours, whole.
  return n <= 0 && s.start && s.end && s.end <= s.start ? at(to.start, to.end, nights(to)) : s;
}

/** Which event of a series one is: its day and its hour. */
export const momentOf = (s: Span) => `${s.day} ${s.start ?? ""}`;
