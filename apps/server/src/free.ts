/**
 * «Cuándo estás libre» (docs/datos.md §12.2, D6b, task 372): the free hours of some days, worked out by code from all his
 * calendars, the ones closed to the models and the external ones too, and the text that says them, which he sends
 * himself. What that text must not say is told to him apart (`aside`). His app asks for it, and so does the
 * conversation, where no model reads the answer: beside what it may read, the hours would tell it something is hidden.
 * A connected assistant that asks gets other hours, worked out from only what it may read itself (`freeSeen`).
 */
import { codeLabel, leaf, plain, rec, ToolError, type ToolRegistry, type Val } from "@boni/agent";
import {
  type CalEvent,
  type CivilDay,
  dayInWords,
  daysAround,
  dayToIso,
  expandAll,
  freeText,
  freeTime,
  fromLocal,
  isoToDay,
  readWhen,
  takesTime,
  todayIn,
  toLocal,
  weekday,
} from "@boni/calendar";
import { branch, interfacesOf, type Roles, rolesOf } from "@boni/entities";
import { type AppLanguage, languageOf, type UserStore } from "@boni/store";
import { closedLabel } from "./automations/closed.ts";
import { type CalendarSource, storedCalendarDefs } from "./calendarStore.ts";
import { modelOf, ownEvents } from "./leftUndone.ts";
import { type DatedAsk, datedRecords } from "./observations/timeline.ts";

/** The most days at once, as «Ver unos días». */
export const MOST_FREE_DAYS = 31;
const MOST_CALENDARS = 200;
const AT = "free/prefs";
/** An hour of the day; as the end of one, 00:00 is its midnight. */
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;

/** What he chose the last time, for the next one and for the conversation. */
export interface FreePrefs {
  start: string;
  end: string;
  /** The days of the week he gives, Sunday 0. */
  days: number[];
  /** The shortest time worth saying, in minutes. */
  min: number;
  /** The calendars that say nothing of his time, by their id. */
  without: string[];
}
const FIRST: FreePrefs = {
  start: "09:00",
  end: "21:00",
  days: [0, 1, 2, 3, 4, 5, 6],
  min: 60,
  without: [],
};
const minutes = (hour: string) => Number(hour.slice(0, 2)) * 60 + Number(hour.slice(3));
const endOf = (hour: string) => minutes(hour) || 1440;

export function freePrefs(store: Pick<UserStore, "setting">): FreePrefs {
  const kept = store.setting(AT);
  return kept ? { ...FIRST, ...(JSON.parse(kept) as Partial<FreePrefs>) } : FIRST;
}

const VALID: { [K in keyof FreePrefs]: (v: unknown) => boolean } = {
  start: (v) => typeof v === "string" && HOUR.test(v),
  end: (v) => typeof v === "string" && HOUR.test(v),
  days: (v) =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 7 &&
    new Set(v).size === v.length &&
    v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  min: (v) => Number.isInteger(v) && (v as number) >= 15 && (v as number) <= 720,
  without: (v) =>
    Array.isArray(v) &&
    v.length <= MOST_CALENDARS &&
    v.every((c) => typeof c === "string" && c !== "" && c.length <= 200),
};

/** Keeps what he changed, each thing alone; false when some of it is none of these, or no hour is left. */
export function setFreePrefs(
  store: Pick<UserStore, "setting" | "setSetting">,
  body: unknown,
): boolean {
  const b = (body ?? {}) as Record<string, unknown>;
  const keys = Object.keys(b);
  if (!keys.length || !keys.every((k) => k in VALID && VALID[k as keyof FreePrefs](b[k])))
    return false;
  const next = { ...freePrefs(store), ...(b as Partial<FreePrefs>) };
  if (endOf(next.end) <= minutes(next.start)) return false;
  store.setSetting(AT, JSON.stringify(next));
  return true;
}

/** What it is worked out from. */
export interface FreeSource {
  store: UserStore;
  calendar: Pick<CalendarSource, "snapshot">;
  /** His own events with those of his external calendars, and the ones with no copy here (`ExternalItems.merged`). */
  merged: (own: CalEvent[]) => {
    events: readonly CalEvent[];
    missing: { id: string; name: string }[];
  };
  external: readonly { id: string; name: string }[];
  tz: string;
  now: number;
}
/** What is asked this time; what it does not say is as he chose the last time. */
export interface FreeAsked extends Partial<Pick<FreePrefs, "start" | "end" | "min">> {
  from: CivilDay;
  to: CivilDay;
  except?: ReadonlySet<CivilDay>;
  language?: AppLanguage;
}
export interface FreeAnswer {
  /** What he sends. */
  text: string;
  /** What only he is told, each a sentence: what lasts all day and takes no hours, and what could not be read. */
  aside: string[];
}

