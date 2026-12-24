import { parseRule } from "./codec.ts";
import type { CalEvent, Recurrence, When } from "./model.ts";
import { plainText } from "./plainText.ts";
import { shiftRule } from "./rule.ts";
import { whenStartDay } from "./shift.ts";
import { type CivilDay, civilFromDays, daysFromCivil, fromLocal, MS_DAY, toLocal } from "./time.ts";

/**
 * Reads an iCalendar feed (RFC 5545, as Google Calendar and others publish it at an "iCal address")
 * into read-only calendar events. Supported: VEVENT with DTSTART / DTEND or DURATION (date, local time
 * with TZID, floating or UTC), SUMMARY, LOCATION, DESCRIPTION, RRULE (the subset `ruleOf` follows),
 * EXDATE, RECURRENCE-ID (a changed occurrence becomes its own event) and STATUS:CANCELLED. A rule
 * outside the subset (e.g. "the second Tuesday") keeps only its first occurrence and is counted in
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
  "DTSTART DTEND DURATION SUMMARY LOCATION DESCRIPTION RRULE EXDATE RECURRENCE-ID STATUS UID CREATED LAST-MODIFIED DTSTAMP".split(
    " ",
  ),
);
/** Properties kept of one feed, at most: some 50,000 events. */
const PROPS_MAX = 500_000;
/** The name and the parameters of a property, at most: those read are a few words. */
const HEAD_MAX = 4096;
/** Different zones one feed may name, and the length of a name. */
const ZONES_MAX = 200;
const ZONE_LENGTH_MAX = 64;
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

/** The zones a feed has named, and whether each is one. */
type Zones = Map<string, boolean>;
/** Whether `tz` is a timezone. Asking costs, so past `ZONES_MAX` different names of one feed a new one is not. */
function isTz(tz: string, zones: Zones): boolean {
  let ok = zones.get(tz);
  if (ok === undefined) {
    if (tz.length > ZONE_LENGTH_MAX || zones.size >= ZONES_MAX) return false;
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      ok = true;
    } catch {
      ok = false;
    }
    zones.set(tz, ok);
  }
  return ok;
}

type Stamp = { kind: "date"; day: CivilDay } | { kind: "time"; ms: number; tz: string };

