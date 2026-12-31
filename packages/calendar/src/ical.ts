import { parseRule } from "./codec.ts";
import { FeedZones, offsetOf, type ZoneText } from "./icalZones.ts";
import type { CalEvent, Recurrence, When } from "./model.ts";
import { plainText } from "./plainText.ts";
import { occurrenceDays } from "./recurrence.ts";
import { byMonth, isMonthDay } from "./rule.ts";
import { shiftWhenByDays, whenStartDay } from "./shift.ts";
import { likeTitle } from "./text.ts";
import { type CivilDay, civilFromDays, daysFromCivil, fromLocal, MS_DAY, toLocal } from "./time.ts";

/**
 * Reads an iCalendar feed (RFC 5545, as Google Calendar and others publish it at an "iCal address")
 * into read-only calendar events. Supported: VEVENT with DTSTART / DTEND or DURATION (date, local time
 * with TZID, floating or UTC), SUMMARY, LOCATION, DESCRIPTION, RRULE (the subset `ruleOf` follows),
 * EXDATE, RDATE, RECURRENCE-ID (a changed occurrence becomes its own event), STATUS:CANCELLED and SEQUENCE (of an
 * event said more than once, its last version). A zone may be named or described in any way `icalZones.ts` knows. A rule
 * outside the subset (e.g. "the last working day") keeps only its first occurrence and is counted in
 * `unsupported`, so nothing is silently wrong. A feed comes from outside: reading one takes time and memory in
 * proportion to its length, whatever it holds (A-55).
 */
export interface IcalResult {
  /** X-WR-CALNAME, when the feed has one. */
  name: string | null;
  events: CalEvent[];
  /** Repeating events whose rule could not be repeated (shown once). */
  unsupported: number;
}

/** The properties of an event that are read; the rest are not kept. */
const READ = new Set(
  "DTSTART DTEND DURATION SUMMARY LOCATION DESCRIPTION RRULE EXDATE RDATE RECURRENCE-ID STATUS TRANSP SEQUENCE UID CREATED LAST-MODIFIED DTSTAMP".split(
    " ",
  ),
);
/** Properties kept of one feed, at most: some 50,000 events. */
const PROPS_MAX = 500_000;
/** The name and the parameters of a property, at most: those read are a few words. */
const HEAD_MAX = 4096;
/** Days the events of one feed may add one by one, and days of its series looked through for one said twice (A-55). */
const RDATES_MAX = 20_000;
const LOOKED_MAX = 1_000_000;
/** The last day and instant an event may end: past them no calendar can say the date. */
const LAST_DAY = daysFromCivil(9999, 12, 31);
const LAST_MS = LAST_DAY * MS_DAY;

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Joins folded lines (a line starting with a space or tab continues the previous one). */
function unfold(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if ((raw.startsWith(" ") || raw.startsWith("\t")) && out.length > 0) {
      out[out.length - 1] += raw.slice(1);
    } else if (raw !== "") {
      out.push(raw);
    }
  }
  return out;
}

/** `NAME;PARAM=a;Q="x:y":value` (a colon inside a quoted parameter is not the separator). */
function parseLine(line: string): Prop | null {
  let i = 0;
  let quoted = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ":" && !quoted) break;
  }
  if (i >= line.length || i > HEAD_MAX) return null;
  const [name = "", ...rawParams] = line.slice(0, i).split(";");
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}

const unescapeText = (s: string): string =>
  s.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));

type Stamp = { kind: "date"; day: CivilDay } | { kind: "time"; ms: number; tz: string };

/** A DATE or DATE-TIME value. Times keep the zone they are written in (or `defaultTz`). */
function parseStamp(
  value: string,
  params: Record<string, string>,
  defaultTz: string,
  zones: FeedZones,
): Stamp | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const day = daysFromCivil(Number(m[1]), Number(m[2]), Number(m[3]));
  if (params.VALUE === "DATE" || m[4] === undefined) return { kind: "date", day };
  const minute = Number(m[4]) * 60 + Number(m[5]) + Number(m[6] ?? 0) / 60;
  const tz = (params.TZID && zones.of(params.TZID, defaultTz)) || defaultTz;
  if (m[7] === "Z") return { kind: "time", ms: day * MS_DAY + minute * 60_000, tz };
  return { kind: "time", ms: fromLocal(day, minute, tz), tz };
}

