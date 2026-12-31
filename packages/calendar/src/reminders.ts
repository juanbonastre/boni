import type { CalEvent } from "./model.ts";
import { fromLocal } from "./time.ts";

/**
 * Reminders (phase 5). A calendar has reminders, one list for timed events and one for all-day events: its own, or
 * the ones for all calendars (task 380); an event may have its own list instead. They are written as short text, so they read well in
 * a note's properties and in a definition:
 *   timed:   "10m", "1h", "2d"  (minutes, hours or days before it starts; "0m" when it starts)
 *   all-day: "0d@09:00", "1d@18:00"  (that day, or days before, at a time of day)
 *   "none":  no reminders (an event that should not remind even if its calendar does)
 * Several are separated by commas: "10m, 1h".
 */
export type Reminder =
  | { kind: "before"; minutes: number }
  | { kind: "day"; days: number; at: number };

/** The two lists of a calendar: for its timed events and for its all-day ones. */
export type ReminderKind = "timed" | "allDay";
export const REMINDER_KINDS: readonly ReminderKind[] = ["timed", "allDay"];

/**
 * The reminders a calendar's events have unless they say otherwise. Empty lists: it does not remind. `follows`: the
 * lists that are not its own, taken from the ones for all calendars (task 380, D-134).
 */
export interface ReminderDefaults {
  timed: Reminder[];
  allDay: Reminder[];
  follows?: ReminderKind[];
}

/** What a calendar says for itself, as text. A list that is missing follows the one for all calendars; "none" does not. */
export type ReminderTexts = Partial<Record<ReminderKind, string>>;

export const NO_REMINDERS: ReminderDefaults = { timed: [], allDay: [] };

const MAX_MINUTES = 28 * 1440;

/** One reminder from its text, or null when it is not one. */
export function parseReminder(text: string): Reminder | null {
  const s = text.trim().toLowerCase();
  const before = /^(\d{1,5})\s*([mhd])$/.exec(s);
  if (before) {
    const n = Number(before[1]);
    const minutes = before[2] === "m" ? n : before[2] === "h" ? n * 60 : n * 1440;
    return minutes <= MAX_MINUTES ? { kind: "before", minutes } : null;
  }
  const day = /^(\d{1,2})\s*d\s*@\s*(\d{1,2}):(\d{2})$/.exec(s);
  if (day) {
    const h = Number(day[2]);
    const m = Number(day[3]);
    if (h > 23 || m > 59) return null;
    return { kind: "day", days: Number(day[1]), at: h * 60 + m };
  }
  return null;
}

/**
 * A list from its text. `null` for an empty or missing value (follow the calendar); `[]` for "none".
 * Parts that are not reminders are skipped.
 */
export function parseReminders(text: unknown): Reminder[] | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  if (text.trim().toLowerCase() === "none") return [];
  const out: Reminder[] = [];
  for (const part of text.split(",")) {
    const r = parseReminder(part);
    if (r && !out.some((x) => sameReminder(x, r))) out.push(r);
  }
  return out.length > 0 ? sortReminders(out) : null;
}

export function sameReminder(a: Reminder, b: Reminder): boolean {
  return a.kind === "before"
    ? b.kind === "before" && a.minutes === b.minutes
    : b.kind === "day" && a.days === b.days && a.at === b.at;
}

