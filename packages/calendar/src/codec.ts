import type { Freq, MonthDay, Recurrence } from "./model.ts";
import { byMonth, monthDaysRule, withOffset } from "./rule.ts";
import {
  type CivilDay,
  civilFromDays,
  daysFromCivil,
  daysInMonth,
  fromLocal,
  pad2,
} from "./time.ts";

/** Text forms of days, times, instants and repetition rules, as they appear in note properties. */

export function dayToIso(day: CivilDay): string {
  const { y, m, d } = civilFromDays(day);
  return `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}`;
}

/** "2026-10-15" (a longer ISO string is accepted, its date part is used). Null when not a date. */
export function isoToDay(s: unknown): CivilDay | null {
  if (typeof s !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?![0-9])/.exec(s.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return daysFromCivil(y, mo, d);
}

/** Whole minutes since midnight as "HH:MM". */
export function minuteToHhmm(minute: number): string {
  const total = Math.round(minute);
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

/** "9:05", "09:05" or "09:05:30" to minutes since midnight ("24:00" is allowed). Null when invalid. */
export function hhmmToMinute(s: unknown): number | null {
  if (typeof s !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

export function formatInstant(ms: number): string {
  return new Date(ms).toISOString();
}

/**
 * An ISO instant to epoch ms. A string with "Z" or an offset is absolute; one without is read as
 * wall-clock time in `tz` (never in the machine's zone). Null when invalid.
 */
export function parseInstant(s: unknown, tz: string): number | null {
  if (typeof s !== "string") return null;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
      s.trim(),
    );
  if (!m) return null;
  const day = isoToDay(`${m[1]}-${m[2]}-${m[3]}`);
  const h = Number(m[4]);
  const min = Number(m[5]);
  if (day === null || h > 23 || min > 59) return null;
  const sec = Number(m[6] ?? 0);
  const zone = m[7];
  if (!zone) return fromLocal(day, h * 60 + min, tz) + sec * 1000;
  let offset = 0;
  if (zone !== "Z") {
    const sign = zone.startsWith("-") ? -1 : 1;
    const digits = zone.slice(1).replace(":", "");
    offset = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
  }
  return day * 86_400_000 + (h * 60 + min - offset) * 60_000 + sec * 1000;
}

// ---------------------------------------------------------------- repetition rule

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const FREQ_CODES: Record<Freq, string> = {
  daily: "DAILY",
  weekly: "WEEKLY",
  monthly: "MONTHLY",
  yearly: "YEARLY",
};

/**
 * Beside `BYMONTHDAY`, which an app or a server from before task 365 passes over: it would read «the 1st and the 15th» as
 * each month, once, and write it so. Not being a `NAME=value`, it makes them refuse the rule whole, and so keep it.
 */
const BY_DATES = "X-DAYS";

/** "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10;UNTIL=2027-01-31" (the subset of RRULE we support). */
export function formatRule(r: Recurrence): string {
  const parts = [`FREQ=${FREQ_CODES[r.freq]}`];
  if (r.interval > 1) parts.push(`INTERVAL=${Math.floor(r.interval)}`);
  if (r.byWeekday?.length) {
    const days = [...new Set(r.byWeekday)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    parts.push(`BYDAY=${days.map((d) => `${r.nth ?? ""}${DAY_CODES[d]}`).join(",")}`);
  }
  const [first] = r.on ?? [];
  if (first && first.wd !== null)
    parts.push(`BYDAY=${r.on?.map((x) => `${x.n}${DAY_CODES[x.wd ?? 0]}`).join(",")}`);
  else if (first) parts.push(`BYMONTHDAY=${r.on?.map((x) => x.n).join(",")}`, BY_DATES);
  if (r.count != null) parts.push(`COUNT=${r.count}`);
  if (r.until != null) parts.push(`UNTIL=${dayToIso(r.until)}`);
  // Of the weeks, what is not counted is only the day they begin on, which RRULE has a name for.
  if (r.offset)
    parts.push(
      r.freq === "weekly" ? `WKST=${DAY_CODES[(r.offset + 8) % 7]}` : `X-OFFSET=${r.offset}`,
    );
  return parts.join(";");
}

/**
 * What an app reads of a repetition (`parseRule`): 2 since «the second Tuesday of the month» (task 306), 3 since
 * several days of it (task 365). It says so with the changes it sends (D-107): an older one shows such an event with no
 * repetition, and writes it so.
 */
export const RULES_READ = 3;

/** «1,15,-1», the numbers of a list; none when one of them is not among `ok`. */
const numbers = (list: string, ok: (n: number) => boolean): number[] => {
  const all = list.split(",").map((x) => (/^\s*[+-]?\d{1,2}\s*$/.test(x) ? Number(x) : Number.NaN));
  return all.every(ok) ? all : [];
};

/** «2TU,4TU», or «TU» with `BYSETPOS=2,4`, of a monthly rule: those weekdays of the month; none for any other. */
function nthDays(codes: readonly string[], setpos: string | undefined): MonthDay[] {
  const nth = (n: number) => (n >= 1 && n <= 5) || n === -1;
  const days = codes.map((c) => {
    const m = /^([+-]?\d)?([A-Z]{2})$/.exec(c);
    return { n: m?.[1] ? Number(m[1]) : null, wd: DAY_CODES.indexOf(m?.[2] ?? "") };
  });
  if (days.some((x) => x.wd < 0)) return [];
  const [only] = days;
  if (setpos !== undefined)
    return days.length === 1 && only?.n === null
      ? numbers(setpos, nth).map((n) => ({ n, wd: only.wd }))
      : [];
  return days.flatMap(({ n, wd }) => (n !== null && nth(n) ? [{ n, wd }] : [])).length ===
    days.length
    ? (days as MonthDay[])
    : [];
}

/** Inverse of `formatRule`. Null for anything outside the supported subset (e.g. the last working day of the month). */
export function parseRule(s: unknown): Recurrence | null {
  if (typeof s !== "string") return null;
  const body = s.trim().replace(/^RRULE:/i, "");
  if (!body) return null;
  const kv = new Map<string, string>();
  for (const part of body.split(";")) {
    if (part.trim().toUpperCase() === BY_DATES) {
      kv.set(BY_DATES, "");
      continue;
    }
    const i = part.indexOf("=");
    if (i < 0) return null;
    kv.set(part.slice(0, i).trim().toUpperCase(), part.slice(i + 1).trim());
  }
  const freq = (Object.keys(FREQ_CODES) as Freq[]).find(
    (f) => FREQ_CODES[f] === kv.get("FREQ")?.toUpperCase(),
  );
  if (!freq) return null;
  const interval = kv.has("INTERVAL") ? Number(kv.get("INTERVAL")) : 1;
  if (!Number.isInteger(interval) || interval < 1) return null;
  const out: Recurrence = { freq, interval };
  const byday = kv.get("BYDAY");
  if (byday) {
    // Its days by some other part too: not all of them are the ones it would show.
    const other = ["BYMONTH", "BYMONTHDAY", "BYYEARDAY", "BYWEEKNO"].some((k) => kv.has(k));
    const codes = byday.split(",").map((c) => c.trim().toUpperCase());
    const nth = freq === "monthly" ? nthDays(codes, kv.get("BYSETPOS")) : [];
    if (nth.length) {
      if (other) return null;
      Object.assign(out, monthDaysRule(nth));
    } else {
      const days = codes.map((c) => DAY_CODES.indexOf(c));
      // «Every Tuesday of the month», «its last working day»: none that the app shows.
      if (days.includes(-1) || freq === "monthly") return null;
      out.byWeekday = days;
    }
  }
  const dates = freq === "monthly" && !byday ? kv.get("BYMONTHDAY") : undefined;
  // One day of the month alone, said by others, is the event's own; not so its last one.
  const several = kv.has(BY_DATES) || !!dates?.includes(",") || Number(dates) === -1;
  if (dates !== undefined && several) {
    const days = numbers(dates, (n) => (n >= 1 && n <= 31) || n === -1);
    const other = ["BYMONTH", "BYYEARDAY", "BYWEEKNO", "BYSETPOS"].some((k) => kv.has(k));
    if (!days.length || other) return null;
    Object.assign(out, monthDaysRule(days.map((n) => ({ n, wd: null }))));
  }
  const count = kv.get("COUNT");
  if (count !== undefined) {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1) return null;
    out.count = n;
  }
  const until = kv.get("UNTIL");
  if (until !== undefined) {
    const compact = /^(\d{4})(\d{2})(\d{2})/.exec(until);
    const day = isoToDay(compact ? `${compact[1]}-${compact[2]}-${compact[3]}` : until);
    if (day === null) return null;
    out.until = day;
  }
  const first = DAY_CODES.indexOf(kv.get("WKST")?.toUpperCase() ?? "");
  const offset = freq === "weekly" ? (first < 0 ? 0 : first - 1) : Number(kv.get("X-OFFSET") ?? 0);
  // An event put some days after «the second Tuesday» goes on so; the other rules count another clock's day at most.
  return Number.isInteger(offset) && Math.abs(offset) < (byMonth(out) ? 400 : 7)
    ? withOffset(out, offset)
    : out;
}