/** "PT1H30M", "P1D", "P1W" (and a leading minus) in milliseconds. */
function parseDuration(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim(),
  );
  if (!m) return null;
  const n = (i: number) => Number(m[i] ?? 0);
  const ms = (((n(2) * 7 + n(3)) * 24 + n(4)) * 60 + n(5)) * 60_000 + n(6) * 1000;
  return m[1] === "-" ? -ms : ms;
}

/** The day an EXDATE or RECURRENCE-ID points at, in the event's own zone. */
function stampDay(s: Stamp, tz: string): CivilDay {
  return s.kind === "date" ? s.day : toLocal(s.ms, tz).day;
}

/** A property of a `VTIMEZONE` or of one of its clocks, put in its place. */
function describe(z: ZoneText, part: string | null, p: Prop): void {
  const clocks = part === "STANDARD" ? z.standard : part === "DAYLIGHT" ? z.daylight : null;
  if (!part) {
    if (p.name === "TZID") z.id = p.value.trim();
    else if (p.name === "X-LIC-LOCATION") z.location = p.value.trim();
    return;
  }
  const c = clocks?.at(-1);
  if (!c) return;
  if (p.name === "DTSTART") c.start = p.value.trim();
  else if (p.name === "TZOFFSETTO") c.offset = offsetOf(p.value);
  else if (p.name === "RRULE") c.rule = p.value;
}

/**
 * A feed's rule as one `expandAll` repeats, or null when it cannot: a part left aside («the last working day», «every
 * Tuesday of October») would put the event on days that are not its own, so a rule is taken only when every part is followed.
 */
function ruleOf(value: string, when: When, tz: string): Recurrence | null {
  const rule = parseRule(value);
  if (!rule) return null;
  const parts = new Map(
    value.split(";").map((p) => {
      const [name = "", v = ""] = p.split("=");
      return [name.trim().toUpperCase(), v.trim()] as const;
    }),
  );
  const start =
    when.kind === "timed" ? toLocal(when.start, tz) : { day: when.startDay, minute: undefined };
  const { m, d } = civilFromDays(start.day);
  // Said again as the event's own start says it («BYMONTH=10» of one that begins in October), a part adds nothing.
  const says = (name: string, n: number | undefined) =>
    !parts.has(name) ||
    (n !== undefined && parts.get(name) !== "" && Number(parts.get(name)) === n);
  const minute = start.minute;
  const left = ["BYYEARDAY", "BYWEEKNO", "BYSECOND", ...(byMonth(rule) ? [] : ["BYSETPOS"])];
  if (left.some((p) => parts.has(p) && Number(parts.get(p)) !== 0)) return null;
  if (
    !says("BYHOUR", minute && Math.floor(minute / 60)) ||
    !says("BYMINUTE", minute && minute % 60)
  )
    return null;
  if (!says("BYMONTH", rule.freq === "yearly" ? m : undefined)) return null;
  // The last day of each month is what the 31st becomes in the shorter ones.
  const last = rule.freq === "monthly" && d === 31;
  const lastSaid = parts.get("BYMONTHDAY") === "-1";
  if (last && lastSaid) delete rule.on;
  if (
    !rule.on &&
    !says("BYMONTHDAY", rule.freq === "monthly" || rule.freq === "yearly" ? d : undefined) &&
    !(last && lastSaid)
  )
    return null;
  if (rule.freq === "yearly" && parts.has("BYMONTHDAY") && !parts.has("BYMONTH")) return null;
  if (byMonth(rule)) {
    // One that begins on another day has an event more than its rule says.
    if (!isMonthDay(rule, start.day)) return null;
  } else if (rule.byWeekday && rule.freq !== "weekly") {
    // Every day of those weekdays is the weekly rule; «every Tuesday of the month» is not one of ours.
    if (rule.freq !== "daily" || rule.interval !== 1) return null;
    rule.freq = "weekly";
  }
  // Told by a day the shorter months lack, those have none.
  if (
    d > 28 &&
    !byMonth(rule) &&
    (rule.freq === "monthly" || rule.freq === "yearly") &&
    !(last && lastSaid)
  )
    rule.skips = true;
  // An end at an instant is the last day whose occurrence has begun by then, by the event's clock and not by UTC's.
  const until = parts.get("UNTIL") ?? "";
  if (rule.until != null && when.kind === "timed" && until.includes("T")) {
    const s = parseStamp(until, {}, tz, new FeedZones());
    if (s?.kind !== "time") return null;
    const end = toLocal(s.ms, tz);
    rule.until = end.minute < (start.minute ?? 0) ? end.day - 1 : end.day;
  }
  return rule;
}

interface RawEvent {
  props: Prop[];
}