const ASIDE = {
  es: {
    none: "No tienes ningún calendario en Boni, así que no sé qué tienes ocupado.",
    missing: (names: string) => `No está contado, porque aún no se ha podido leer: ${names}.`,
    allDay: (day: string, title: string) =>
      `El ${day} tienes todo el día «${title}», y no quita horas.`,
    more: (n: number) => `Y ${n} más de todo el día.`,
  },
  en: {
    none: "You have no calendar in Boni, so it does not know when you are busy.",
    missing: (names: string) => `Not counted, as it could not be read yet: ${names}.`,
    allDay: (day: string, title: string) =>
      `On ${day} you have “${title}” all day, and it takes no hours.`,
    more: (n: number) => `And ${n} more that last all day.`,
  },
};
const ASIDES = 10;

/** The text and what he is told apart; null: those are not days, are over, are too many, or no hour is left in them. */
export async function freeOf(s: FreeSource, asked: FreeAsked): Promise<FreeAnswer | null> {
  const prefs = freePrefs(s.store);
  const today = todayIn(s.tz, s.now);
  const from = Math.max(asked.from, today);
  const { to } = asked;
  const start = minutes(asked.start ?? prefs.start);
  const end = endOf(asked.end ?? prefs.end);
  if (to < from || to - from >= MOST_FREE_DAYS || end <= start) return null;
  const snap = await s.calendar.snapshot();
  const without = new Set(prefs.without);
  const counts = (e: CalEvent) => !without.has(e.calendarId);
  // Before they join too: one of a calendar that does not count would take the place of the outside event it is linked to.
  const { events, missing } = s.merged(ownEvents(modelOf(snap, s.tz), snap.rows).filter(counts));
  const counted = events.filter(counts);
  const { free, allDay } = freeTime(expandAll(counted, ...daysAround(from, to)), {
    from,
    to,
    start,
    end,
    days: prefs.days,
    ...(asked.except ? { except: asked.except } : {}),
    min: asked.min ?? prefs.min,
    now: s.now,
    tz: s.tz,
  });
  const own = languageOf(s.store);
  const say = ASIDE[own];
  const more = allDay.length - ASIDES;
  return {
    text: freeText(free, from, to, asked.language ?? own),
    aside: [
      ...(snap.views.length || s.external.length ? [] : [say.none]),
      ...(missing.length ? [say.missing(missing.map((c) => c.name).join(", "))] : []),
      ...allDay
        .slice(0, ASIDES)
        .map(({ day, title }) => say.allDay(dayInWords(day, own), title || "…")),
      ...(more > 0 ? [say.more(more)] : []),
    ],
  };
}

/**
 * Whether an event with an hour takes him now, in the calendars that count for «Cuándo estás libre» (calls.ts). One from
 * outside that has not been read yet may have it: he is taken. `leaving`: one that ends within so long does not count, as
 * he has just left it.
 */
export async function busyNow(s: FreeSource, leaving = 0): Promise<boolean> {
  const { now, tz } = s;
  const snap = await s.calendar.snapshot();
  const without = new Set(freePrefs(s.store).without);
  const counts = (e: CalEvent) => !without.has(e.calendarId);
  const { events, missing } = s.merged(ownEvents(modelOf(snap, tz), snap.rows).filter(counts));
  if (missing.some((c) => !without.has(c.id))) return true;
  const today = todayIn(tz, now);
  return expandAll(events.filter(counts), ...daysAround(today, today)).some(
    ({ when, ...e }) =>
      takesTime(e) && when.kind === "timed" && when.start <= now && now + leaving < when.end,
  );
}

/** What an assistant is told of the hours he has free, from what it may read alone. */
export interface FreeSeen {
  /** Each day looked at, with its free hours, «09:00-12:00»; none: nothing is left of it. */
  days: { day: string; free: string[] }[];
  /** The hours of the day looked between, and the shortest time said. */
  between: string;
  minutes: number;
  /** Days asked for that fall on a day of the week he does not give. */
  not_given?: string[];
  /** The collections whose calendars were counted: a split one is here with any of its parts, or none, chosen. */
  counted: string[];
}
const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

type Busy = Parameters<typeof freeTime>[0][number];
type RowValues = Parameters<typeof readWhen>[1];

/**
 * The hours a record takes by its fields alone: one of a collection with a field kept from who asks, which its calendar
 * does not place (D-100). When no field says its end, whether there is none or it is kept, or the one it says is before
 * it begins (its end day is kept), the rest of the day is not said to be free. `also`: its calendar's fields for the
 * event's own zone and for a whole day, when who asks reads them.
 */
