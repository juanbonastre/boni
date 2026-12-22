/**
 * Quick create: one line of text (e.g. «dentista mañana 10-11») read as an event: its title, day, times and calendar,
 * in Spanish or English.
 */
import type { Recurrence } from "./model.ts";
import {
  type CivilDay,
  civilFromDays,
  daysFromCivil,
  isCivilDate,
  type Locale,
  weekday,
} from "./time.ts";

export interface QuickContext {
  today: CivilDay;
  calendars: { id: string; name: string }[];
  defaultDuration: number;
  /** The app's language: English reads 12/31 as month/day; anything else, or none, as day/month. */
  locale?: Locale;
  /** Whether that calendar (null: the one a new event goes to) keeps repeated events; without it, none does. */
  repeats?: (calendarId: string | null) => boolean;
}

export interface QuickEvent {
  title: string;
  day: CivilDay;
  allDay: boolean;
  /** Minutes since the midnight `day` starts with; null when no time was given. */
  start: number | null;
  /** Over 1440 when it ends the day after (22:30-01:00). */
  end: number | null;
  calendarId: string | null;
  /** The «#name» no calendar has: it stays in the title and the preview says so. */
  unknownCalendar: string | null;
  /** «todos los lunes»: the event is repeated from `day` on. */
  recurrence: Recurrence | null;
  /** True when the text contained a date (so it can also be used as "go to date"). */
  hasDate: boolean;
  /** Human tokens that were understood (for the preview chips). */
  matched: string[];
}

const norm = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const WEEKDAYS: Record<string, number> = {
  domingo: 0,
  dom: 0,
  sunday: 0,
  sun: 0,
  lunes: 1,
  lun: 1,
  monday: 1,
  mon: 1,
  martes: 2,
  mar: 2,
  tuesday: 2,
  tue: 2,
  miercoles: 3,
  mie: 3,
  wednesday: 3,
  wed: 3,
  jueves: 4,
  jue: 4,
  thursday: 4,
  thu: 4,
  viernes: 5,
  vie: 5,
  friday: 5,
  fri: 5,
  sabado: 6,
  sab: 6,
  saturday: 6,
  sat: 6,
};

const MONTHS: Record<string, number> = {
  enero: 1,
  ene: 1,
  january: 1,
  jan: 1,
  febrero: 2,
  feb: 2,
  february: 2,
  marzo: 3,
  march: 3,
  abril: 4,
  abr: 4,
  april: 4,
  apr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  june: 6,
  julio: 7,
  jul: 7,
  july: 7,
  agosto: 8,
  ago: 8,
  august: 8,
  aug: 8,
  septiembre: 9,
  sep: 9,
  sept: 9,
  september: 9,
  octubre: 10,
  oct: 10,
  october: 10,
  noviembre: 11,
  nov: 11,
  november: 11,
  diciembre: 12,
  dic: 12,
  december: 12,
  dec: 12,
};

/** The month names of "dec 30", read in English only: there "mar" is March, not «martes». */
const EN_MONTHS: Record<string, number> = { ...MONTHS, mar: 3 };

/** The hours in words, after «a la» and «a las» only. */
const HOUR_WORDS: Record<string, number> = {
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
};
const COUNT_WORDS: Record<string, number> = { un: 1, a: 1, an: 1, one: 1, two: 2, ...HOUR_WORDS };

const DAY = 1440;
const HALF = 720;

/** The part of the day said after an hour («las 5 de la tarde»); in Spanish without accents too. */
const PART =
  "(?:de|por|en) la (?:ma[ñn]ana|tarde|noche|madrugada)|del mediod[ií]a|in the (?:morning|afternoon|evening)|at night";
/** What is added to an hour («las 9 y media»). */
const MORE = "y (?:media|cuarto)|menos cuarto|en punto";
const PIECE = `(\\d{1,2})(?:[:.h](\\d{2}))?\\s*(am|pm)?h?(?:\\s+(${MORE}))?(?:\\s+(${PART}))?`;
/** «2h», «2 horas», «1,5 h», «1h30», «90 min»: how long, when the text says also when. */
const LENGTH =
  "(?:durante\\s+|for\\s+)?(?:(\\d{1,2}(?:[.,]\\d)?)\\s*(?:horas?|hours?|hrs?|h)(?:\\s*(\\d{1,2})\\s*(?:minutos?|minutes?|mins?|m)?)?|(\\d{1,3})\\s*(?:minutos?|minutes?|mins?))";