function get(e: RawEvent, name: string): Prop | undefined {
  return e.props.find((p) => p.name === name);
}

function whenOf(e: RawEvent, defaultTz: string, zones: FeedZones): When | null {
  const dtstart = get(e, "DTSTART");
  if (!dtstart) return null;
  const start = parseStamp(dtstart.value, dtstart.params, defaultTz, zones);
  if (!start) return null;
  const dtend = get(e, "DTEND");
  const end = dtend ? parseStamp(dtend.value, dtend.params, defaultTz, zones) : null;
  const durProp = get(e, "DURATION");
  const dur = durProp ? parseDuration(durProp.value) : null;
  if (start.kind === "date") {
    // DTEND of an all-day event is exclusive; without it the event lasts one day.
    let last = start.day;
    if (end?.kind === "date") last = Math.max(start.day, end.day - 1);
    else if (dur !== null) last = start.day + Math.max(1, Math.round(dur / MS_DAY)) - 1;
    return { kind: "allday", startDay: start.day, endDay: Math.min(last, LAST_DAY) };
  }
  let endMs = start.ms;
  if (end?.kind === "time") endMs = end.ms;
  else if (dur !== null) endMs = start.ms + dur;
  endMs = Math.max(Math.min(endMs, LAST_MS), start.ms);
  return { kind: "timed", start: start.ms, end: endMs, tz: start.tz };
}

/**
 * One version of each event: a feed may hold an event as it was and as it is now, or twice the same. The last
 * `SEQUENCE` counts, and of those that begin at once the last written. Two that begin apart under one identifier, in one
 * version or with titles that are not alike, are two events of a service that gives them all the same: each stays, with
 * an id that says its start, whatever the order they come in (the only series of them keeps the identifier alone, which
 * is what its changed days name).
 */
function lastVersions(raw: readonly RawEvent[]): { e: RawEvent; uid: string }[] {
  const groups = new Map<string, RawEvent[]>();
  let anon = 0;
  for (const e of raw) {
    const uid = get(e, "UID")?.value.trim() || `anon-${anon++}`;
    const key = `${uid}\n${get(e, "RECURRENCE-ID")?.value.trim() ?? ""}`;
    const g = groups.get(key);
    if (g) g.push(e);
    else groups.set(key, [e]);
  }
  const out: { e: RawEvent; uid: string }[] = [];
  for (const [key, all] of groups) {
    const [uid = "", day] = key.split("\n");
    if (all.length === 1) {
      out.push({ e: all[0] as RawEvent, uid });
      continue;
    }
    const version = (e: RawEvent) => Number(get(e, "SEQUENCE")?.value) || 0;
    const written = (e: RawEvent) =>
      stampMs((get(e, "LAST-MODIFIED") ?? get(e, "DTSTAMP"))?.value.trim());
    const last = all.reduce((n, e) => Math.max(n, version(e)), 0);
    const title = (e: RawEvent) => unescapeText(get(e, "SUMMARY")?.value ?? "");
    const now = [...new Set(all.filter((e) => version(e) === last).map(title))].slice(0, 100);
    const byStart = new Map<string, RawEvent>();
    for (const e of all) {
      // An event as it was, by its title; one that says no title is any.
      const was = title(e);
      if (
        version(e) !== last &&
        (day || now.some((n) => !n || !was || n === was || likeTitle(n, was)))
      )
        continue;
      // A changed day of a series is one, wherever it goes.
      const start = day ? "" : (get(e, "DTSTART")?.value.trim() ?? "");
      const same = byStart.get(start);
      const newer =
        !same ||
        version(e) > version(same) ||
        (version(e) === version(same) && written(e) >= written(same));
      if (newer) byStart.set(start, e);
    }
    const series = [...byStart.values()].filter((e) => get(e, "RRULE"));
    for (const [start, e] of byStart) {
      const alone = byStart.size === 1 || (series.length === 1 && series[0] === e);
      out.push({ e, uid: alone ? uid : `${uid}@${start}` });
    }
  }
  return out;
}

const stampMs = (v: string | undefined): number => {
  const m = v && /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(v);
  if (!m) return 0;
  const [y, mo, d, h, mi, sec] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return Date.UTC(y, mo - 1, d, h, mi, sec);
};

/**
 * The days `ev` adds one by one (RDATE), each an event on its own (`<id>:<day>`, as a changed occurrence): those the
 * series does not have already, less the ones taken out. `left` is what the whole feed may still add and look at.
 */
