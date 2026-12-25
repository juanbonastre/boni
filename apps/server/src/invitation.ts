/**
 * A calendar invitation read out of a mail by code (task 45): the event its `text/calendar` part describes, with
 * its day and hours in the user's timezone, its place and its video-call link, and the UID every calendar keeps it
 * under. Nothing here needs a model: an invitation says exactly when and where (2026-11-03: the reader gave no
 * hour for «5pm – 6pm», and the card asked «¿A las 09:00?» for a meeting at five).
 */
import {
  type CalEvent,
  type CivilDay,
  dayToIso,
  formatRule,
  isoToDay,
  likeTitle,
  makeOccurrence,
  occurrenceDays,
  parseIcal,
  parseRule,
  type Recurrence,
  shiftRule,
  todayIn,
  toLocal,
  type When,
  whenStartDay,
} from "@boni/calendar";

export interface Invitation {
  /** The event's id in every calendar that holds it (`ext:<calendar>:<uid>` in Boni Calendar's feeds). */
  uid: string;
  title: string;
  /** REQUEST (an invitation), CANCEL, REPLY or PUBLISH; null when the file does not say. */
  method: string | null;
  /** The day of a series it changes (YYYY-MM-DD, by the series' clock); null for an event, or a series, whole. */
  occurrence: string | null;
  /** Its `SEQUENCE`: it grows each time who invites changes it. */
  version: number;
  /** YYYY-MM-DD in `tz`. */
  day: string;
  /** HH:MM in `tz`; null for an all-day event, and `end` null too when the event ends another day (`until`). */
  start: string | null;
  end: string | null;
  /** When it ends another day: that day, and its hour unless it is of whole days («2026-11-14 01:00»); else null. */
  until: string | null;
  /** On which days it repeats; null for one that does not. Its `day` is then the first from when the mail came. */
  repeats: Repeats | null;
  tz: string;
  location: string;
  /** The video call's link (Zoom, Meet, Teams, Webex, Jitsi), else the first link in the place, else null. */
  link: string | null;
}

/** When an event is, by the user's clock, as a record says it: `endDay` only when it ends another day. */
export interface Span {
  day: string;
  start: string | null;
  end: string | null;
  endDay: string | null;
}

/**
 * How an invitation repeats, as its mail keeps it: its first event by its own clock, the rule (null: days given one by
 * one, or `lost`: one Boni cannot follow), the days taken out, and the ones added or changed in the same file.
 */
export interface Repeats {
  when: When;
  rule: string | null;
  out: CivilDay[];
  also: When[];
  lost?: true;
}

const CALL =
  /zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|meet\.jit\.si|whereby\.com/i;
