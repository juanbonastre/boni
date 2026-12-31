/**
 * Device clock helpers (local civil date, ISO date-time with offset, a date-time field's wall clock, new ids).
 * Injectable in tests.
 */
import {
  civilFromDays,
  daysFromCivil,
  fromLocal,
  fromLocalNear,
  pad2,
  toLocal,
} from "@boni/calendar";

/** The device's timezone (IANA: "Europe/Madrid"), for what the server words by the device's day. */
export const deviceZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Local date, ISO (2026-10-12). */
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** How long until this device's clock says another day, in ms. */
export function untilTomorrow(now = Date.now(), tz = deviceZone()): number {
  return fromLocal(toLocal(now, tz).day + 1, 0, tz) - now;
}

/** The next instant at which this device's clock says that time ("HH:MM"): today's, or tomorrow's once it has passed. */
export function nextAt(time: string, now = Date.now(), tz = deviceZone()): number {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const { day } = toLocal(now, tz);
  const at = fromLocal(day, h * 60 + m, tz);
  return at > now ? at : fromLocal(day + 1, h * 60 + m, tz);
}

/** The instant a day has a time ("HH:MM") on this device's clock, as a «Fecha y hora» keeps it. */
export const instantOf = (day: string, time: string): string =>
  new Date(`${day}T${time}`).toISOString();

/** Local date-time with offset, ISO 8601 (2026-10-12T18:30:00+02:00). */
export function nowIso(now = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  const offsetMin = Math.round((local - Math.floor(now.getTime() / 1000) * 1000) / 60_000);
  const sign = offsetMin < 0 ? "-" : "+";
  const abs = Math.abs(offsetMin);
  const off = `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${off}`;
}

export const newId = () => crypto.randomUUID();

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/**
 * An instant (ISO 8601, any offset) as a `datetime-local` field writes it, on the wall clock of `tz`
 * ("2026-12-24T09:30"): the day and hour a table's cell shows for it. "" when it is not an instant.
 */
export function localInput(iso: string, tz: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const { day, minute } = toLocal(ms, tz);
  const { y, m, d } = civilFromDays(day);
  const min = Math.floor(minute);
  return `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}T${pad2(Math.floor(min / 60))}:${pad2(min % 60)}`;
}

/**
 * What a `datetime-local` field holds, read on the wall clock of `tz`, as an instant (ISO, UTC); null when it is not a
 * date and time. `was`: the instant the field opened with; in the hour a change of clocks repeats, the reading of the
 * two that keeps its offset is taken, so changing only its minutes never moves it an hour.
 */
export function fromLocalInput(text: string, tz: string, was?: string): string | null {
  const p = LOCAL_INPUT.exec(text.trim());
  if (!p) return null;
  const [y, mo, d, h, mi] = p.slice(1).map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const day = daysFromCivil(y, mo, d);
  const minute = h * 60 + mi;
  const before = was ? Date.parse(was) : Number.NaN;
  const ms = Number.isNaN(before)
    ? fromLocal(day, minute, tz)
    : fromLocalNear(day, minute, tz, before);
  return new Date(ms).toISOString();
}
