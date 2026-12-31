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
/** `norm`, a letter for a letter: what is found in it is cut from the text at the same place. */
const flat = (s: string): string =>
  s.replace(/[^ -~]|[A-Z]/g, (c) => (norm(c).length === c.length ? norm(c) : c));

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
/** Where something was cut: what was on its two sides is not read as said together («2h mañana a las 9»). */
const GONE = "\uE000";
/** A word ends here: before a space, or the sign that closes a phrase («mañana, a las 9.»). */
const END = "(?=[,;.:!?]*\\s)";
/** What is added to an hour («las 9 y media»). */
const MORE = "y (?:media|cuarto)|menos cuarto|en punto";
/** After «a las» and in a range, the minutes too («las 9 y diez»), not «las 9 y diez personas»; in figures, only where nothing else can follow. */
const MINUTES_MORE = `${MORE}|(?:y|menos) (?:(?:cinco|diez|veinte|veinticinco)(?!\\s+(?!las\\s|los\\s)[^\\s\\d]{3,}s\\s)|(?:0?5|[1-5][05])(?=\\s+(?:${PART})|[,;.:!?\\s${GONE}]*$))`;
/** «pm», «p. m.», and the «h» or «horas» after an hour in figures. */
const HALVES = "(am|pm|[ap]\\.\\s?m\\.?)";
const HOURS = "(?:horas?|hours?|hrs?|h)";
const PIECE = `(\\d{1,2})(?:[:.h](\\d{2}))?(?:\\s*${HALVES})?(?:\\s*${HOURS})?(?:\\s+(${MINUTES_MORE}))?(?:\\s+(${PART}))?`;
/** «2h», «2 horas», «1,5 h», «1h30», «1 hora y media», «90 min»: how long, when the text says also when. */
const LENGTH = `(?:durante\\s+|de\\s+|for\\s+)?(?:(\\d{1,2}(?:[.,]\\d)?)\\s*${HOURS}(?:\\s*(\\d{1,2})(?:\\s*(?:minutos?|minutes?|mins?|m))?|\\s+y (media|cuarto))?|(\\d{1,3})\\s*(?:minutos?|minutes?|mins?))`;
/** «Antes del lunes»: what goes before the «de» says something of its own, and stays whole. */
const OWN = "(?<!\\s(?:antes|después|despues|partir|luego))";
/** The words that led to a day («para mañana»), which say nothing without it. */
const LEADS = new RegExp(`\\s(?:para|for)\\s*$|${OWN}\\sde\\s*$`, "iu");
/** Those of a date or a day of the week too («para el lunes», "this friday"); "finish this today" keeps its own. */
const DATE_LEADS = new RegExp(
  `(?:${OWN}\\sdel|\\s(?:el|on|(?:el\\s+)?pr[oó]ximo))(?:\\s+d[ií]a)?\\s*$`,
  "iu",
);
const WEEKDAY_LEADS = /\s(?:este|this)\s*$/iu;
/** «Del 3 al 5 de marzo» is several days, which one line does not make: it stays whole, not as its last one. */
const DAYS_BEFORE = /\s\d{1,2}\s+(?:al|y|e|and)(?:\s+el)?$/;
/** The afternoon or the night said apart from the hour, before it («esta noche con Ana a las 9») or beside it. */
const THIS_PART = "esta (?:tarde|noche)|tonight|this (?:afternoon|evening)";
/** And only beside the hour or the day («mañana por la tarde a las 5»): elsewhere it is of something else. */
const BESIDE = `${THIS_PART}|por la (?:manana|tarde|noche)|in the (?:morning|afternoon|evening)`;
const TOUCHES = `[,\\s]*${GONE}`;
const MORE_MINUTES: Record<string, number> = {
  media: 30,
  cuarto: 15,
  cinco: 5,
  diez: 10,
  veinte: 20,
  veinticinco: 25,
};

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
  const said = HOUR_WORDS[norm(h ?? "")] ?? Number(h);
  let hh = said;
  const mm = Number(m ?? 0);
  const half = suffix ? (/^p/i.test(suffix) ? "pm" : "am") : partOf(hh, part);
  if (half === "pm" && hh < 12) hh += 12;
  // «Las 12 de la noche» end the day, as «medianoche» does.
  if (half === "am" && hh === 12) hh = !suffix && atNight(part) ? 24 : 0;
  if (hh > 24 || mm > 59 || (said === 24 && mm > 0)) return null;
  const [sign, added] = norm(more ?? "").split(/\s+/);
  const minutes = sign === "en" ? 0 : (MORE_MINUTES[added ?? ""] ?? Number(added ?? 0));
  if (minutes > 59) return null;
  const extra = sign === "menos" ? -minutes : minutes;
  // «01:00» is written as a clock shows it: it is one in the morning.
  const loose = !half && said >= 1 && said <= 12 && !/^0\d/.test(h ?? "");
  const at = hh * 60 + mm + extra;
  // «Las 0 menos cuarto» are the day's last.
  return { at: at < 0 ? at + DAY : at, loose };
}