/** Nearest to the event first. */
export function sortReminders(list: readonly Reminder[]): Reminder[] {
  const key = (r: Reminder) => (r.kind === "before" ? r.minutes : r.days * 1440 - r.at);
  return [...list].sort((a, b) => key(a) - key(b));
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatReminder(r: Reminder): string {
  if (r.kind === "day") return `${r.days}d@${pad(Math.floor(r.at / 60))}:${pad(r.at % 60)}`;
  if (r.minutes > 0 && r.minutes % 1440 === 0) return `${r.minutes / 1440}d`;
  if (r.minutes > 0 && r.minutes % 60 === 0) return `${r.minutes / 60}h`;
  return `${r.minutes}m`;
}

/** The text of a list: "none" for an empty one. */
export function formatReminders(list: readonly Reminder[]): string {
  return list.length === 0 ? "none" : sortReminders(list).map(formatReminder).join(", ");
}

/** One calendar's lists from what it says for itself (`{ timed, allDay }`, as text); a missing part follows. */
export function parseReminderDefaults(data: unknown): ReminderDefaults {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const only = (v: unknown, kind: Reminder["kind"]) =>
    (parseReminders(v) ?? []).filter((r) => r.kind === kind);
  const follows = REMINDER_KINDS.filter((k) => d[k] === undefined || d[k] === null);
  return {
    timed: only(d.timed, "before"),
    allDay: only(d.allDay, "day"),
    ...(follows.length ? { follows } : {}),
  };
}

export function formatReminderDefaults(d: ReminderDefaults): Record<ReminderKind, string> {
  return { timed: formatReminders(d.timed), allDay: formatReminders(d.allDay) };
}

/** Only the lists that are its own, as text: what a definition or an external calendar keeps. */
export function ownReminders(d: ReminderDefaults): ReminderTexts {
  const all = formatReminderDefaults(d);
  return Object.fromEntries(
    REMINDER_KINDS.filter((k) => !d.follows?.includes(k)).map((k) => [k, all[k]]),
  );
}

export const hasReminders = (d: ReminderDefaults | undefined): boolean =>
  !!d && (d.timed.length > 0 || d.allDay.length > 0);

/**
 * The account's preferences with the reminders for all its calendars. An account that never chose them has none, as
 * every calendar had before: nobody starts to remind by an update.
 */
export const REMINDER_PREFS = { timed: "timedReminders", allDay: "allDayReminders" } as const;

export const remindersForAll = (prefs: Readonly<Record<string, unknown>>): ReminderDefaults =>
  parseReminderDefaults({
    timed: prefs[REMINDER_PREFS.timed] ?? "none",
    allDay: prefs[REMINDER_PREFS.allDay] ?? "none",
  });

/** A calendar's lists in force: its own, and those for all calendars where it follows them. */
export function remindersInForce(
  own: ReminderDefaults | undefined,
  all: ReminderDefaults,
): ReminderDefaults {
  const follows = own ? (own.follows ?? []) : [...REMINDER_KINDS];
  const of = <K extends ReminderKind>(k: K) => (own && !follows.includes(k) ? own[k] : all[k]);
  return { timed: of("timed"), allDay: of("allDay"), ...(follows.length ? { follows } : {}) };
}

/** Whether something of its own is not what the rest of the calendars have. */
export const remindsApart = (own: ReminderDefaults | undefined, all: ReminderDefaults): boolean => {
  const now = formatReminderDefaults(remindersInForce(own, all));
  const rest = formatReminderDefaults(all);
  return REMINDER_KINDS.some((k) => now[k] !== rest[k]);
};

/** One notification to show. `id` is stable for the same event and moment (to replace or cancel it). */
export interface Alert {
  id: string;
  eventId: string;
  calendarId: string;
  title: string;
  location: string;
  /** When to show it (ms). */
  at: number;
  /** Start of the event: an instant for timed events, the start of its first day (in `tz`) for all-day ones. */
  start: number;
  allDay: boolean;
}

/** What a calendar's reminders are looked up with. */
export type DefaultsOf = (calendarId: string) => ReminderDefaults | undefined;

/**
 * What its calendar says of an event of this kind. A record linked to an external event, in a calendar with none, keeps
 * the external calendar's own: linking took its reminder away in silence (task 278, D-97). What either calendar says for
 * itself, «none» too, goes before what is said for all (D-134).
 */
export function inheritedReminders(ev: CalEvent, defaultsOf: DefaultsOf): Reminder[] {
  const kind: ReminderKind = ev.when.kind === "timed" ? "timed" : "allDay";
  const d = defaultsOf(ev.calendarId);
  const here = d?.[kind] ?? [];
  if (!ev.linked) return here;
  const from = defaultsOf(ev.linked.calendarId);
  const own = (x: ReminderDefaults | undefined) => !!x && !x.follows?.includes(kind);
  return own(from) && (!own(d) || !here.length) ? (from?.[kind] ?? []) : here;
}

/** The reminders that apply to an event: its own, or those of its calendar. */
export function remindersOf(ev: CalEvent, defaultsOf: DefaultsOf): Reminder[] {
  const kind: Reminder["kind"] = ev.when.kind === "timed" ? "before" : "day";
  return (ev.reminders ?? inheritedReminders(ev, defaultsOf)).filter((r) => r.kind === kind);
}

/**
 * The notifications due in [from, to): every reminder of every event (recurring events already expanded
 * into occurrences), but none for a task that is done. All-day reminders are at a time of day in `tz`.
 */
export function upcomingAlerts(
  events: readonly CalEvent[],
  defaultsOf: DefaultsOf,
  from: number,
  to: number,
  tz: string,
): Alert[] {
  const out: Alert[] = [];
  for (const ev of events) {
    if (ev.isTask && ev.done) continue;
    if (ev.recurrence && ev.seriesId === undefined) continue; // a master is only its occurrences
    const list = remindersOf(ev, defaultsOf);
    if (list.length === 0) continue;
    const start = ev.when.kind === "timed" ? ev.when.start : fromLocal(ev.when.startDay, 0, tz);
    if (start + 28 * 86_400_000 < from) continue;
    for (const r of list) {
      const at =
        r.kind === "before"
          ? start - r.minutes * 60_000
          : ev.when.kind === "allday"
            ? fromLocal(ev.when.startDay - r.days, r.at, tz)
            : start;
      if (at < from || at >= to) continue;
      out.push({
        id: `${ev.id}@${at}`,
        eventId: ev.id,
        calendarId: ev.calendarId,
        title: ev.title,
        location: ev.location,
        at,
        start,
        allDay: ev.when.kind === "allday",
      });
    }
  }
  return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}
