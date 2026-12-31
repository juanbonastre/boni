/**
 * What quick create understands, tried with thousands of invented lines (task 399, D-151): each is put together from a
 * title, a day and an hour whose meaning is known, and has to be read as exactly that. The seed is fixed, so a run is
 * always the same one; to look for more by hand, change the seed and the number of lines.
 */
import { describe, expect, it } from "vitest";
import { rng } from "../../entities/src/random.test-util.ts";
import {
  type CivilDay,
  civilFromDays,
  daysFromCivil,
  type Locale,
  parseQuickEvent,
  type QuickContext,
  weekday,
} from "./index.ts";

const SEED = 399;
const LINES = 4000;

type Random = ReturnType<typeof rng>;
interface Said<T> {
  text: string;
  is: T;
}

const TITLES = {
  es: [
    "cita",
    "Reunión con Ana",
    "clase de inglés",
    "viaje al mar",
    "sol y mar",
    "comprar pan y leche",
    "estudiar tema 3",
    "mesa para 4",
    "Llamar a Íñigo",
    "🎂 cumple",
    "revisar 2 informes",
    "entregar 1.234,5 kg",
    "turno de la tarde",
    "médico, dentista",
  ],
  en: [
    "call",
    "Meeting with Ana",
    "study chapter 3",
    "table for 4",
    "watch the sun",
    "🎂 party",
    "finish this",
    "log on",
  ],
} as const;

const MONTHS = {
  es: "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre",
  en: "january february march april may june july august september october november december",
};
const DAYS = {
  es: "domingo lunes martes miércoles jueves viernes sábado",
  en: "sunday monday tuesday wednesday thursday friday saturday",
};
const NUMBERS = { es: "una dos tres cuatro cinco seis siete ocho nueve diez once doce" };
const two = (n: number) => String(n).padStart(2, "0");

/** A day as people write it. */
function someDay(r: Random, today: CivilDay, es: boolean): Said<CivilDay> {
  const lang = es ? "es" : "en";
  const n = 2 + r.int(11);
  const word = (NUMBERS.es.split(" ")[n - 1] ?? "") as string;
  const ahead = today + r.int(365);
  const c = civilFromDays(ahead);
  const any = daysFromCivil(1980 + r.int(80), 1 + r.int(12), 1 + r.int(28));
  const a = civilFromDays(any);
  const week = r.int(7);
  const name = DAYS[lang].split(" ")[week] as string;
  const next = today + ((week - weekday(today) + 6) % 7) + 1;
  const month = (m: number) => {
    const whole = MONTHS[lang].split(" ")[m - 1] as string;
    return r.int(3) ? whole : whole.slice(0, 3);
  };
  const said = (text: string, is: CivilDay): Said<CivilDay> => ({ text, is });
  const inFigures = (d: typeof c) =>
    es ? `${d.d}/${r.int(2) ? d.m : two(d.m)}` : `${d.m}/${r.int(2) ? d.d : two(d.d)}`;
  const forms: Said<CivilDay>[] = es
    ? [
        said("hoy", today),
        said("mañana", today + 1),
        said("pasado mañana", today + 2),
        said("ayer", today - 1),
        said("anteayer", today - 2),
        said("para mañana", today + 1),
        said(`en ${r.int(2) ? n : word} días`, today + n),
        said(`dentro de ${r.int(2) ? n : word} semanas`, today + 7 * n),
        said(`hace ${n} días`, today - n),
        said(`${r.pick(["", "el ", "este ", "próximo ", "el próximo ", "para el "])}${name}`, next),
        said(`el ${name} que viene`, next),
        said(`${r.pick(["", "el ", "el día "])}${c.d} de ${month(c.m)}`, ahead),
        said(`${c.d} ${month(c.m)}`, ahead),
        said(`el ${DAYS.es.split(" ")[weekday(ahead)]} ${c.d} de ${month(c.m)}`, ahead),
        said(`${r.pick(["", "el "])}${a.d} de ${month(a.m)} de ${a.y}`, any),
      ]
    : [
        said("today", today),
        said("tomorrow", today + 1),
        said("day after tomorrow", today + 2),
        said("yesterday", today - 1),
        said(`in ${n} days`, today + n),
        said(`in ${n} weeks`, today + 7 * n),
        said(`${n} days ago`, today - n),
        said(`${r.pick(["", "on ", "next ", "this "])}${name}`, next),
        said(`${r.pick(["", "on "])}${month(c.m)} ${c.d}`, ahead),
        said(`${c.d} ${month(c.m)}`, ahead),
        said(`${r.pick(["", "on "])}${month(a.m)} ${a.d} ${a.y}`, any),
      ];
  const on = r.pick(es ? ["", "el ", "el día ", "para el "] : ["", "on "]);
  return r.pick([
    ...forms,
    said(`${on}${inFigures(c)}`, ahead),
    said(`${on}${inFigures(a)}/${a.y}`, any),
    said(`${on}${a.y}-${two(a.m)}-${two(a.d)}`, any),
    ...(c.y < 2100 ? [said(`${on}${inFigures(c)}/${two(c.y % 100)}`, ahead)] : []),
  ]);
}

