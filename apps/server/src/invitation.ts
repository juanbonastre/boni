/**
 * A calendar invitation read out of a mail by code (task 45): the event its `text/calendar` part describes, with
 * its day and hours in the user's timezone, its place and its video-call link, and the UID every calendar keeps it
 * under. Nothing here needs a model: an invitation says exactly when and where (2026-11-03: the reader gave no
 * hour for «5pm – 6pm», and the card asked «¿A las 09:00?» for a meeting at five).
 */
import { likeTitle, parseIcal, toLocal } from "@boni/calendar";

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
  /** HH:MM in `tz`; null for an all-day event, and `end` null too when the event ends another day. */
  start: string | null;
  end: string | null;
  tz: string;
  location: string;
  /** The video call's link (Zoom, Meet, Teams, Webex, Jitsi), else the first link in the place, else null. */
  link: string | null;
}

const MS_DAY = 86_400_000;
const CALL =
  /zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|meet\.jit\.si|whereby\.com/i;
const URL_RE = /https?:\/\/[^\s<>"'()]+/g;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** ICS lines, with the folded ones joined (RFC 5545: a continuation line starts with a space or a tab). */
const unfold = (text: string) => text.replace(/\r?\n[ \t]/g, "");

/** What an invitation's file says of its first event, its alarms' own lines apart. */
function headOf(text: string) {
  const out = { uid: "", occurrence: false, cancelled: false, version: 0 };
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

/** The invitation in a mail's calendar part, or null when it holds no event or cannot be read. */
export function invitationOf(text: string, tz: string): Invitation | null {
  if (!/BEGIN:VEVENT/i.test(text)) return null;
  try {
    return read(text, tz);
  } catch {
    // The mail that brings it is kept all the same (A-55).
    return null;
  }
}
function read(text: string, tz: string): Invitation | null {
  const { events } = parseIcal(text, { calendarId: "inv", defaultTz: tz });
  const flat = unfold(text);
  const method = /^METHOD:([A-Za-z-]+)/m.exec(flat)?.[1]?.toUpperCase() ?? null;
  const { uid, occurrence, version } = headOf(text);
  const ev = events.find((e) => e.id === `ext:inv:${uid}`) ?? events[0];
  if (!ev) return null;
  const dayOf = (day: number) => {
    const d = new Date(day * MS_DAY);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  };
  const hhmm = (minute: number) => {
    const m = Math.round(minute);
    return `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
  };
  let day: string;
  let start: string | null = null;
  let end: string | null = null;
  if (ev.when.kind === "timed") {
    const s = toLocal(ev.when.start, tz);
    const e = toLocal(ev.when.end, tz);
    day = dayOf(s.day);
    start = hhmm(s.minute);
    end = e.day === s.day && ev.when.end > ev.when.start ? hhmm(e.minute) : null;
  } else day = dayOf(ev.when.startDay);
  const clean = (u: string) => u.replace(/(?<![.,;:])[.,;:]+$/, "");
  const links = [...`${ev.location}\n${ev.description}`.matchAll(URL_RE)].map((m) => clean(m[0]));
  const inPlace = [...ev.location.matchAll(URL_RE)].map((m) => clean(m[0]));
  return {
    uid: (uid || ev.id.slice("ext:inv:".length)).slice(0, 1000),
    title: ev.title.replace(/\s+/g, " ").trim().slice(0, 200),
    method,
    occurrence: occurrence ? dayOf(Number(/:(\d+)$/.exec(ev.id)?.[1] ?? 0)) : null,
    version,
    day,
    start,
    end,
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

/** What a cancellation calls off, for its mail's hidden field. */
export const offField = (i: Invitation): string =>
  JSON.stringify([i.uid, i.occurrence, i.version, i.title, i.day, i.start]);

/** Whether the mail `off` calls off the event that the mail `inv` invites to; a whole series, each of its days too. */
export function callsOff<M extends OfMail>(off: M, inv: M, sure: (m: M) => boolean): boolean {
  const y = kept(inv.entity.values);
  const said = text(off.entity.values.f_evento_cancelado);
  if (!y || !said) return false;
  let x: Kept;
  try {
    const [uid, occurrence, version, title, day, start] = JSON.parse(said);
    x = { uid, occurrence, version, title, day, start };
  } catch {
    return false;
  }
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
  const when = i.start ? `${i.day} ${i.start}${i.end ? `–${i.end}` : ""}` : i.day;
  return `Invitación: ${i.title} · ${when}${i.location ? ` · ${i.location}` : ""}`.slice(0, 500);
}