function byRoles(
  roles: Roles,
  v: RowValues,
  tz: string,
  also: { timezone?: string; allDay?: string; home?: string },
): Busy[] {
  const ends = roles.endTime ?? roles.end;
  const w = roles.date
    ? {
        kind: "split" as const,
        date: roles.date,
        ...(roles.time ? { startTime: roles.time } : {}),
        ...(roles.endTime ? { endTime: roles.endTime } : {}),
        ...(roles.endDate ? { endDate: roles.endDate } : {}),
        ...(also.allDay ? { allDay: also.allDay } : {}),
        ...(also.timezone ? { timezone: also.timezone } : {}),
      }
    : roles.start && {
        kind: "range" as const,
        start: roles.start,
        ...(roles.end ? { end: roles.end } : {}),
        ...(also.timezone ? { timezone: also.timezone } : {}),
      };
  const when = w ? readWhen(w, v, also.home ?? tz) : null;
  if (!when) return [];
  if (when.kind === "timed" && (!ends || when.end <= when.start)) {
    const last = (roles.endDate ? isoToDay(v[roles.endDate]) : null) ?? 0;
    const day = Math.max(toLocal(when.start, tz).day, last);
    when.end = fromLocal(day + 1, 0, tz);
  }
  return [{ title: "", when, isTask: !!roles.done, done: !!roles.done && v[roles.done] === true }];
}

/**
 * When he is free as an assistant may know it (DT-55): worked out from the very records `timeline` gives it
 * (`datedRecords`), so it says nothing they do not. What it may not read is not counted, nor said to be missing: the tool
 * always warns of it, there is something or not. Null as `freeOf`.
 */
export async function freeSeen(
  o: DatedAsk & {
    now: number;
    /** Whether who asks reads a collection as any other, and not only that it exists. */
    open: (type: string) => boolean;
  },
  asked: Omit<FreeAsked, "language" | "except">,
): Promise<FreeSeen | null> {
  const { tz, now } = o;
  const prefs = freePrefs(o.base);
  const from = Math.max(asked.from, todayIn(tz, now));
  const { to } = asked;
  const start = minutes(asked.start ?? prefs.start);
  const end = endOf(asked.end ?? prefs.end);
  if (to < from || to - from >= MOST_FREE_DAYS || end <= start) return null;
  const schema = o.store.schema();
  const without = new Set(prefs.without);
  // The collections with a calendar that counts, by the definitions alone and never by the records: a split one gets a
  // calendar more by a value who asks may not read (D-100). One with no condition holds its own collection only.
  const defs = storedCalendarDefs(o.base).filter((d) => d.split || !without.has(String(d.raw.id)));
  const counting = new Map(
    defs.flatMap((d) =>
      (d.split || d.where ? branch(schema, d.type) : [d.type]).map((t) => [t, d.raw] as const),
    ),
  );
  // As `timeline`: with no day it may read, none of its records is placed, so it is not said to be counted.
  const types = o.types.filter(
    (t) =>
      counting.has(t.id) && o.open(t.id) && interfacesOf(rolesOf(schema, t.id)).includes("dated"),
  );
  const { found } = await datedRecords({ ...o, types }, from, to);
  const events = found.flatMap(({ d, s }): Busy[] => {
    if (!counting.has(s.entity.type)) return [];
    if (d.event) return without.has(d.event.calendarId) ? [] : [d.event];
    const { type, values } = s.entity;
    const raw = counting.get(type) as { tz?: string; mapping?: { when?: Record<string, unknown> } };
    const seen = (column: string) => {
      const c = raw.mapping?.when?.[column];
      const f = schema.types[type]?.fields.find((x) => x.id === c || x.key === c);
      return f && !f.hidden && !f.archived ? { [column]: f.id } : {};
    };
    const also = { ...seen("timezone"), ...seen("allDay"), ...(raw.tz ? { home: raw.tz } : {}) };
    return byRoles(rolesOf(schema, type), values as RowValues, tz, also);
  });
  const min = asked.min ?? prefs.min;
  const { free } = freeTime(events, { from, to, start, end, days: prefs.days, min, now, tz });
  const hours = new Map(
    free.map((d) => [d.day, d.spans.map((s) => `${clock(s.start)}-${clock(s.end)}`)]),
  );
  const all = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const given = (day: CivilDay) => prefs.days.includes(weekday(day));
  const left = all.filter((day) => !given(day)).map(dayToIso);
  return {
    days: all.filter(given).map((day) => ({ day: dayToIso(day), free: hours.get(day) ?? [] })),
    between: `${clock(start)}-${clock(end)}`,
    minutes: min,
    ...(left.length ? { not_given: left } : {}),
    counted: types.map((t) => t.name),
  };
}