/** Several days, from today to ten months on, as people write them; most of the long ones go over a year's end. */
function someSpan(r: Random, today: CivilDay, es: boolean): Said<[CivilDay, CivilDay]> {
  const lang = es ? "es" : "en";
  const first = today + r.int(300);
  const last = first + 1 + r.int(r.pick([6, 25, 60]));
  const [a, b] = [civilFromDays(first), civilFromDays(last)];
  const month = (c: typeof a, whole = r.int(3) > 0) => {
    const word = MONTHS[lang].split(" ")[c.m - 1] as string;
    return whole ? word : word.slice(0, 3);
  };
  const figures = (c: typeof a) => (es ? `${c.d}/${c.m}` : `${c.m}/${c.d}`);
  const iso = (c: typeof a) => `${c.y}-${two(c.m)}-${two(c.d)}`;
  const name = (day: CivilDay) => DAYS[lang].split(" ")[weekday(day)] as string;
  const [from, to] = es
    ? r.pick([
        ["del ", " al "],
        ["", " al "],
        ["desde el ", " hasta el "],
      ] as [string, string][])
    : r.pick([
        ["from ", " to "],
        ["", " to "],
        ["", " - "],
        ["from ", " until "],
      ] as [string, string][]);
  const both = (x: string, y: string) => `${from}${x}${to}${y}`;
  const forms = [
    both(figures(a), figures(b)),
    `${figures(a)}-${figures(b)}`,
    `${figures(a)} - ${figures(b)}`,
    both(`${figures(a)}/${a.y}`, `${figures(b)}/${b.y}`),
    both(figures(a), `${figures(b)}/${b.y}`),
    both(`${figures(a)}/${a.y}`, figures(b)),
    both(iso(a), iso(b)),
    both(`${name(first)} ${figures(a)}`, `${name(last)} ${figures(b)}`),
  ];
  const of = es ? " de " : " ";
  forms.push(both(`${a.d}${of}${month(a)}`, `${b.d}${of}${month(b)}`));
  if (!es) forms.push(both(`${month(a)} ${a.d}`, `${month(b)} ${b.d}`));
  // «Del 28 al 3 de enero»: the month is said once. In «tema 3 - 5 de enero» the number may be the title's.
  if (last - first < (a.m === b.m ? 28 : 22) && to !== " - ") {
    forms.push(both(`${a.d}`, `${b.d}${of}${month(b, true)}`));
    forms.push(both(`${a.d}`, `${b.d}${of}${month(b, true)}${es ? " de" : ""} ${b.y}`));
    if (a.m === b.m) forms.push(`${a.d}-${b.d}${of}${month(b, true)}`);
  }
  if (es && last - first < 7 && first - today < 28)
    forms.push(
      both(`${name(first)} ${a.d}`, `${name(last)} ${b.d}`).replace(/^(?=\p{L}+ \d)/u, "del "),
    );
  if (es && first > today && first - today < 8 && last - first < 7)
    forms.push(`del ${name(first)} al ${name(last)}`);
  return { text: r.pick(forms), is: [first, last] };
}

