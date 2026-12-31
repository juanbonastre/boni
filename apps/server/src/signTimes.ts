/**
 * The signs of a situation that the server knows by itself (docs/situaciones.md §4, D-179): some days between two hours,
 * and an event going on in the calendars he chooses. When each is on, as stretches of time: for the hours, worked out for
 * any moment; for the calendar, what was last read of it (`keepEvents`), a day before and after, so nothing here waits.
 */
import { SCHEDULE_DAYS } from "@boni/automations";
import { fromLocal, MS_DAY, toLocal, weekday } from "@boni/calendar";
import type { UserStore } from "@boni/store";

export interface SignState {
  on: boolean;
  /** Null: it is not known since when. */
  since: number | null;
}
export interface HoursSign {
  id: string;
  kind: "hours";
  /** The days it begins on (`SCHEDULE_DAYS`' words). */
  days: string[];
  /** "HH:MM", in the account's zone. An end not after its start is of the next day. */
  from: string;
  to: string;
}
export const EVENT_LASTS = ["timed", "allDay", "both"] as const;
export interface EventSign {
  id: string;
  kind: "event";
  /** The calendars that count, by their id. */
  calendars: string[];
  /** Only events with this in their title. */
  title?: string;
  /** Those with an hour, those of whole days, or both. */
  lasts: (typeof EVENT_LASTS)[number];
}
export const SIGN_LIMITS = { calendars: 50, title: 100 } as const;

export const isServerSign = <S extends { kind: string }>(
  x: S,
): x is Extract<S, { kind: "hours" | "event" }> => x.kind === "hours" || x.kind === "event";

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
/** One as he sends it, or null when it is none of these. */
export function readServerSign(
  kind: unknown,
  b: Record<string, unknown>,
): Omit<HoursSign, "id"> | Omit<EventSign, "id"> | null {
  const only = (...keys: string[]) => Object.keys(b).every((k) => keys.includes(k));
  const words = (v: unknown, most: number): v is string[] =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= most &&
    new Set(v).size === v.length &&
    v.every((x) => typeof x === "string" && x !== "" && x.length <= 200);
  if (kind === "hours") {
    const { days, from, to } = b;
    if (!only("days", "from", "to") || !words(days, 7)) return null;
    if (!days.every((d) => (SCHEDULE_DAYS as readonly string[]).includes(d))) return null;
    if (typeof from !== "string" || typeof to !== "string" || !CLOCK.test(from) || !CLOCK.test(to))
      return null;
    return { kind, days, from, to };
  }
  if (kind !== "event") return null;
  const { calendars, title, lasts } = b;
  const long = EVENT_LASTS.find((x) => x === lasts);
  if (!only("calendars", "title", "lasts") || !words(calendars, SIGN_LIMITS.calendars) || !long)
    return null;
  if (title === undefined) return { kind, calendars, lasts: long };
  const said = typeof title === "string" ? title.trim() : "";
  if (!said || said.length > SIGN_LIMITS.title) return null;
  return { kind, calendars, title: said, lasts: long };
}

/** `[from, to)`. */
export interface Stretch {
  from: number;
  to: number;
  /** Someone else may have written it: an outside calendar, or a collection shared with others. */
  outside?: boolean;
}
/** In order, those that touch as one. */
export function together(all: readonly Stretch[]): Stretch[] {
  const out: Stretch[] = [];
  for (const s of [...all].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else if (s.to > s.from) out.push({ from: s.from, to: s.to });
  }
  return out;
}

const minutes = (hour: string) => Number(hour.slice(0, 2)) * 60 + Number(hour.slice(3));
/** Those that touch `[from, to]`, and the last one before. */
function hoursIn(s: HoursSign, from: number, to: number, zone: string): Stretch[] {
  const [start, end] = [minutes(s.from), minutes(s.to)];
  const out: Stretch[] = [];
  // A week and a day back: with one day chosen, its last time is there.
  for (let d = toLocal(from, zone).day - 8; d <= toLocal(to, zone).day; d++)
    if (s.days.includes(SCHEDULE_DAYS[(weekday(d) + 6) % 7] as string))
      out.push({
        from: fromLocal(d, start, zone),
        to: fromLocal(end > start ? d : d + 1, end, zone),
      });
  return together(out);
}

interface Read<Of> {
  from: number;
  to: number;
  of: Of;
}
const events = new WeakMap<UserStore, ReadonlyMap<string, Read<readonly Stretch[]>>>();
/**
 * What the calendar has from a moment to another, for each of its signs; null, a calendar of it could not be read, and
 * what was last read of it still holds.
 */
export function keepEvents(
  store: UserStore,
  { from, to, of }: Read<ReadonlyMap<string, readonly Stretch[] | null>>,
): void {
  const was = events.get(store);
  const now = new Map<string, Read<readonly Stretch[]>>();
  for (const [sign, all] of of) {
    const one = all ? { from, to, of: all } : was?.get(sign);
    if (one) now.set(sign, one);
  }
  events.set(store, now);
}
/** Whether his calendars have been looked at since the server started, read or not. */
export const eventsRead = (store: UserStore): boolean => events.has(store);
/** What was last read of one that covers that moment; null, nothing that is known. */
export function eventsOf(store: UserStore, sign: string, at: number): readonly Stretch[] | null {
  const read = events.get(store)?.get(sign);
  return read && at >= read.from && at <= read.to ? read.of : null;
}

/** Whether something that only he can have written is going on in it (`Stretch.outside`), of what was last read. */
export const ownEventAt = (store: UserStore, x: EventSign, at: number): boolean =>
  !!eventsOf(store, x.id, at)?.some((e) => !e.outside && e.from <= at && at < e.to);

const stretches = (store: UserStore, x: HoursSign | EventSign, from: number, to: number) => {
  if (x.kind === "hours") return hoursIn(x, from, to, store.zone);
  const all = eventsOf(store, x.id, to);
  return all && together(all);
};

/** How it is at a moment; null when it is not known. */
export function serverSignAt(
  store: UserStore,
  x: HoursSign | EventSign,
  at: number,
): SignState | null {
  const all = stretches(store, x, at, at);
  if (!all) return null;
  const last = all.findLast((s) => s.from <= at);
  const on = !!last && at < last.to;
  // All the hours of all the days: it goes on since before anyone looks.
  if (on && last.to - last.from > 8 * MS_DAY && x.kind === "hours") return { on, since: null };
  return { on, since: last ? (on ? last.from : last.to) : null };
}

/** When it went on and off in `(from, to]`, in order. */
export const serverSignTurns = (
  store: UserStore,
  x: HoursSign | EventSign,
  from: number,
  to: number,
): { at: number; on: boolean }[] =>
  (stretches(store, x, from, to) ?? [])
    .flatMap((s) => [
      { at: s.from, on: true },
      { at: s.to, on: false },
    ])
    .filter((t) => t.at > from && t.at <= to);
