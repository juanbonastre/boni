/**
 * The events of an account's external calendars by day, for the inbox's cards (task 51, phase A): what the day
 * already holds besides the user's own records, so a proposal that is already there says so and offers «Enlazar»
 * (task 50), an overlap is marked, and a task's free hour counts them. Read from the server's copy of each feed
 * (`feeds.ts`), parsed once per download and expanded only for the days asked; a calendar not downloaded yet is
 * asked for in the background and counts the next time.
 */
import {
  type CalEvent,
  civilFromDays,
  expandAll,
  externalCalendarOf,
  isExternalId,
  isoToDay,
  linkExternals,
  occurrenceDays,
  occurrenceKey,
  parseIcal,
  resolveOccurrence,
  seenIn,
  toLocal,
  whenEndDay,
  whenStartDay,
} from "@boni/calendar";
import { foldedText, matching } from "@boni/entities";
import type { Feeds } from "./feeds.ts";

/** An external calendar as the account keeps it (account.ts): what the cards need of it. */
export interface ExternalRef {
  id: string;
  name: string;
  url: string;
}

/** An entry of a day from an external calendar: the card's item, plus whose it is and its event's id (to link). */
export interface ExternalItem {
  title: string;
  start: string | null;
  end: string | null;
  /** The event's id in the calendar app (`ext:<calendar>:<uid>`, `~<day>` for one occurrence). */
  external: string;
  /** The external calendar's name. */
  calendar: string;
}

/** An event «Buscar» found in an external calendar (task 386): its id in Boni Calendar, whose it is and when. */
export interface ExternalFound {
  id: string;
  title: string;
  calendar: string;
  /** Its day where he is; of one that repeats, the next one or, over, its last. */
  day: string;
  /** "HH:MM", or null for all day. */
  start: string | null;
  inTitle: boolean;
}
/** So many at most: they come beside his records, never in their place. */
export const MAX_FOUND_EXTERNAL = 15;
/** How far ahead, and back, the next time of one that repeats is looked for, in days: a yearly one has one in it. */
const NEAR = 400;