function extraDays(
  e: RawEvent,
  ev: CalEvent,
  tz: string,
  calTz: string,
  zones: FeedZones,
  left: { days: number; looked: number },
): CalEvent[] {
  if (left.days <= 0 || !get(e, "RDATE")) return [];
  const said = (name: string) =>
    e.props
      .filter((p) => p.name === name)
      .flatMap((p) =>
        p.value
          .split(",", RDATES_MAX)
          .flatMap((v) => parseStamp(v.split("/")[0] ?? "", p.params, calTz, zones) ?? []),
      );
  const added = said("RDATE").slice(0, left.days);
  left.days -= added.length;
  const key = (s: Stamp) => (s.kind === "date" ? `d${s.day}` : `t${s.ms}`);
  const out = new Set(said("EXDATE").map(key));
  const first = whenStartDay(ev.when);
  const days = added.map((s) => stampDay(s, tz));
  const range = days.reduce<[CivilDay, CivilDay]>(
    ([a, b], d) => [Math.min(a, d), Math.max(b, d)],
    [first, first],
  );
  if (ev.recurrence) left.looked -= range[1] - range[0];
  const own = new Set(ev.recurrence && left.looked > 0 ? occurrenceDays(ev, ...range) : [first]);
  const made = new Map<string, CalEvent>();
  for (const [i, s] of added.entries()) {
    const day = days[i] as CivilDay;
    if (out.has(key(s)) || out.has(`d${day}`)) continue;
    const moved = shiftWhenByDays(ev.when, day - first);
    const timed = s.kind === "time" && moved.kind === "timed" && s.ms !== moved.start;
    if (!timed && own.has(day)) continue;
    const when: When = timed
      ? { ...moved, start: s.ms, end: s.ms + moved.end - moved.start }
      : moved;
    // Two hours of one day are two events.
    const id = timed ? `${ev.id}:${day}.${toLocal(s.ms, tz).minute}` : `${ev.id}:${day}`;
    const { recurrence: _rule, exdates: _out, ...rest } = ev;
    made.set(id, { ...rest, id, when });
  }
  return [...made.values()];
}

/**
 * Parses `text` into events of calendar `calendarId`. Ids are `ext:<calendarId>:<UID>` (a changed
 * occurrence adds `:<day>`), stable across refreshes so selection and caches survive them.
 */