/** A day that is repeated, from its first one on. */
function someDays(r: Random, today: CivilDay, es: boolean) {
  const names = DAYS[es ? "es" : "en"].split(" ");
  const [a, b] = [r.int(7), r.int(7)];
  const first = (week: number) => (week - weekday(today) + 7) % 7;
  const [each, and, every] = es
    ? [r.pick(["todos los", "cada"]), "y", "todos los días"]
    : ["every", "and", "every day"];
  const weekly = (...days: number[]) => ({
    freq: "weekly" as const,
    interval: 1,
    byWeekday: [...new Set(days)].sort((x, y) => x - y),
  });
  return r.pick([
    { text: every, is: today, recurrence: { freq: "daily" as const, interval: 1 } },
    { text: `${each} ${names[a]}`, is: today + first(a), recurrence: weekly(a) },
    {
      text: `${each} ${names[a]} ${and} ${names[b]}`,
      is: today + Math.min(first(a), first(b)),
      recurrence: weekly(a, b),
    },
  ]);
}

interface Hours {
  start: number;
  end: number | null;
}

/** An hour of «esta noche», from six in the evening to five in the morning, and the one after it. */
const night = (h12: number): [number, number] => {
  const start = h12 === 12 ? 1440 : h12 < 6 ? 1440 + h12 * 60 : 720 + h12 * 60;
  return [start, start + 60];
};

/** An hour, or two, as people write them. */
function someHours(r: Random, es: boolean): Said<Hours> {
  const h = r.int(24);
  const m = r.pick([0, 0, 5, 15, 30, 45, 59]);
  const at = (text: string, start: number, end: number | null = null): Said<Hours> => ({
    text,
    is: { start, end },
  });
  const h12 = h % 12 || 12;
  const half = h < 12 ? "a" : "p";
  const mm = m ? `:${two(m)}` : "";
  const pm = r.pick([`${half}m`, ` ${half}m`, ` ${half}. m.`, ` ${half}.m.`, `${half}.m.`]);
  /** The hour's own part of the day; before dawn, «de la madrugada». */
  const part =
    h < 6 ? "de la madrugada" : h < 13 ? "de la mañana" : h < 20 ? "de la tarde" : "de la noche";
  // Under twelve hours: «15:00-6:30» ends in the afternoon.
  const later = 1 + r.int(719);
  const end = h * 60 + m + later;
  const clock = (x: number) => `${Math.floor(x / 60) % 24}:${two(x % 60)}`;
  const figures = `${h}:${two(m)}`;
  const both = [
    at(figures, h * 60 + m),
    at(`${h}.${two(m)}`, h * 60 + m),
    at(`${h12}${mm}${pm}`, h * 60 + m),
    at(`${figures}-${clock(end)}`, h * 60 + m, end),
    at(`${figures} - ${clock(end)}`, h * 60 + m, end),
    at(`${h12}${mm}${pm} - ${clock(end)}`, h * 60 + m, end),
    ...(h >= 7 ? [at(`${h}h`, h * 60), at(`${h}h${two(m)}`, h * 60 + m)] : []),
    ...(h >= 13 ? [at(`${h - 2}-${h}`, (h - 2) * 60, h * 60)] : []),
  ];
  if (!es)
    return r.pick([
      ...both,
      at(`at ${h}`, h * 60),
      at(`at ${h12}${mm}${pm}`, h * 60 + m),
      at(`from ${h12}${mm}${pm} to ${clock(end)}`, h * 60 + m, end),
      at("at noon", 720),
      at("at midnight", 1440),
      ...(h >= 13 && h < 18 ? [at(`at ${h12} in the afternoon`, h * 60)] : []),
    ]);
  const to = (n: number) => (n === 1 ? "a la" : "a las");
  const inWords = NUMBERS.es.split(" ")[h12 - 1] as string;
  const hour = r.pick([`${to(h12)} ${h12}`, `${to(h12)} ${inWords}`]);
  const [more, minutes] = r.pick([
    ["", 0],
    [" en punto", 0],
    [" y media", 30],
    [" y cuarto", 15],
    [" menos cuarto", -15],
    [" y diez", 10],
    [" menos veinticinco", -25],
  ] as [string, number][]);
  return r.pick([
    ...both,
    at(`${to(h)} ${h}`, h * 60),
    at(`${to(h)} ${figures}`, h * 60 + m),
    at(`${to(h)} ${h} horas`, h * 60),
    at(`${figures} h`, h * 60 + m),
    at(`${hour}${more} ${part}`, (h * 60 + minutes + 1440) % 1440),
    at(`de ${figures} a ${clock(end)}`, h * 60 + m, end),
    at(`desde ${to(h).slice(2)} ${figures} hasta las ${clock(end)}`, h * 60 + m, end),
    at("a mediodía", 720),
    at("a medianoche", 1440),
    at("a las 12 de la noche", 1440),
    at("a las 12 y media de la noche", 1470),
    ...(m === 0 ? [] : [at(`a las 12:${two(m)} de la noche`, 1440 + m)]),
    at(`esta noche de ${h12} a ${(h12 % 12) + 1}`, ...night(h12)),
    at(`esta noche ${22}-${1 + (h % 9)}`, 1320, 1440 + 60 * (1 + (h % 9))),
    ...(h >= 13 && h < 20 ? [at(`esta tarde ${hour}`, h * 60)] : []),
    ...(h >= 20 ? [at(`esta noche ${hour}`, h * 60), at(`${hour} por la noche`, h * 60)] : []),
  ]);
}