const URL_RE = /https?:\/\/[^\s<>"'()]+/g;
const pad2 = (n: number) => String(n).padStart(2, "0");
const hhmm = (minute: number) => {
  const m = Math.round(minute);
  return `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
};
/** The most days taken out or added that a mail keeps of an invitation that repeats. */
const DAYS_KEPT = 400;

/** A moment as a record says it, by the clock of `tz`. */
export function spanOf(when: When, tz: string): Span {
  if (when.kind === "allday")
    return {
      day: dayToIso(when.startDay),
      start: null,
      end: null,
      endDay: when.endDay > when.startDay ? dayToIso(when.endDay) : null,
    };
  const s = toLocal(when.start, tz);
  const e = toLocal(when.end, tz);
  return {
    day: dayToIso(s.day),
    start: hhmm(s.minute),
    end: when.end > when.start ? hhmm(e.minute) : null,
    endDay: e.day > s.day ? dayToIso(e.day) : null,
  };
}

const eventAt = (r: Repeats): CalEvent => ({
  id: "inv",
  calendarId: "inv",
  title: "",
  when: r.when,
  location: "",
  description: "",
  props: {},
  isTask: false,
  done: false,
  created: 0,
  updated: 0,
  recurrence: r.rule === null ? null : parseRule(r.rule),
  exdates: r.out,
});

/** Its events that begin from day `from` to `to`, by the clock of `tz`, in order. */
export function spansOf(r: Repeats, tz: string, from: CivilDay, to: CivilDay): Span[] {
  const ev = eventAt(r);
  // A day more on each side: by the user's clock it may be the one before or after.
  const own = ev.recurrence
    ? occurrenceDays(ev, from - 1, to + 1).map((d) => makeOccurrence(ev, d).when)
    : [r.when];
  const spans = [...own, ...r.also].map((w) => spanOf(w, tz));
  const at = (s: Span) => `${s.day} ${s.start ?? ""}`;
  return spans
    .filter((s) => s.day >= dayToIso(from) && s.day <= dayToIso(to))
    .sort((a, b) => (at(a) < at(b) ? -1 : 1));
}

/** The event of the series that its own clock puts on `day`, by the clock of `tz`. */
export function spanOn(r: Repeats, tz: string, day: string): Span | null {
  const d = isoToDay(day);
  return d === null ? null : spanOf(makeOccurrence(eventAt(r), d).when, tz);
}

/** How far ahead the last event of a rule that ends after a number of times is looked for. */
const TIMES_AHEAD = 40 * 366;

/**
 * Its rule told by the clock of `tz`, whose days may be the ones before or after its own; null when it has none. One
 * that ends after a number of times ends on that day: his series may begin later than the invitation's. With no end
 * within those years it has none.
 */
export function ruleIn(r: Repeats, tz: string): Recurrence | null {
  const rule = r.rule === null ? null : parseRule(r.rule);
  if (!rule) return null;
  const by = (isoToDay(spanOf(r.when, tz).day) ?? 0) - whenStartDay(r.when);
  if (rule.count == null) return shiftRule(rule, by, by);
  const { count: _c, ...pattern } = rule;
  const first = whenStartDay(r.when);
  const days = occurrenceDays({ ...eventAt(r), exdates: [] }, first, first + TIMES_AHEAD);
  const until = days.length < rule.count ? undefined : days.at(-1);
  return shiftRule({ ...pattern, ...(until === undefined ? {} : { until }) }, by, by);
}

/** ICS lines, with the folded ones joined (RFC 5545: a continuation line starts with a space or a tab). */
const unfold = (text: string) => text.replace(/\r?\n[ \t]/g, "");

/** What an invitation's file says of its first event, its alarms' own lines apart. */
function headOf(text: string) {
  const out = {
    uid: "",
    occurrence: false,
    cancelled: false,
    version: 0,
    /** By a rule, by days given one by one. */
    rule: false,
    days: false,
  };
  let depth = 0;
  for (const line of unfold(text).split(/\r?\n/)) {
    const colon = line.indexOf(":");
    const name = (line.slice(0, colon).split(";", 1)[0] ?? "").trim().toUpperCase();
    const value = line.slice(colon + 1).trim();
    if (name === "BEGIN" && (depth > 0 || value.toUpperCase() === "VEVENT")) depth++;
    else if (name === "END" && depth > 0) {
      if (--depth === 0) break;
    } else if (depth !== 1) {
      if (name === "METHOD") out.cancelled = value.toUpperCase() === "CANCEL";
    } else if (name === "UID") out.uid = value;
    else if (name === "RECURRENCE-ID") out.occurrence = true;
    else if (name === "RRULE") out.rule = true;
    else if (name === "RDATE") out.days = true;
    else if (name === "SEQUENCE") out.version = Number(value) || 0;
    else if (name === "STATUS" && value.toUpperCase() === "CANCELLED") out.cancelled = true;
  }
  return out;
}

/** What a mail's calendar part calls off, in the words its invitation had; null when it calls nothing off. */
export function calledOffIn(text: string, tz: string): Invitation | null {
  if (!headOf(text).cancelled) return null;
  // An event called off is not one of a calendar's: read as if it stood.
  return invitationOf(
    unfold(text).replace(/^STATUS:[ \t]*CANCELLED[ \t]*$/gim, () => ""),
    tz,
  );
}

/**
 * The invitation in a mail's calendar part, or null when it holds no event or cannot be read. `since`: when the mail
 * came; one that repeats says the first of its events from that day on.
 */
export function invitationOf(text: string, tz: string, since = 0): Invitation | null {
  if (!/BEGIN:VEVENT/i.test(text)) return null;
  try {
    return read(text, tz, since);
  } catch {
    // The mail that brings it is kept all the same (A-55).
    return null;
  }
}
function read(text: string, tz: string, since: number): Invitation | null {
  const { events } = parseIcal(text, { calendarId: "inv", defaultTz: tz });
  const flat = unfold(text);
  const method = /^METHOD:([A-Za-z-]+)/m.exec(flat)?.[1]?.toUpperCase() ?? null;
  const { uid, occurrence, version, rule, days } = headOf(text);
  const ev = events.find((e) => e.id === `ext:inv:${uid}`) ?? events[0];
  if (!ev) return null;
  const repeats: Repeats | null =
    (rule || days) && !occurrence
      ? {
          when: ev.when,
          rule: ev.recurrence ? formatRule(ev.recurrence) : null,
          out: (ev.exdates ?? []).slice(0, DAYS_KEPT),
          // The days the file adds, and the ones it says changed: each an event of its own beside the first.
          also: events
            .filter((e) => e !== ev && e.id.startsWith(`${ev.id}:`))
            .map((e) => e.when)
            .slice(0, DAYS_KEPT),
          ...(rule && !ev.recurrence ? { lost: true as const } : {}),
        }
      : null;
  const from = todayIn(tz, since);
  const first = repeats && since ? spansOf(repeats, tz, from, from + DAYS_KEPT)[0] : null;
  const { day, start, end, endDay } = first ?? spanOf(ev.when, tz);
  const clean = (u: string) => u.replace(/(?<![.,;:])[.,;:]+$/, "");
  const links = [...`${ev.location}\n${ev.description}`.matchAll(URL_RE)].map((m) => clean(m[0]));
  const inPlace = [...ev.location.matchAll(URL_RE)].map((m) => clean(m[0]));
  return {
    uid: (uid || ev.id.slice("ext:inv:".length)).slice(0, 1000),
    title: ev.title.replace(/\s+/g, " ").trim().slice(0, 200),
    method,
    occurrence: occurrence ? dayToIso(Number(/:(\d+)$/.exec(ev.id)?.[1] ?? 0)) : null,
    version,
    day,
    start,
    end: endDay ? null : end,
    until: endDay ? [endDay, end].filter(Boolean).join(" ") : null,
    repeats,
    tz,
    location: ev.location.replace(/\s+/g, " ").trim().slice(0, 500),
    link: (links.find((u) => CALL.test(u)) ?? inPlace[0])?.slice(0, 2000) ?? null,
  };
}

type Values = Readonly<Record<string, unknown>>;
/** A mail as the store keeps it: what is read here of it. */
interface OfMail {
  entity: { values: Values };
}
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** A mail's invitation as its hidden fields keep it, or null. */
function kept(v: Values) {
  const uid = text(v.f_evento_uid);
  return uid
    ? {
        uid,
        occurrence: text(v.f_evento_serie) || null,
        version: Number(text(v.f_evento_version)) || 0,
        title: text(v.f_evento_titulo),
        day: text(v.f_evento_dia),
        start: text(v.f_evento_inicio) || null,
      }
    : null;
}
type Kept = NonNullable<ReturnType<typeof kept>>;

/**
 * Whether two mails' events under one identifier are one. A service that gives every event the same identifier says
 * two that share neither the title nor the moment, both in their first version: those are two, or one would be lost.
 */
const oneEvent = (a: Kept, b: Kept) =>
  a.uid === b.uid &&
  (a.version !== b.version ||
    likeTitle(a.title, b.title) ||
    (a.day === b.day && a.start === b.start));

/**
 * Only who sent an invitation changes it or calls it off: everybody invited knows its identifier, and with it alone
 * anyone could take away or replace another's. `sure`: whether the provider vouches for the mail's sender.
 */
function sameSender<M extends OfMail>(a: M, b: M, sure: (m: M) => boolean): boolean {
  const from = (m: M) => text(m.entity.values.f_de).toLowerCase();
  return !!from(a) && from(a) === from(b) && sure(a) === sure(b);
}

/** Whether two mails invite to the same event (or to the same day of a series): one sent again, moved or renamed. */
export function sameInvitation<M extends OfMail>(a: M, b: M, sure: (m: M) => boolean): boolean {
  const x = kept(a.entity.values);
  const y = x && kept(b.entity.values);
  return !!y && x.occurrence === y.occurrence && oneEvent(x, y) && sameSender(a, b, sure);
}

/** When a mail's invitation is, as its hidden fields keep it. */
export function spanKept(v: Values): Span {
  const [endDay, end] = text(v.f_evento_hasta).split(" ");
  return {
    day: text(v.f_evento_dia),
    start: text(v.f_evento_inicio) || null,
    end: end || text(v.f_evento_fin) || null,
    endDay: endDay || null,
  };
}

/** How a mail's invitation repeats, as its hidden field keeps it; null when it does not. */
export function repeatsKept(v: Values): Repeats | null {
  try {
    return JSON.parse(text(v.f_evento_repite) || "null") as Repeats | null;
  } catch {
    return null;
  }
}

/**
 * What two mails of one invitation say of when it is beyond their day and hours: the same days of a series, other
 * ones or another end day; null when the day and the hours say it all.
 */
export function beyondDay(a: Values, b: Values): "same" | "other" | null {
  if (text(a.f_evento_repite) || text(b.f_evento_repite))
    return text(a.f_evento_repite) === text(b.f_evento_repite) ? "same" : "other";
  return text(a.f_evento_hasta) === text(b.f_evento_hasta) ? null : "other";
}

/** The day of a series that a mail is about, invited to or called off; null for all of it, or one that is no series. */
export const occurrenceOf = (v: Values): string | null =>
  (kept(v) ?? offKept(v))?.occurrence ?? null;

/** Whether two mails' invitations are for the same moments, whichever of a series each names first. */
export const sameMoments = (a: Values, b: Values): boolean =>
  text(a.f_evento_repite) || text(b.f_evento_repite)
    ? text(a.f_evento_repite) === text(b.f_evento_repite)
    : JSON.stringify(spanKept(a)) === JSON.stringify(spanKept(b));

/**
 * The day of the series that the mail `day` changes or calls off, when the mail `whole` invites to all of it and both
 * are from who sends it; else null.
 */
export function dayOfSeries<M extends OfMail>(
  day: M,
  whole: M,
  sure: (m: M) => boolean,
): string | null {
  const y = kept(whole.entity.values);
  const x = kept(day.entity.values) ?? offKept(day.entity.values);
  if (!x?.occurrence || !y || y.occurrence !== null || x.uid !== y.uid) return null;
  return repeatsKept(whole.entity.values) && sameSender(day, whole, sure) ? x.occurrence : null;
}

/** What a cancellation calls off, for its mail's hidden field. */
export const offField = (i: Invitation): string =>
  JSON.stringify([i.uid, i.occurrence, i.version, i.title, i.day, i.start]);

/** What a mail calls off, as its hidden field keeps it, or null. */
function offKept(v: Values): Kept | null {
  try {
    const [uid, occurrence, version, title, day, start] = JSON.parse(text(v.f_evento_cancelado));
    return { uid, occurrence, version, title, day, start };
  } catch {
    return null;
  }
}

/** Whether the mail `off` calls off the event that the mail `inv` invites to; a whole series, each of its days too. */
export function callsOff<M extends OfMail>(off: M, inv: M, sure: (m: M) => boolean): boolean {
  const y = kept(inv.entity.values);
  const x = offKept(off.entity.values);
  if (!y || !x) return false;
  if (x.uid !== y.uid || x.version < y.version || !sameSender(off, inv, sure)) return false;
  return x.occurrence === null && y.occurrence !== null
    ? true
    : x.occurrence === y.occurrence && oneEvent(x, y);
}

/** Whether a calendar's feed (its .ics text) holds the event with `uid`. */
export function feedHas(feed: string, uid: string): boolean {
  if (!uid) return false;
  const re = new RegExp(`^UID:${uid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m");
  return re.test(unfold(feed));
}

/** One line that says what the invitation is, for the card's «why» and the log: the title, the day and the hours. */
export function invitationLine(i: Invitation): string {
  const start = i.start ? `${i.day} ${i.start}` : i.day;
  const said = i.until ? `${start} – ${i.until}` : `${start}${i.end ? `–${i.end}` : ""}`;
  const when = i.repeats ? `${said} · se repite` : said;
  return `Invitación: ${i.title} · ${when}${i.location ? ` · ${i.location}` : ""}`.slice(0, 500);
}