const known = (v: string | null, is: (v: unknown) => boolean) => v === null || is(v);

/** What his app asks (GET /api/data/free): the days in the query, or none for only what there is to choose. */
export async function freeView(s: FreeSource, query: URLSearchParams) {
  const [from, to] = [query.get("from"), query.get("to")];
  const days = from && to ? [isoToDay(from), isoToDay(to)] : null;
  if (days && (days[0] === null || days[1] === null)) return null;
  const answer = days ? await freeOf(s, { from: days[0] as number, to: days[1] as number }) : null;
  if (days && !answer) return null;
  const { views, collections } = await s.calendar.snapshot();
  const names = new Map(collections.map((c) => [c.id, c.name]));
  const calendars = [
    ...views.map((v) => ({ id: v.id, name: names.get(v.collectionId) ?? "" })),
    ...s.external.map((c) => ({ id: c.id, name: c.name })),
  ];
  return { ...(answer ?? { text: null, aside: [] }), prefs: freePrefs(s.store), calendars };
}

/** Whether what is asked of the hours this time can be: an hour of the day, and a number of minutes. */
export const freeAskable = (k: "start" | "end" | "min", v: unknown): boolean => VALID[k](v);

/** What the server gives the action (`ToolDef.service` "free"). */
export interface FreeService {
  free: (asked: FreeAsked) => Promise<FreeAnswer | null>;
  tz: string;
  now: () => number;
}
const serviceOf = (s: unknown): FreeService => {
  if (!s || typeof s !== "object" || !("free" in s)) throw new ToolError("not-available");
  return s as FreeService;
};
/** For him alone: no model reads it, not even the one that asked for it (docs/datos.md DT-55). */
const his = closedLabel({ ...codeLabel("free"), sensitivity: "personal" });

export function withFreeActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "calendar.free",
    icon: "CalendarClock",
    effect: "read",
    area: "data",
    service: "free",
    wide: true,
    onlyShown: ["text"],
    title: "Ver cuándo está libre",
    describe: `The text that says when he is free on some days (at most ${MOST_FREE_DAYS}), for him to send to somebody («dile a Marta cuándo puedo quedar la semana que viene»): text, the days with their hours and nothing of what he has, and aside, what only he is told ("" when there is nothing). You get both as handles: you never see his hours, so say none. It counts all his calendars, with the hours, days and calendars he chose in «Cuándo estás libre». You send nothing: he copies the text`,
    args: {
      from: { role: "value", required: true, describe: '"YYYY-MM-DD" or "today"' },
      to: { role: "value", describe: "the last day, included (default: that one day)" },
      start: {
        role: "value",
        describe: "from this hour of each day (HH:MM), only when he says it",
      },
      end: { role: "value", describe: "to this hour of each day (HH:MM), only when he says it" },
      except: {
        role: "value",
        describe: "days to leave out, YYYY-MM-DD, one or several with commas between",
      },
      minutes: { role: "value", describe: "the shortest time worth saying, only when he says it" },
      language: { role: "value", describe: '"es" or "en", when the other person needs that one' },
    },
    async run(c, a) {
      const s = serviceOf(c.service);
      const today = todayIn(s.tz, s.now());
      const said = (v: Val | undefined) => {
        const x = v ? plain(v) : null;
        if (x === null || x === "") return null;
        if (typeof x !== "string" && typeof x !== "number") throw new ToolError("bad-argument");
        return String(x);
      };
      const day = (x: string) => (x === "today" ? today : isoToDay(x));
      const from = day(said(a.from) ?? "");
      const last = said(a.to);
      const to = last ? day(last) : from;
      const except = (said(a.except) ?? "").split(",").flatMap((x) => (x.trim() ? [x.trim()] : []));
      const out = except.map(day);
      if (from === null || to === null || out.includes(null)) throw new ToolError("bad-days");
      if (to - from >= MOST_FREE_DAYS) throw new ToolError("too-many-days");
      const [start, end, language] = [said(a.start), said(a.end), said(a.language)];
      const min = a.minutes === undefined ? null : Number(said(a.minutes));
      if (
        !known(start, VALID.start) ||
        !known(end, VALID.end) ||
        !(min === null || VALID.min(min)) ||
        !(language === null || language === "es" || language === "en")
      )
        throw new ToolError("bad-argument");
      const r = await s.free({
        from,
        to,
        except: new Set(out as CivilDay[]),
        ...(start ? { start } : {}),
        ...(end ? { end } : {}),
        ...(min === null ? {} : { min }),
        ...(language ? { language } : {}),
      });
      if (!r) throw new ToolError("bad-days");
      return rec({ text: leaf(r.text, his), aside: leaf(r.aside.join("\n"), his) }, his);
    },
  });
  return r;
}
