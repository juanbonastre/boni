/**
 * When he is free (docs/datos.md §12.2, DT-55): the hours of some days nothing of his calendars takes, and the text that
 * says them to somebody else. Code works both out, never a model. The text has days and hours and nothing more: not what
 * takes the rest, whose calendar it is in, nor that anything was left out.
 */
import type { CalEvent } from "./model.ts";
import {
  type CivilDay,
  civilFromDays,
  formatMinute,
  type Locale,
  monthNames,
  toLocal,
  weekday,
  weekdayNames,
} from "./time.ts";

/** Hours of a day, in minutes since its midnight. */
export interface FreeSpan {
  start: number;
  end: number;
}
export interface FreeDay {
  day: CivilDay;
  spans: FreeSpan[];
}
export interface FreeAsk {
  /** First and last day, both in. */
  from: CivilDay;
  to: CivilDay;
  /** The hours of the day he gives, in minutes since midnight. */
  start: number;
  end: number;
  /** The days of the week he gives, as `weekday` counts them (Sunday 0). */
  days: readonly number[];
  /** Days left out this time. */
  except?: ReadonlySet<CivilDay>;
  /** The shortest time worth saying, in minutes. */
  min: number;
  now: number;
  tz: string;
}

/** Every time begins and ends on one of these minutes, so nobody reads «desde las 10:07». */
const STEP = 15;

/** Whether an event takes its hours: not one that is done, nor one its calendar says leaves him free. */
export const takesTime = (e: Pick<CalEvent, "transparent" | "isTask" | "done">): boolean =>
  !e.transparent && !(e.isTask && e.done);

/**
 * The free hours of each day asked for that has any, out of `events` (already one per day it falls on). What lasts all
 * day takes no hours, as in any calendar, and is given apart for him to look at.
 */
export function freeTime(
  events: readonly Pick<CalEvent, "title" | "when" | "transparent" | "isTask" | "done">[],
  ask: FreeAsk,
): { free: FreeDay[]; allDay: { day: CivilDay; title: string }[] } {
  const { from, to, tz } = ask;
  const asked = (day: CivilDay) => ask.days.includes(weekday(day)) && !ask.except?.has(day);
  const busy = new Map<CivilDay, FreeSpan[]>();
  const allDay: { day: CivilDay; title: string }[] = [];
  for (const e of events) {
    if (!takesTime(e)) continue;
    const timed = e.when.kind === "timed";
    const [s, n] =
      e.when.kind === "timed"
        ? [toLocal(e.when.start, tz), toLocal(e.when.end, tz)]
        : [
            { day: e.when.startDay, minute: 0 },
            { day: e.when.endDay, minute: 0 },
          ];
    for (let day = Math.max(from, s.day); day <= Math.min(to, n.day); day++) {
      if (!asked(day)) continue;
      if (!timed) {
        allDay.push({ day, title: e.title });
        continue;
      }
      const span = { start: day > s.day ? 0 : s.minute, end: day < n.day ? 1440 : n.minute };
      if (span.end <= span.start) continue;
      const had = busy.get(day);
      if (had) had.push(span);
      else busy.set(day, [span]);
    }
  }
  const now = toLocal(ask.now, tz);
  const free: FreeDay[] = [];
  for (let day = Math.max(from, now.day); day <= to; day++) {
    if (!asked(day)) continue;
    const spans: FreeSpan[] = [];
    let at = day === now.day ? Math.max(ask.start, now.minute) : ask.start;
    const until = (end: number) => {
      const span = { start: Math.ceil(at / STEP) * STEP, end: Math.floor(end / STEP) * STEP };
      if (span.end - span.start >= Math.max(STEP, ask.min)) spans.push(span);
    };
    for (const b of (busy.get(day) ?? []).sort((x, y) => x.start - y.start)) {
      if (b.start >= ask.end) break;
      until(b.start);
      at = Math.max(at, b.end);
    }
    until(ask.end);
    if (spans.length) free.push({ day, spans });
  }
  allDay.sort((a, b) => a.day - b.day || a.title.localeCompare(b.title));
  return { free, allDay };
}

/** «lunes 4 de enero». */
export function dayInWords(day: CivilDay, lang: Locale): string {
  const { m, d } = civilFromDays(day);
  const week = weekdayNames(lang, "long")[weekday(day)] ?? "";
  const month = monthNames(lang, "long")[m - 1] ?? "";
  return lang === "es" ? `${week} ${d} de ${month}`.toLowerCase() : `${week} ${d} ${month}`;
}

const both = (parts: string[], and: string) =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)}`;

/** The text he sends: a line per day with its hours, or that there is none between those days. */
export function freeText(free: readonly FreeDay[], from: CivilDay, to: CivilDay, lang: Locale) {
  const es = lang === "es";
  const hour = (m: number) => formatMinute(m, true).replace(/^0/, "");
  if (!free.length) {
    const [a, b] = [dayInWords(from, lang), dayInWords(to, lang)];
    if (from === to)
      return es ? `El ${a} no tengo ningún rato libre.` : `I have no free time on ${a}.`;
    return es
      ? `Del ${a} al ${b} no tengo ningún rato libre.`
      : `I have no free time from ${a} to ${b}.`;
  }
  const lines = free.map(({ day, spans }) => {
    const hours = spans.map((s) =>
      es ? `de ${hour(s.start)} a ${hour(s.end)}` : `${hour(s.start)} to ${hour(s.end)}`,
    );
    return `- ${dayInWords(day, lang)}: ${both(hours, es ? "y" : "and")}`;
  });
  return [es ? "Puedo quedar:" : "I'm free:", ...lines].join("\n");
}