interface Hour {
  /** Its minute of the day, as written. */
  at: number;
  /** Written with an hour that may be of the morning or of the afternoon. */
  loose: boolean;
}

/** An hour as it is written, or null when there is none like it. */
function readHour(
  h: string | undefined,
  m: string | undefined,
  suffix: string | undefined,
  more?: string,
  part?: string,
): Hour | null {
  let hh = HOUR_WORDS[norm(h ?? "")] ?? Number(h);
  const mm = Number(m ?? 0);
  const half = (suffix ?? "").toLowerCase() || partOf(hh, part);
  if (half === "pm" && hh < 12) hh += 12;
  if (half === "am" && hh === 12) hh = 0;
  if (hh > 24 || mm > 59 || (hh === 24 && mm > 0)) return null;
  const extra = !more
    ? 0
    : /media/.test(more)
      ? 30
      : /menos/.test(more)
        ? -15
        : /cuarto/.test(more)
          ? 15
          : 0;
  // «01:00» is written as a clock shows it: it is one in the morning.
  const loose = !half && Number(h) >= 1 && Number(h) <= 12 && !/^0\d/.test(h ?? "");
  return { at: hh * 60 + mm + extra, loose };
}

/** The half of the day a part of it means for an hour: «las 2 de la noche» is before dawn, «las 9» is not. */
function partOf(hh: number, part: string | undefined): "am" | "pm" | "" {
  if (!part) return "";
  const p = norm(part);
  if (/manana|madrugada|morning/.test(p)) return "am";
  if (/noche|night/.test(p)) return hh === 12 || hh < 6 ? "am" : "pm";
  return "pm";
}

/** The first of the hour's readings that comes after `from`, as minutes since the same midnight. */
function nextAfter(from: number, h: Hour): number {
  const reads = h.loose ? [h.at, h.at + HALF] : [h.at];
  return from + Math.min(...reads.map((r) => ((((r - from) % DAY) + DAY - 1) % DAY) + 1));
}

/**
 * Parses "clase FUP mañana 10-12 #docencia" (Spanish or English) into an event draft. Only
 * unambiguous time forms are read: ranges (10-12, 10:30-11:45, de 10 a 12), "a las 5", "at 5pm", "21h", «mediodía»,
 * and anything with a colon, an h suffix or am/pm. A bare number in the title stays in the title.
 */