export function parseIcal(
  text: string,
  opts: { calendarId: string; defaultTz: string },
): IcalResult {
  const { calendarId, defaultTz } = opts;
  let name: string | null = null;
  let zoneName = "";
  const raw: RawEvent[] = [];
  const zones = new FeedZones();
  let zone: ZoneText | null = null;
  let part: string | null = null;
  let kept = 0;
  let current: RawEvent | null = null;
  let depth = 0; // nesting inside the current VEVENT (VALARM...)
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (!p) continue;
    // A description left open does not swallow the events after it.
    if (zone && p.name === "BEGIN" && p.value.trim().toUpperCase() === "VEVENT") zone = null;
    if (zone) {
      const what = p.value.trim().toUpperCase();
      if (p.name === "END" && what === "VTIMEZONE") {
        zones.describe(zone);
        zone = null;
      } else if (p.name === "BEGIN") {
        part = what;
        const clocks =
          what === "STANDARD" ? zone.standard : what === "DAYLIGHT" ? zone.daylight : null;
        clocks?.push({ start: "", offset: null, rule: "" });
      } else if (p.name === "END") part = null;
      else describe(zone, part, p);
      continue;
    }
    if (p.name === "BEGIN" && !current && p.value.trim().toUpperCase() === "VTIMEZONE") {
      zone = { id: "", location: "", standard: [], daylight: [] };
      part = null;
      continue;
    }
    if (p.name === "BEGIN") {
      if (p.value.toUpperCase() === "VEVENT" && !current) {
        current = { props: [] };
        depth = 0;
      } else if (current) depth++;
      continue;
    }
    if (p.name === "END") {
      if (current && depth > 0) depth--;
      else if (current && p.value.toUpperCase() === "VEVENT") {
        raw.push(current);
        current = null;
      }
      continue;
    }
    if (current) {
      if (depth === 0 && READ.has(p.name) && kept++ < PROPS_MAX) current.props.push(p);
    } else if (p.name === "X-WR-CALNAME") name = unescapeText(p.value);
    else if (p.name === "X-WR-TIMEZONE") zoneName = p.value.trim();
  }
  const calTz = (zoneName && zones.of(zoneName, defaultTz)) || defaultTz;

  /** Each series by its UID: where it is in `events`, and the days taken out of it. */
  const masters = new Map<string, { at: number; out: Set<CivilDay> }>();
  /** Those shown once, by their UID: where each is in `events`, and its day. */
  const once = new Map<string, { at: number; day: CivilDay }>();
  const overrides: { uid: string; at: Stamp | null; tz: string; ev: CalEvent | null }[] = [];
  /** The zone each series counts its days in, by its UID. */
  const zoneOf = new Map<string, string>();
  /** Where in `events` the days a series adds one by one are, by their id. */
  const added = new Map<string, number>();
  const left = { days: RDATES_MAX, looked: LOOKED_MAX };
  const events: CalEvent[] = [];
  let unsupported = 0;
  let anon = 0;

  for (const { e, uid } of lastVersions(raw)) {
    let when = whenOf(e, calTz, zones);
    if (!when) continue;
    const cancelled = get(e, "STATUS")?.value.trim().toUpperCase() === "CANCELLED";
    const recId = get(e, "RECURRENCE-ID");
    // A series written in UTC repeats by UTC's clock, which never changes: so does its hour elsewhere (RFC 5545).
    const inUtc = /Z\s*$/.test(get(e, "DTSTART")?.value ?? "");
    if (when.kind === "timed" && inUtc && !recId && get(e, "RRULE")) when = { ...when, tz: "UTC" };
    const tz = when.kind === "timed" ? when.tz : calTz;
    if (!recId && !cancelled) zoneOf.set(uid, tz);
    const base: CalEvent = {
      id: `ext:${calendarId}:${uid}`,
      calendarId,
      title: unescapeText(get(e, "SUMMARY")?.value ?? ""),
      when,
      location: unescapeText(get(e, "LOCATION")?.value ?? ""),
      // Google's editor and others write it as HTML.
      description: plainText(unescapeText(get(e, "DESCRIPTION")?.value ?? "")),
      props: {},
      ...(get(e, "TRANSP")?.value.trim().toUpperCase() === "TRANSPARENT"
        ? { transparent: true as const }
        : {}),
      isTask: false,
      done: false,
      created: stampMs(get(e, "CREATED")?.value),
      updated: stampMs(get(e, "LAST-MODIFIED")?.value ?? get(e, "DTSTAMP")?.value),
    };
    if (recId) {
      overrides.push({
        uid,
        at: parseStamp(recId.value, recId.params, calTz, zones),
        tz,
        ev: cancelled ? null : base,
      });
      continue;
    }
    if (cancelled) continue;
    const rrule = get(e, "RRULE");
    const extra = () => {
      for (const ev of extraDays(e, events.at(-1) as CalEvent, tz, calTz, zones, left)) {
        added.set(ev.id, events.length);
        events.push(ev);
      }
    };
    if (rrule) {
      const rule = ruleOf(rrule.value, when, tz);
      if (rule) {
        const exdates: CivilDay[] = [];
        for (const ex of e.props.filter((p) => p.name === "EXDATE")) {
          for (const v of ex.value.split(",")) {
            const s = parseStamp(v, ex.params, calTz, zones);
            if (s) exdates.push(stampDay(s, tz));
          }
        }
        masters.set(uid, { at: events.length, out: new Set(exdates) });
        events.push({ ...base, recurrence: rule, exdates });
        extra();
        continue;
      }
      unsupported++;
      once.set(uid, { at: events.length, day: whenStartDay(when) });
    }
    events.push(base);
    extra();
  }

  // A changed or cancelled occurrence takes its day out of the series; a changed one shows on its own.
  const gone = new Set<number>();
  for (const o of overrides) {
    // Its day by the series' clock: the change may be written in another zone, where it is the day before or after.
    const day = o.at && stampDay(o.at, zoneOf.get(o.uid) ?? o.tz);
    const master = masters.get(o.uid);
    if (master && day !== null && !master.out.has(day)) {
      master.out.add(day);
      events[master.at]?.exdates?.push(day);
    }
    const single = once.get(o.uid);
    if (single && single.day === day) gone.add(single.at);
    const id = `ext:${calendarId}:${o.uid}:${day ?? anon++}`;
    const at = o.at?.kind === "time" ? toLocal(o.at.ms, zoneOf.get(o.uid) ?? o.tz).minute : null;
    for (const one of [id, `${id}.${at}`]) {
      const extra = added.get(one);
      if (extra !== undefined) gone.add(extra);
    }
    if (o.ev) events.push({ ...o.ev, id });
  }
  return { name, events: gone.size ? events.filter((_, i) => !gone.has(i)) : events, unsupported };
}