const LENGTHS: Said<number>[] = [
  { text: "2h", is: 120 },
  { text: "1h30", is: 90 },
  { text: "1,5 h", is: 90 },
  { text: "45 min", is: 45 },
];
const LENGTHS_ES: Said<number>[] = [
  { text: "durante 3 horas", is: 180 },
  { text: "1 hora y media", is: 90 },
  { text: "media hora", is: 30 },
  { text: "una hora", is: 60 },
  { text: "durante dos horas y cuarto", is: 135 },
  { text: "tres cuartos de hora", is: 45 },
  { text: "1/2 hora", is: 30 },
  { text: "veinte minutos", is: 20 },
  { text: "2 horas y 10 minutos", is: 130 },
];
const LENGTHS_EN: Said<number>[] = [
  { text: "half an hour", is: 30 },
  { text: "for an hour and a half", is: 90 },
  { text: "two hours", is: 120 },
  { text: "for forty-five minutes", is: 45 },
];

const same = (s: string) => s;
const upper = (s: string) => s.toUpperCase();
const apart = (s: string) => s.normalize("NFD");

interface Line {
  text: string;
  ctx: QuickContext;
  is: ReturnType<typeof read>;
}

function line(r: Random): Line {
  const es = r.int(3) > 0;
  const locale: Locale = es ? "es" : "en";
  const today = daysFromCivil(2024 + r.int(8), 1 + r.int(12), 1 + r.int(28));
  const title = r.pick(es ? TITLES.es : TITLES.en);
  const days = r.int(8) ? null : someDays(r, today, es);
  const span = days || r.int(5) ? null : someSpan(r, today, es);
  const one = days ?? (r.int(4) ? someDay(r, today, es) : null);
  const day = span ? { text: span.text, is: span.is[0] } : one;
  const hours = !span && r.int(4) ? someHours(r, es) : null;
  // «En 2 días a las 9 2h»: how long, only where the end is not said.
  const length =
    hours && hours.is.end === null && !r.int(4)
      ? r.pick([...LENGTHS, ...(es ? LENGTHS_ES : LENGTHS_EN)])
      : null;
  const calendar = !r.int(5);
  const when = [hours && [hours.text, length?.text].filter(Boolean).join(" "), day?.text].filter(
    (x) => typeof x === "string",
  );
  if (r.int(2)) when.reverse();
  if (calendar) when.splice(r.int(when.length + 1), 0, "#docencia");
  // Before the title, after it, or on its two sides.
  const parts = r.int(4) ? [title, ...when] : [...when.slice(0, 1), title, ...when.slice(1)];
  // "Chapter 3 may 5": a day before the month wins, by rule, and nobody could tell.
  if (!es && /\d (?:\S+ )?[a-z]{3,9} \d/.test(parts.join(" ")) && /\d$/.test(title)) return line(r);
  // «Tema 3 9h» may be nine hours from three on, and "finish this friday" a Friday.
  const said = parts.join(" ");
  if (
    /\d (?:[7-9]|1[0-2])h/.test(said) ||
    /\b(?:this|on) (?!to|yes|day|in |#|at |\d+ days)/.test(said)
  )
    if (/(?:\d|this|on)$/.test(title)) return line(r);
  // Typed all in capitals, or its accents as some keyboards send them, it says the same.
  const typed = r.pick([same, same, same, upper]);
  const sent = r.pick([same, same, same, apart]);
  const text = `${parts.join(r.int(5) ? " " : ", ")}${r.int(8) || parts.at(-1) === title ? "" : "."}`;
  const start = hours?.is.start ?? null;
  const over = start !== null && start >= 1440 ? 1440 : 0;
  const end = start === null ? null : (hours?.is.end ?? start + (length?.is ?? 60));
  const ctx: QuickContext = {
    today,
    locale,
    defaultDuration: 60,
    calendars: [{ id: "teaching", name: "Docencia" }],
    repeats: () => true,
  };
  return {
    text: sent(typed(text)),
    ctx,
    is: {
      title: typed(title),
      day: (day?.is ?? today) + (over ? 1 : 0),
      endDay: span?.is[1] ?? (day?.is ?? today) + (over ? 1 : 0),
      start: start === null ? null : start - over,
      end: end === null ? null : end - over,
      calendarId: calendar ? "teaching" : null,
      hasDate: day !== null,
      recurrence: days?.recurrence ?? null,
    },
  };
}

const read = (text: string, ctx: QuickContext) => {
  const { title, day, endDay, start, end, calendarId, hasDate, recurrence } = parseQuickEvent(
    text,
    ctx,
  );
  return { title, day, endDay, start, end, calendarId, hasDate, recurrence };
};

describe("D-151 · quick create, with invented lines", () => {
  it(`reads each as what it says (seed ${SEED})`, () => {
    const r = rng(SEED);
    const wrong: unknown[] = [];
    for (let i = 0; i < LINES && wrong.length < 25; i++) {
      const { text, ctx, is } = line(r);
      const got = read(text, ctx);
      if (JSON.stringify(got) !== JSON.stringify(is))
        wrong.push({ text, today: JSON.stringify(civilFromDays(ctx.today)), got, is });
    }
    expect(wrong).toEqual([]);
  });

  it(`loses nothing of any line, and never makes an hour that is none (seed ${SEED})`, () => {
    const r = rng(SEED);
    const plain = ["casa", "Ana", "niño", "x", "한국", "İzmir", "🎂", "Œuvre", "km"];
    const near =
      "a al la las el de del en y o por para at on in the to from for next this cada every todos los hace dentro menos media cuarto punto durante - – : . , / # #docencia #otro ( ) ? h am pm p. m. a.m. horas min días semanas media hora y 28/12 al 3/1 - mañana tarde noche madrugada pasado hoy ayer mar sun may dec lunes viernes enero 3 mar. mediodía medianoche todo día 31/02 29/2 12/25 2026-13-01 25:00 24:00 24 0 00 12 9 10 9:75 7h30 9:30 10-12 1.234,5 31/12/202 99h -5 1e9 una dos nueve veinte".split(
        " ",
      );
    for (let i = 0; i < LINES; i++) {
      const words = Array.from({ length: 1 + r.int(9) }, () => r.pick(r.int(4) ? near : plain));
      const repeats = r.int(2) > 0;
      const ctx: QuickContext = {
        today: daysFromCivil(2026, 1, 1) + r.int(900),
        locale: r.pick(["es", "en"]),
        defaultDuration: 60,
        calendars: [{ id: "teaching", name: "Docencia" }],
        repeats: () => repeats,
      };
      const text = words.join(" ");
      const q = read(text, ctx);
      const why = `${JSON.stringify(text)} ${ctx.locale} ${JSON.stringify(q)}`;
      const isPlain = (w: string) => plain.includes(w);
      const left = q.title.split(" ").map((w) => w.replace(/[,;.:!?)]+$/, ""));
      expect(left.filter(isPlain), why).toEqual(words.filter(isPlain));
      for (const w of left) expect(text, why).toContain(w);
      if (q.start === null) expect(q.end, why).toBeNull();
      else {
        expect(q.start >= 0 && q.start < 1440, why).toBe(true);
        expect((q.end ?? 0) > q.start, why).toBe(true);
      }
      expect(q.endDay === q.day || (q.endDay > q.day && q.start === null), why).toBe(true);
      if (!q.hasDate) expect([0, 1], why).toContain(q.day - ctx.today);
      const when = ({ title: _, ...rest }: typeof q) => rest;
      for (const other of [text.toUpperCase(), apart(text), words.join("  \u00a0")])
        expect(when(read(other, ctx)), `${JSON.stringify(other)} for ${why}`).toEqual(when(q));
    }
  });
});