export function parseQuickEvent(input: string, ctx: QuickContext): QuickEvent {
  let text = ` ${input.normalize("NFC").trim()} `;
  const matched: string[] = [];
  const cut = (m: RegExpMatchArray, label: string | null = m[0].trim()) => {
    if (m.index === undefined) return;
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
    if (label !== null) matched.push(label);
  };
  const lower = () => norm(text);
  const find = (words: string): RegExpMatchArray | null =>
    lower().match(new RegExp(`\\s(?:${words})(?=\\s)`));

  // Calendar: #name (accent and case insensitive prefix match).
  let calendarId: string | null = null;
  let unknownCalendar: string | null = null;
  const tag = text.match(/\s#([^\s#]+)/);
  if (tag?.[1]) {
    const q = norm(tag[1]);
    const hit =
      ctx.calendars.find((c) => norm(c.name) === q) ??
      ctx.calendars.find((c) => norm(c.name).startsWith(q));
    if (hit) {
      calendarId = hit.id;
      cut(tag, `#${tag[1]}`);
    } else unknownCalendar = tag[1];
  }

  const whole = text.match(/\s(todo el dia|todo el día|all day|all-day)(?=\s)/i);
  if (whole) cut(whole, "todo el dia");
  const allDay = whole !== null;

  // Date.
  let day = ctx.today;
  let hasDate = false;
  let recurrence: Recurrence | null = null;
  const take = (words: string, on: (m: RegExpMatchArray) => CivilDay | null): boolean => {
    if (hasDate) return false;
    const m = find(words);
    const to = m && on(m);
    if (m === null || to === null) return false;
    day = to;
    hasDate = true;
    cut(m);
    return true;
  };

  if (ctx.repeats?.(calendarId)) {
    const names = Object.keys(WEEKDAYS).join("|");
    const each = "(?:todos los|cada|every)";
    const more = `(?:\\s*,\\s*|\\s+(?:y|e|and)\\s+)(?:los\\s+)?`;
    take(`${each}\\s+(?:dias?|day)`, () => {
      recurrence = { freq: "daily", interval: 1 };
      return ctx.today;
    });
    take(`${each}\\s+((?:${names})s?(?:${more}(?:${names})s?)*)`, (m) => {
      const said = (m[1] ?? "").split(new RegExp(more)).map((w) => dayOfWeek(w));
      const days = [...new Set(said.filter((w) => w !== null))].sort((a, b) => a - b);
      recurrence = { freq: "weekly", interval: 1, byWeekday: days };
      return ctx.today + Math.min(...days.map((w) => (w - weekday(ctx.today) + 7) % 7));
    });
  }
  // The phrase of a repetition nobody can keep stays whole in the title: its day alone would be a lie. In «cada
  // informe el lunes» nothing repeats.
  const repeated =
    !recurrence &&
    find(
      `(?:todos los|cada|every)\\s+(?:[a-z\\d]+\\s+)?(?:${Object.keys(WEEKDAYS).join("|")})s?`,
    ) !== null;

  const count = (w: string | undefined) => COUNT_WORDS[w ?? ""] ?? Number(w);
  const n = `(\\d{1,3}|${Object.keys(COUNT_WORDS).join("|")})`;
  take("pasado manana|day after tomorrow", () => ctx.today + 2);
  take("anteayer|antes de ayer|day before yesterday", () => ctx.today - 2);
  take("ayer|yesterday", () => ctx.today - 1);
  take(`(?:en|dentro de|in)\\s+${n}\\s+(?:dias?|days?)`, (m) => ctx.today + count(m[1]));
  take(`(?:en|dentro de|in)\\s+${n}\\s+(?:semanas?|weeks?)`, (m) => ctx.today + 7 * count(m[1]));
  take(`hace\\s+${n}\\s+dias?|${n}\\s+days?\\s+ago`, (m) => ctx.today - count(m[1] ?? m[2]));
  // «de la mañana» is a part of the day, not tomorrow; «esta mañana» is today's.
  take("(?<!\\s(?:de|por|en) la\\s?|\\sesta\\s?)(?<=\\s)(?:manana|tomorrow)", () => ctx.today + 1);
  take("hoy|today", () => ctx.today);
  if (!hasDate) {
    const months = Object.keys(EN_MONTHS).join("|");
    const wd = `(?:(?:el\\s+)?(?:${Object.keys(WEEKDAYS).join("|")}),?\\s+)?`;
    const year = "(?:\\s+(?:del?\\s+)?((?:19|20)\\d{2}))?";
    const named = (y: Num, month: Num, dayOfMonth: Num) =>
      y ? civilDate(y, month, dayOfMonth) : comingDate(ctx.today, month, dayOfMonth);
    const written =
      firstDate(text, /\s(\d{4})-(\d{2})-(\d{2})(?=\s)/g, (m) => civilDate(m[1], m[2], m[3])) ??
      firstDate(text, /\s(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s)/g, (m) => {
        const [month, dayOfMonth] = ctx.locale === "en" ? [m[1], m[2]] : [m[2], m[1]];
        if (!m[3]) return comingDate(ctx.today, month, dayOfMonth);
        return civilDate(m[3].length === 2 ? 2000 + Number(m[3]) : m[3], month, dayOfMonth);
      }) ??
      // «3 mar» is 3 March; in «a las 3 mar» the number is an hour, and «mar» the day.
      firstDate(
        lower(),
        new RegExp(
          `(?<!\\sa las?)\\s${wd}(\\d{1,2})\\s+(?:de\\s+)?(${months})\\.?${year}(?=\\s)`,
          "g",
        ),
        (m) =>
          // In «10 a 12 mar» both numbers are hours too.
          m[2] === "mar" && /\d\s*(?:-|–|a|to|hasta)(?:\s+las?)?$/.test(lower().slice(0, m.index))
            ? null
            : named(m[3], EN_MONTHS[m[2] ?? ""], m[1]),
      ) ??
      // "dec 30", in English only; in "dec 10 am" and "dec 10 - 12" the number is a time.
      (ctx.locale === "en"
        ? firstDate(
            lower(),
            /(?<!\s\d{1,2})\s(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:,?\s+((?:19|20)\d{2}))?(?=\s)(?!\s*(?:am|pm|(?:-|–|to)\s*\d))/g,
            (m) => named(m[3], EN_MONTHS[m[1] ?? ""], m[2]),
          )
        : null);
    if (written) {
      day = written.day;
      hasDate = true;
      cut(written.match);
    } else if (!repeated) {
      const names = `(?:el\\s+|on\\s+|next\\s+|proximo\\s+)?(${Object.keys(WEEKDAYS).join("|")})`;
      // «viernes 13»: the next one there is, today included; in «viernes 10-12» and «viernes 10 2h» it is an hour.
      take(
        `${names}\\s+(\\d{1,2})(?=\\s)(?!\\s*(?:am|pm|(?:-|–|a|to|hasta)\\s*\\d)|\\s+(?:${LENGTH})\\s|\\s+(?:${norm(MORE)}|(?:de|por|en) la )|\\s+h\\s)`,
        (m) => {
          const w = WEEKDAYS[m[1] ?? ""];
          for (let d = ctx.today; d < ctx.today + 800; d++)
            if (weekday(d) === w && civilFromDays(d).d === Number(m[2])) return d;
          return null;
        },
      );
      take(names, (m) => {
        const target = WEEKDAYS[m[1] ?? ""] ?? 0;
        return ctx.today + ((target - weekday(ctx.today) + 6) % 7) + 1; // strictly after today
      });
    }
  }

  // Time.
  let start = null as number | null;
  let end = null as number | null;
  const impossible: [from: number, to: number][] = [];
  /** Cuts the first match whose hours exist; one that has none (a date, «31-02») stays whole in the title. */
  const takeTime = (re: RegExp, read: (m: RegExpMatchArray) => [number, number | null] | null) => {
    for (const m of text.matchAll(re)) {
      const [from, to] = [m.index, m.index + m[0].length];
      if (impossible.some(([a, b]) => from < b && a < to)) continue;
      const times = read(m);
      if (times) {
        cut(m);
        [start, end] = times;
        return true;
      }
      impossible.push([from, to]);
    }
    return false;
  };
  const readRange = (m: RegExpMatchArray): [number, number] | null => {
    const [, h1, m1, s1, more1, part1, h2, m2, s2, more2, part2] = m;
    const a = readHour(h1, m1, s1, more1, part1);
    const b = readHour(h2, m2, s2, more2, part2);
    if (!a || !b) return null;
    if (a.at === b.at) return [a.at, a.at + ctx.defaultDuration];
    // «de 9 a 10 de la noche», «11-1pm»: the half of the day is the end's, and the start is the nearest before it.
    const later = (a.at + HALF) % DAY;
    const near =
      a.loose && (s2 || part2) && nextAfter(later, b) - later < nextAfter(a.at, b) - a.at;
    const from = near ? later : a.at;
    return [from, nextAfter(from, b)];
  };
  const readSingle = ([, h, m, s, more, part]: RegExpMatchArray): [number, null] | null => {
    const hour = readHour(h, m, s, more, part);
    return hour && [hour.at, null];
  };
  const hours = Object.keys(HOUR_WORDS).join("|");
  const extra = `(?:\\s+(${MORE}))?(?:\\s+(${PART}))?`;
  const single = (re: string) => takeTime(new RegExp(`\\s${re}(?=\\s)`, "gi"), readSingle);
  const found =
    takeTime(
      new RegExp(
        `\\s(?:de\\s+|from\\s+|a\\s+(?=las?\\s))?(?:las?\\s+)?${PIECE}\\s*(?:-|–|a|to|hasta)\\s*(?:las?\\s+)?${PIECE}(?=\\s)`,
        "gi",
      ),
      readRange,
    ) ||
    single(`(?:a las|a la|at|@)\\s*(\\d{1,2})(?:[:.h](\\d{2}))?\\s*(am|pm)?h?${extra}`) ||
    single(`(?:a las|a la)\\s+(${hours})()()${extra}`) ||
    single(`(\\d{1,2})[:.](\\d{2})\\s*(am|pm)?h?${extra}`) ||
    single(`(\\d{1,2})()\\s*(am|pm)`) ||
    single(`(\\d{1,2})()()()\\s+(${PART})`) ||
    single(`(\\d{1,2})()()\\s+(${MORE})(?:\\s+(${PART}))?`) ||
    takeTime(/\s(?:al? |at )?(mediod[ií]a|noon)(?=\s)/gi, () => [HALF, null]) ||
    takeTime(/\s(?:a (?:la )?|at )?(medianoche|midnight)(?=\s)/gi, () => [DAY, null]) ||
    // «reunión 10 2h», and «todos los lunes 10»: a bare number is an hour only next to one of these.
    takeTime(new RegExp(`\\s(\\d{1,2})(?=\\s+(?:${LENGTH})\\s)`, "gi"), (m) =>
      readSingle([m[0], m[1] ?? ""]),
    ) ||
    (recurrence !== null && single("(\\d{1,2})(?=\\s*$)")) ||
    // «18h» is an hour; «2h», a length with nothing to start from, stays in the title.
    takeTime(/\s(\d{1,2})\s?h(\d{2})?(?=\s)/gi, (m) => (Number(m[1]) < 7 ? null : readSingle(m)));
  if (found && start !== null && end === null) {
    const m = text.match(new RegExp(`\\s${LENGTH}(?=\\s)`, "i"));
    const length = m
      ? Math.round(Number((m[1] ?? "0").replace(",", ".")) * 60) + Number(m[2] ?? m[3] ?? 0)
      : 0;
    if (m && length > 0) cut(m);
    end = start + (length || ctx.defaultDuration);
  }
  // 24:00 is the next day's 00:00.
  if (start !== null && end !== null && start >= DAY) {
    day += 1;
    start -= DAY;
    end -= DAY;
  }

  const title = text.replace(/\s+/g, " ").trim();
  return {
    title,
    day,
    allDay,
    start,
    end,
    calendarId,
    unknownCalendar,
    recurrence,
    hasDate,
    matched,
  };
}

/** «lunes», «sábados», "fridays". */
function dayOfWeek(word: string): number | null {
  const w = word.trim();
  return WEEKDAYS[w] ?? WEEKDAYS[w.replace(/s$/, "")] ?? null;
}

type Num = string | number | undefined;

/** The day of a written date, or null when it does not exist: it is never rolled over to another one. */
function civilDate(year: Num, month: Num, dayOfMonth: Num): CivilDay | null {
  const [y, m, d] = [Number(year), Number(month), Number(dayOfMonth)];
  return isCivilDate(y, m, d) ? daysFromCivil(y, m, d) : null;
}

/** A date written without its year: this year's, or next year's when it is already past. */
function comingDate(today: CivilDay, month: Num, dayOfMonth: Num): CivilDay | null {
  const now = civilFromDays(today);
  const [m, d] = [Number(month), Number(dayOfMonth)];
  const past = m < now.m || (m === now.m && d < now.d);
  return civilDate(past ? now.y + 1 : now.y, m, d);
}

/** The first match that is a date that exists; the others are plain text and stay in the title. */
function firstDate(
  text: string,
  re: RegExp,
  read: (m: RegExpMatchArray) => CivilDay | null,
): { match: RegExpMatchArray; day: CivilDay } | null {
  for (const match of text.matchAll(re)) {
    const day = read(match);
    if (day !== null) return { match, day };
  }
  return null;
}