const atNight = (part: string | undefined) => /noche|night/.test(norm(part ?? ""));

/** The half of the day a part of it means for an hour: «las 2 de la noche» is before dawn, «las 9» is not. */
function partOf(hh: number, part: string | undefined): "am" | "pm" | "" {
  if (!part) return "";
  const p = norm(part);
  // «Las 12 de la mañana» are noon.
  if (/manana/.test(p) && hh === 12) return "pm";
  if (/manana|madrugada|morning/.test(p)) return "am";
  if (atNight(p)) return hh === 12 || hh < 6 ? "am" : "pm";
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
  let text = ` ${input.normalize("NFC").replaceAll(GONE, " ").replace(/\s+/g, " ").trim()} `;
  const matched: string[] = [];
  const cut = (m: RegExpMatchArray, label: string | null = m[0].trim()) => {
    if (m.index === undefined) return;
    text = `${text.slice(0, m.index)} ${GONE}${text.slice(m.index + m[0].length)}`;
    if (label !== null) matched.push(label);
  };
  /** Cuts a day with the words that led to it, which stay out of what it is called. */
  const cutDate = (m: RegExpMatchArray, ...leads: RegExp[]) => {
    cut(m);
    let at = (m.index ?? 0) + 1;
    for (const words of [...leads, LEADS]) {
      const lead = text.slice(0, at).match(words);
      if (lead?.index === undefined) continue;
      text = `${text.slice(0, lead.index)} ${text.slice(at)}`;
      at = lead.index + 1;
    }
  };
  const lower = () => flat(text);
  const find = (words: string): RegExpMatchArray | null =>
    lower().match(new RegExp(`\\s(?:${words})${END}`));

  // Calendar: #name (accent and case insensitive prefix match).
  let calendarId: string | null = null;
  let unknownCalendar: string | null = null;
  const tag = text.match(/\s#([^\s#]*[^\s#,;.:!?])/);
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

  const whole = text.match(new RegExp(`\\s(todo el dia|todo el día|all day|all-day)${END}`, "i"));
  if (whole) cut(whole, "todo el dia");
  const allDay = whole !== null;

  // Date.
  let day = ctx.today;
  let hasDate = false;
  let recurrence: Recurrence | null = null;
  const take = (
    words: string,
    on: (m: RegExpMatchArray) => CivilDay | null,
    ...leads: RegExp[]
  ): boolean => {
    if (hasDate) return false;
    const m = find(words);
    const to = m && on(m);
    if (m === null || to === null) return false;
    day = to;
    hasDate = true;
    cutDate(m, ...leads);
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
    // «Al mar» and "the sun" are no days, nor is the one of «sol y mar»; «el mar» is one only with its date.
    const noDay = (more = "") =>
      `(?<!\\s(?:al|del|de|un|la|y|the|a|and|in${more})\\s+(?:mar|sun|sat))`;
    const wd = `(?:(?:${Object.keys(WEEKDAYS).join("|")})${noDay()},?\\s+)?`;
    const year = "(?:\\s+(?:del?\\s+)?((?:19|20)\\d{2}))?";
    const named = (y: Num, month: Num, dayOfMonth: Num) =>
      y ? civilDate(y, month, dayOfMonth) : comingDate(ctx.today, month, dayOfMonth);
    const written =
      firstDate(lower(), new RegExp(`\\s${wd}([1-9]\\d{3})-(\\d{2})-(\\d{2})${END}`, "g"), (m) =>
        civilDate(m[1], m[2], m[3]),
      ) ??
      // A year has four figures, or the last two: «31/12/202» is one half written.
      firstDate(
        lower(),
        new RegExp(`\\s${wd}(\\d{1,2})/(\\d{1,2})(?:/([1-9]\\d{3}|\\d{2}))?${END}`, "g"),
        (m) => {
          const [month, dayOfMonth] = ctx.locale === "en" ? [m[1], m[2]] : [m[2], m[1]];
          if (!m[3]) return comingDate(ctx.today, month, dayOfMonth);
          return civilDate(m[3].length === 2 ? 2000 + Number(m[3]) : m[3], month, dayOfMonth);
        },
      ) ??
      // «3 mar» is 3 March; in «a las 3 mar» the number is an hour, and «mar» the day.
      firstDate(
        lower(),
        new RegExp(
          `(?<!\\s(?:a las?|at))\\s${wd}(\\d{1,2})\\s+(?:de\\s+)?(${months})\\.?${year}${END}`,
          "g",
        ),
        (m) =>
          // In «10 a 12 mar» both numbers are hours too.
          m[2] === "mar" && /\d\s*(?:-|–|a|to|hasta)(?:\s+las?)?$/.test(lower().slice(0, m.index))
            ? null
            : DAYS_BEFORE.test(lower().slice(0, m.index))
              ? null
              : named(m[3], EN_MONTHS[m[2] ?? ""], m[1]),
      ) ??
      // "dec 30", in English only; in "dec 10 am" and "dec 10 - 12" the number is a time.
      (ctx.locale === "en"
        ? firstDate(
            lower(),
            /(?<!(?<!\sat)\s\d{1,2})\s(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:,?\s+((?:19|20)\d{2}))?(?=[,;.:!?]*\s)(?!\s*(?:[ap]\.?\s?m\b|(?:-|–|to)\s*\d))/g,
            (m) => named(m[3], EN_MONTHS[m[1] ?? ""], m[2]),
          )
        : null);
    if (written) {
      day = written.day;
      hasDate = true;
      cutDate(written.match, DATE_LEADS);
    } else if (!repeated) {
      const names = `(?:next\\s+)?(${Object.keys(WEEKDAYS).join("|")})`;
      // «viernes 13»: the next one there is, today included; in «viernes 10-12» and «viernes 10 2h» it is an hour.
      take(
        `${names}${noDay()}\\s+(\\d{1,2})${END}(?!\\s*(?:[ap]\\.?\\s?m\\b|(?:-|–|a|to|hasta)\\s*\\d)|\\s+(?:${LENGTH})${END}|\\s+(?:${norm(MORE)}|${norm(PART)}|(?:de|por|en) la )|\\s+${HOURS}${END})`,
        (m) => {
          const w = WEEKDAYS[m[1] ?? ""];
          for (let d = ctx.today; d < ctx.today + 800; d++)
            if (weekday(d) === w && civilFromDays(d).d === Number(m[2])) return d;
          return null;
        },
        WEEKDAY_LEADS,
        DATE_LEADS,
      );
      take(
        `${names}${noDay("|el")}(?:\\s+(?:que viene|proximo))?`,
        (m) => {
          const target = WEEKDAYS[m[1] ?? ""] ?? 0;
          return ctx.today + ((target - weekday(ctx.today) + 6) % 7) + 1; // strictly after today
        },
        WEEKDAY_LEADS,
        DATE_LEADS,
      );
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
  /** The part of the day said apart from the hour whose place is `at` in `line`, and whether it touches what was cut. */
  const partApart = (line: string, at: number) => {
    const beside =
      line.match(new RegExp(`\\s(${BESIDE})(?=${TOUCHES})`)) ??
      line.match(new RegExp(`(?<=${GONE}\\s*)\\s(${BESIDE}|de la (?:tarde|noche))${END}`));
    const before = beside ?? line.match(new RegExp(`\\s(${THIS_PART})${END}`));
    if (!before || (!beside && (before.index ?? 0) > at)) return null;
    const night = /noche|night/.test(before[0]);
    const half = night ? "at night" : /tarde|noon|evening/.test(before[0]) ? "in the evening" : "";
    return { half, night, cut: beside };
  };
  /** An hour that starts something, with what the line says of it elsewhere: «esta noche a las 9», «a la 1». */
  const startOf = (m: RegExpMatchArray, own: Hour | null, again: (part: string) => Hour | null) => {
    if (!own) return null;
    const from = m.index ?? 0;
    const apart = partApart(
      flat(`${text.slice(0, from)} ${GONE}${text.slice(from + m[0].length)}`),
      from,
    );
    let at = own.at;
    // «Esta tarde de 11 a 1» starts before noon.
    if (own.loose && apart?.half && (apart.night || at < 600 || at >= HALF))
      at = again(apart.half)?.at ?? at;
    // The hours before dawn of a night belong to the day after.
    return { at: apart?.night && at < 6 * 60 ? at + DAY : at };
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
    // «De 12 a 2 de la noche» starts as the day ends.
    const nearest = near ? later || (atNight(part2) ? DAY : 0) : a.at;
    const from = startOf(m, { at: nearest, loose: a.loose && !s2 && !part2 }, (part) =>
      readHour(h1, m1, s1, more1, part),
    );
    return from && [from.at, nextAfter(from.at, b)];
  };
  const readSingle = (match: RegExpMatchArray): [number, null] | null => {
    const [, h, m, s, more, part] = match;
    const from = startOf(match, readHour(h, m, s, more, part), (half) =>
      readHour(h, m, s, more, half),
    );
    return from && [from.at, null];
  };
  const hours = Object.keys(HOUR_WORDS).join("|");
  const extra = `(?:\\s+(${MINUTES_MORE}))?(?:\\s+(${PART}))?`;
  const single = (re: string) => takeTime(new RegExp(`\\s${re}${END}`, "gi"), readSingle);
  // A number that nothing says is an hour goes with what is before it, «tema 3 a las 10», and one that says how long
  // is not when it starts: «reunión de 2h a las 9».
  const toHour = "\\s+(?:a\\s+las?|at)\\s";
  const long = `[1-6]\\s?${HOURS}\\s?\\d{0,2}(?:\\s+y\\s+\\S+)?${toHour}`;
  const lead = `(?!(?:de\\s+)?${long})(?:(?:de|desde|from|at)\\s+(?:las?\\s+)?|(?:a\\s+)?las?\\s+|(?!\\d{1,2}${toHour}))`;
  const withH = (hour: string) =>
    takeTime(new RegExp(`\\s(${hour})\\s?h(\\d{2})?${END}`, "gi"), readSingle);
  const found =
    takeTime(
      new RegExp(
        `\\s${lead}${PIECE}\\s*(?:-|–|a|to|hasta)\\s*(?:las?\\s+)?${PIECE}${END}(?!\\s+de\\s+(?:${Object.keys(MONTHS).join("|")})\\b)`,
        "gi",
      ),
      readRange,
    ) ||
    single(
      `(?:a las|a la|at|@)\\s*(\\d{1,2})(?:[:.h](\\d{2}))?(?:\\s*${HALVES})?(?:\\s*${HOURS})?${extra}`,
    ) ||
    single(`(?:a las|a la)\\s+(${hours})()()${extra}`) ||
    single(`(\\d{1,2})[:.](\\d{2})(?:\\s*${HALVES})?(?:\\s*${HOURS})?${extra}`) ||
    single(`(\\d{1,2})()\\s*${HALVES}`) ||
    single(`(\\d{1,2})()()()\\s+(${PART})`) ||
    single(`(\\d{1,2})()()\\s+(${MORE})(?:\\s+(${PART}))?`) ||
    takeTime(new RegExp(`\\s(?:al? |at )?(mediod[ií]a|noon)${END}`, "gi"), () => [HALF, null]) ||
    takeTime(new RegExp(`\\s(?:a (?:la )?|at )?(medianoche|midnight)${END}`, "gi"), () => [
      DAY,
      null,
    ]) ||
    // «Mesa para 4 21h»: nothing lasts so long.
    withH("(?<=\\s\\d{1,2}\\s)(?:1[3-9]|2\\d)") ||
    // «reunión 10 2h», and «todos los lunes 10»: a bare number is an hour only next to one of these.
    takeTime(new RegExp(`\\s(\\d{1,2})(?=\\s+(?:${LENGTH})${END})`, "gi"), (m) =>
      readSingle(Object.assign([m[0], m[1] ?? ""] as [string, string], { index: m.index })),
    ) ||
    (recurrence !== null &&
      takeTime(
        new RegExp(`(?<=${GONE}\\s*)\\s(\\d{1,2})(?=[,;.:!?\\s${GONE}]*$)`, "g"),
        readSingle,
      )) ||
    // «9h» is an hour; «2h», a length with nothing to start from, stays in the title.
    withH("0?[7-9]|[12]\\d");
  // Beside the hour or the day it was read with them; elsewhere it stays in the title.
  const told = found && partApart(lower(), text.length)?.cut;
  if (told) cutDate(told);
  if (found && start !== null && end === null) {
    const m = text.match(new RegExp(`\\s${LENGTH}${END}`, "i"));
    const length = m
      ? Math.round(Number((m[1] ?? "0").replace(",", ".")) * 60) +
        (m[3] ? (MORE_MINUTES[m[3].toLowerCase()] ?? 0) : Number(m[2] ?? m[4] ?? 0))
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

  const title = titleLeft(text);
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

/** What is left of the text once the rest was read, without the signs that only closed what was cut. */
function titleLeft(text: string): string {
  if (!text.includes(GONE)) return text.replace(/\s+/g, " ").trim();
  const [first = "", ...rest] = text.split(GONE).map((s) => s.replace(/\s+/g, " "));
  let out = first.trim();
  for (const piece of rest) {
    const signs = /^[,;.:!?]*/.exec(piece)?.[0] ?? "";
    const more = piece.slice(signs.length).trim();
    // «Cena mañana, llevar vino» keeps its comma; one that closes nothing goes.
    const kept = more && out && !/[,;.:!?]$/.test(out) ? signs : signs.replace(/[,;.:]/g, "");
    out = `${out}${kept} ${more}`.trim();
  }
  let [from, to] = [0, out.length];
  while (from < to && ",;:!? ".includes(out.charAt(from))) from++;
  while (to > from && ",;: ".includes(out.charAt(to - 1))) to--;
  return out.slice(from, to);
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