/** A DATE or DATE-TIME value. Times keep the zone they are written in (or `defaultTz`). */
function parseStamp(
  value: string,
  params: Record<string, string>,
  defaultTz: string,
  zones: Zones,
): Stamp | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const day = daysFromCivil(Number(m[1]), Number(m[2]), Number(m[3]));
  if (params.VALUE === "DATE" || m[4] === undefined) return { kind: "date", day };
  const minute = Number(m[4]) * 60 + Number(m[5]) + Number(m[6] ?? 0) / 60;
  const tzid = params.TZID?.replace(/^\//, "");
  const tz = tzid && isTz(tzid, zones) ? tzid : defaultTz;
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

/**
 * A feed's rule as one `expandAll` repeats, or null when it cannot: a part left aside («the last weekday», «the 1st and
 * the 15th») would put the event on days that are not its own, so a rule is taken only when every part is followed.
 */
function ruleOf(value: string, when: When, tz: string, utc: boolean): Recurrence | null {
  const rule = parseRule(value);
  if (!rule) return null;
  const parts = new Map(
    value.split(";").map((p) => {
      const [name = "", v = ""] = p.split("=");
      return [name.trim().toUpperCase(), v.trim()] as const;
    }),
  );
  // Its parts are by the clock its start is written in: UTC's, where the event's own may be on another day.
  const inTz = (zone: string) =>
    when.kind === "timed" ? toLocal(when.start, zone) : { day: when.startDay, minute: undefined };
  const start = inTz(utc ? "UTC" : tz);
  const own = inTz(tz);
  const { m, d } = civilFromDays(start.day);
  // Said again as the event's own start says it («BYMONTH=10» of one that begins in October), a part adds nothing.
  const says = (name: string, n: number | undefined) =>
    !parts.has(name) ||
    (n !== undefined && parts.get(name) !== "" && Number(parts.get(name)) === n);
  const minute = start.minute;
  if (
    ["BYSETPOS", "BYYEARDAY", "BYWEEKNO", "BYSECOND"].some(
      (p) => parts.has(p) && Number(parts.get(p)) !== 0,
    )
  )
    return null;
  if (
    !says("BYHOUR", minute && Math.floor(minute / 60)) ||
    !says("BYMINUTE", minute && minute % 60)
  )
    return null;
  if (!says("BYMONTH", rule.freq === "yearly" ? m : undefined)) return null;
  // The last day of each month is what the 31st becomes in the shorter ones.
  const last = rule.freq === "monthly" && d === 31 && own.day === start.day;
  const lastSaid = parts.get("BYMONTHDAY") === "-1";
  if (
    !says("BYMONTHDAY", rule.freq === "monthly" || rule.freq === "yearly" ? d : undefined) &&
    !(last && lastSaid)
  )
    return null;
  if (rule.freq === "yearly" && parts.has("BYMONTHDAY") && !parts.has("BYMONTH")) return null;
  if (rule.byWeekday && rule.freq !== "weekly") {
    // Every day of those weekdays is the weekly rule; «the Tuesdays of the month» is not one of ours.
    if (rule.freq !== "daily" || rule.interval !== 1) return null;
    rule.freq = "weekly";
  }
  // Told by a day the shorter months lack, those have none.
  if (d > 28 && (rule.freq === "monthly" || rule.freq === "yearly") && !(last && lastSaid))
    rule.skips = true;
  const turned = own.day - start.day;
  const out = shiftRule(rule, turned, turned);
  // An end at an instant is the last day whose occurrence has begun by then, by the event's clock and not by UTC's.
  const until = parts.get("UNTIL") ?? "";
  if (out.until != null && when.kind === "timed" && until.includes("T")) {
    const s = parseStamp(until, {}, tz, new Map());
    if (s?.kind !== "time") return null;
    const end = toLocal(s.ms, tz);
    out.until = end.minute < (own.minute ?? 0) ? end.day - 1 : end.day;
  }
  return out;
}

interface RawEvent {
  props: Prop[];
}

function get(e: RawEvent, name: string): Prop | undefined {
  return e.props.find((p) => p.name === name);
}

function whenOf(e: RawEvent, defaultTz: string, zones: Zones): When | null {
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
 * Parses `text` into events of calendar `calendarId`. Ids are `ext:<calendarId>:<UID>` (a changed
 * occurrence adds `:<day>`), stable across refreshes so selection and caches survive them.
 */
export function parseIcal(
  text: string,
  opts: { calendarId: string; defaultTz: string },
): IcalResult {
  const { calendarId, defaultTz } = opts;
  let name: string | null = null;
  let calTz = defaultTz;
  const raw: RawEvent[] = [];
  const zones: Zones = new Map();
  let kept = 0;
  let current: RawEvent | null = null;
  let depth = 0; // nesting inside the current VEVENT (VALARM...)
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (!p) continue;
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
    else if (p.name === "X-WR-TIMEZONE" && isTz(p.value.trim(), zones)) calTz = p.value.trim();
  }

  /** Each series by its UID: where it is in `events`, and the days taken out of it. */
  const masters = new Map<string, { at: number; out: Set<CivilDay> }>();
  /** Those shown once, by their UID: where each is in `events`, and its day. */
  const once = new Map<string, { at: number; day: CivilDay }>();
  const overrides: { uid: string; day: CivilDay | null; ev: CalEvent | null }[] = [];
  const events: CalEvent[] = [];
  let unsupported = 0;
  let anon = 0;

  for (const e of raw) {
    const when = whenOf(e, calTz, zones);
    if (!when) continue;
    const uid = get(e, "UID")?.value.trim() || `anon-${anon++}`;
    const cancelled = get(e, "STATUS")?.value.trim().toUpperCase() === "CANCELLED";
    const tz = when.kind === "timed" ? when.tz : calTz;
    const recId = get(e, "RECURRENCE-ID");
    const base: CalEvent = {
      id: `ext:${calendarId}:${uid}`,
      calendarId,
      title: unescapeText(get(e, "SUMMARY")?.value ?? ""),
      when,
      location: unescapeText(get(e, "LOCATION")?.value ?? ""),
      // Google's editor and others write it as HTML.
      description: plainText(unescapeText(get(e, "DESCRIPTION")?.value ?? "")),
      props: {},
      isTask: false,
      done: false,
      created: stampMs(get(e, "CREATED")?.value),
      updated: stampMs(get(e, "LAST-MODIFIED")?.value ?? get(e, "DTSTAMP")?.value),
    };
    if (recId) {
      const s = parseStamp(recId.value, recId.params, calTz, zones);
      const day = s ? stampDay(s, tz) : null;
      overrides.push({
        uid,
        day,
        ev: cancelled ? null : { ...base, id: `${base.id}:${day ?? anon++}` },
      });
      continue;
    }
    if (cancelled) continue;
    const rrule = get(e, "RRULE");
    if (rrule) {
      const rule = ruleOf(rrule.value, when, tz, /Z\s*$/.test(get(e, "DTSTART")?.value ?? ""));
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
        continue;
      }
      unsupported++;
      once.set(uid, { at: events.length, day: whenStartDay(when) });
    }
    events.push(base);
  }

  // A changed or cancelled occurrence takes its day out of the series; a changed one shows on its own.
  const gone = new Set<number>();
  for (const o of overrides) {
    const master = masters.get(o.uid);
    if (master && o.day !== null && !master.out.has(o.day)) {
      master.out.add(o.day);
      events[master.at]?.exdates?.push(o.day);
    }
    const single = once.get(o.uid);
    if (single && single.day === o.day) gone.add(single.at);
    if (o.ev) events.push(o.ev);
  }
  return { name, events: gone.size ? events.filter((_, i) => !gone.has(i)) : events, unsupported };
}