/** What an event is found by, folded once while the copy it is of serves. */
const words = new WeakMap<CalEvent, { title: string; all: string }>();
function wordsOf(e: CalEvent) {
  const known = words.get(e);
  if (known) return known;
  const title = foldedText(e.title);
  const said = { title, all: title + foldedText(e.location) };
  words.set(e, said);
  return said;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A civil day (days since the epoch) from "YYYY-MM-DD", or null: also for one that does not exist (31 February). */
export const dayOf = (iso: string): number | null => (DAY_RE.test(iso) ? isoToDay(iso) : null);
const hhmm = (minute: number) => {
  const m = Math.max(0, Math.min(1439, Math.round(minute)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const isoOf = (day: number) => {
  const { y, m, d } = civilFromDays(day);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

/** An event's item on `day` (its start day; an all-day one on each of its days), or null when it is not that day's. */
export function itemOn(
  e: CalEvent,
  day: number,
  tz: string,
  calendar: string,
): ExternalItem | null {
  if (e.when.kind === "allday") {
    if (day < e.when.startDay || day > e.when.endDay) return null;
    return { title: e.title, start: null, end: null, external: e.id, calendar };
  }
  const s = toLocal(e.when.start, tz);
  if (s.day !== day) return null;
  const en = toLocal(e.when.end, tz);
  return {
    title: e.title,
    start: hhmm(s.minute),
    end: en.day === day ? hhmm(en.minute) : "23:59",
    external: e.id,
    calendar,
  };
}

/** At most once a minute (ms). */
const ASK_EVERY = 60_000;

export class ExternalItems {
  /** Each calendar's events as last parsed, by the copy's time: parsed again only after a new download. */
  private parsed = new Map<string, { at: number; events: CalEvent[] }>();
  /** When each was last asked for: one that fails is not asked again for every card. */
  private asked = new Map<string, number>();
  private readonly feeds: Feeds;
  private readonly tz: string;

  // No parameter properties: the server runs with Node's type stripping (write.test.ts).
  constructor(feeds: Feeds, tz: string) {
    this.feeds = feeds;
    this.tz = tz;
  }

  /** The items of `days` ("YYYY-MM-DD") from the account's calendars, in time order within each day. */
  items(
    account: number,
    calendars: readonly ExternalRef[],
    days: readonly string[],
  ): ExternalItem[] {
    const wanted = days.map(dayOf).filter((d): d is number => d !== null);
    if (!wanted.length || !calendars.length) return [];
    const from = Math.min(...wanted);
    const to = Math.max(...wanted);
    const out: ExternalItem[] = [];
    for (const c of calendars) {
      const events = this.eventsOf(account, c);
      if (!events) continue;
      for (const e of expandAll(events, from - 1, to + 1))
        for (const day of wanted) {
          const it = itemOn(e, day, this.tz, c.name);
          if (it) out.push(it);
        }
    }
    return out.sort(
      (a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.title.localeCompare(b.title),
    );
  }

  /**
   * The events that say what is sought in their name or their place, as the index does (`matching`): those with it in the
   * name first, then what comes, the soonest first, and what passed, the latest first. One that repeats is there once.
   * `missing`: the calendars there is no copy of yet, by their names.
   */
  found(
    account: number,
    calendars: readonly ExternalRef[],
    q: string,
    at: { tz: string; today: number },
  ): { events: ExternalFound[]; missing: string[] } {
    const says = matching(q);
    const missing: string[] = [];
    if (!says) return { events: [], missing };
    const hits: { e: CalEvent; calendar: string; day: number; inTitle: boolean }[] = [];
    for (const c of calendars) {
      const all = this.eventsOf(account, c);
      if (!all) missing.push(c.name);
      const here = (all ?? []).filter((e) => says(wordsOf(e).all));
      const series = new Set(here.filter((e) => e.recurrence).map((e) => e.id));
      for (const e of here) {
        // One time of a series that its calendar changed is that series.
        if (!e.recurrence && series.has(e.id.slice(0, e.id.lastIndexOf(":")))) continue;
        const inTitle = says(wordsOf(e).title);
        hits.push({ e, calendar: c.name, day: nearDay(e, at.tz, at.today), inTitle });
      }
    }
    const order = (day: number) => (day >= at.today ? day - at.today : 1e6 + at.today - day);
    const events = hits
      .sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || order(a.day) - order(b.day))
      .slice(0, MAX_FOUND_EXTERNAL)
      .map(({ e, calendar, day, inTitle }) => {
        const local = e.when.kind === "timed" ? toLocal(e.when.start, at.tz) : null;
        const id = e.recurrence
          ? `${e.id}~${day + (whenStartDay(e.when) - firstDay(e, at.tz))}`
          : e.id;
        const start = local && hhmm(local.minute);
        return { id, title: e.title, calendar, day: isoOf(day), start, inTitle };
      });
    return { events, missing };
  }

  /** Whether the account's calendars have that event now (`ext:<calendar>:<uid>`), from the copies the server has. */
  has(account: number, calendars: readonly ExternalRef[], id: string): boolean {
    const c = calendars.find((x) => x.id === externalCalendarOf(id));
    const events = c ? this.eventsOf(account, c) : null;
    return !!events && resolveOccurrence(events, id) !== null;
  }

  /**
   * `own` (the user's events) at the time of the outside events they are linked to, as Boni Calendar shows them
   * (`linkExternals`), without the outside events. With no link among them nothing is read.
   */
  linked(account: number, calendars: readonly ExternalRef[], own: CalEvent[]): CalEvent[] {
    const wanted = new Set(own.map((e) => e.external && externalCalendarOf(e.external)));
    const of = calendars.filter((c) => wanted.has(c.id));
    if (!of.length) return own;
    return this.merged(account, of, own).events.filter((e) => !isExternalId(e.id));
  }

  /**
   * `own` and what those calendars hold, each thing once, as Boni Calendar shows them together; and the calendars that
   * are not in it, since the server has no copy of them yet.
   */
  merged(
    account: number,
    calendars: readonly ExternalRef[],
    own: readonly CalEvent[],
  ): { events: readonly CalEvent[]; missing: ExternalRef[] } {
    const here = new Set<string>();
    const missing: ExternalRef[] = [];
    const all = [...own];
    for (const c of calendars) {
      const events = this.eventsOf(account, c);
      if (!events) {
        missing.push(c);
        continue;
      }
      here.add(c.id);
      for (const e of events) all.push(e);
    }
    return { events: linkExternals(all, here), missing };
  }

  /** The calendar's events from the copy the server has; none yet: asked for now, for the next time. */
  private eventsOf(account: number, c: ExternalRef): CalEvent[] | null {
    const key = `${account}:${c.id}`;
    const copy = this.feeds.peek(account, c.id, c.url);
    // An old copy serves now and is renewed for the next time: with no app open nobody else asks for it.
    const now = Date.now();
    if (now - (this.asked.get(key) ?? 0) > ASK_EVERY) {
      this.asked.set(key, now);
      this.feeds.get(account, c.id, c.url).catch(() => {});
    }
    if (!copy) return null;
    const was = this.parsed.get(key);
    if (was && was.at === copy.at) return was.events;
    const events = parseIcal(copy.text, { calendarId: c.id, defaultTz: this.tz }).events;
    this.parsed.set(key, { at: copy.at, events });
    return events;
  }
}

/** The day an event starts where he is. */
const firstDay = (e: CalEvent, tz: string) => whenStartDay(seenIn(e, tz).when);
/** The day to say of an event: its first; of one that repeats, the next that is not over or, with none, the last. */
function nearDay(e: CalEvent, tz: string, today: number): number {
  const first = firstDay(e, tz);
  if (!e.recurrence) return first;
  const own = whenStartDay(e.when);
  const span = whenEndDay(e.when) - own;
  const next = occurrenceDays(e, today - span, today + NEAR)[0];
  const day = next ?? occurrenceDays(e, today - NEAR, today).at(-1) ?? own;
  return day + first - own;
}
/** The user's own records that are one of those events, by the event's id (D-36). */
export const recordsOf = (own: readonly CalEvent[]): Map<string, string> =>
  new Map(own.flatMap((e) => (e.external ? [[occurrenceKey(e.external), e.id] as const] : [])));

export { isoOf as isoDayOf };
