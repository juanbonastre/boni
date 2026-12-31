import { describe, expect, it } from "vitest";
import { daysFromCivil, parseQuickEvent } from "./index.ts";

const today = daysFromCivil(2025, 9, 17); // Wednesday
const ctx = {
  today,
  defaultDuration: 60,
  calendars: [
    { id: "teaching", name: "Docencia" },
    { id: "sport", name: "Deporte" },
  ],
};

describe("parseQuickEvent", () => {
  it("reads title, tomorrow, range and calendar", () => {
    const q = parseQuickEvent("clase FUP mañana 10-12 #docencia", ctx);
    expect(q).toMatchObject({
      title: "clase FUP",
      day: today + 1,
      start: 600,
      end: 720,
      calendarId: "teaching",
    });
  });
  it("reads minutes, 'de X a Y' and weekdays", () => {
    const q = parseQuickEvent("reunion viernes de 9:30 a 10:45", ctx);
    expect(q).toMatchObject({ title: "reunion", day: today + 2, start: 570, end: 645 });
  });
  it("keeps bare numbers in the title", () => {
    const q = parseQuickEvent("estudiar tema 3", ctx);
    expect(q).toMatchObject({ title: "estudiar tema 3", start: null, day: today });
  });
  it("single times get the default duration", () => {
    expect(parseQuickEvent("dentista a las 17:30", ctx)).toMatchObject({
      title: "dentista",
      start: 1050,
      end: 1110,
    });
    expect(parseQuickEvent("call at 5pm tomorrow", ctx)).toMatchObject({
      title: "call",
      start: 1020,
      end: 1080,
      day: today + 1,
    });
  });
  it("reads dates and all-day", () => {
    expect(parseQuickEvent("viaje 3/11 todo el dia", ctx)).toMatchObject({
      title: "viaje",
      allDay: true,
      day: daysFromCivil(2025, 11, 3),
    });
    expect(parseQuickEvent("cumple 24 de diciembre", ctx).day).toBe(daysFromCivil(2025, 12, 24));
  });
  it("reports whether a date was found", () => {
    expect(parseQuickEvent("viernes", ctx).hasDate).toBe(true);
    expect(parseQuickEvent("estudiar", ctx).hasDate).toBe(false);
  });
  it("weekday means the next one, strictly after today", () => {
    expect(parseQuickEvent("correr miercoles", ctx).day).toBe(today + 7);
  });
  it("matches a calendar by prefix and ignores unknown ones", () => {
    expect(parseQuickEvent("nadar #dep", ctx).calendarId).toBe("sport");
    expect(parseQuickEvent("nadar #zzz", ctx).calendarId).toBeNull();
  });
});

describe("parseQuickEvent: written dates", () => {
  const on = (y: number, m: number, d: number) => ({ ...ctx, today: daysFromCivil(y, m, d) });
  const spanish = on(2026, 12, 22);
  const english = { ...spanish, locale: "en" as const };

  it.each([
    "12/25",
    "31/02",
    "29/02",
    "0/0",
    "31/04/2027",
    "12/25/2026",
    "2026-02-31",
    "2026-13-01",
    "29 de febrero",
    "31 de abril",
    "0 enero",
  ])("«%s» does not exist: it stays in the title and the time is still read", (date) => {
    expect(parseQuickEvent(`cita ${date} 18:00`, spanish)).toEqual({
      title: `cita ${date}`,
      day: spanish.today,
      endDay: spanish.today,
      allDay: false,
      start: 1080,
      end: 1140,
      calendarId: null,
      unknownCalendar: null,
      recurrence: null,
      hasDate: false,
      matched: ["18:00"],
    });
  });

  it.each([
    ["25/12", 2026, 12, 25],
    ["22/12", 2026, 12, 22],
    ["31/12/2026", 2026, 12, 31],
    ["31/12/26", 2026, 12, 31],
    ["3/11", 2027, 11, 3],
    ["1 de enero", 2027, 1, 1],
    ["28 de febrero", 2027, 2, 28],
    ["2028-02-29", 2028, 2, 29],
    ["29/02/2028", 2028, 2, 29],
  ])("«%s» exists", (date, y, m, d) => {
    expect(parseQuickEvent(`cita ${date} 18:00`, spanish)).toMatchObject({
      title: "cita",
      day: daysFromCivil(y, m, d),
      start: 1080,
      hasDate: true,
    });
  });

  it("29 February counts in the year it would land on", () => {
    const leap = { day: daysFromCivil(2028, 2, 29), hasDate: true };
    for (const date of ["29/02", "29 de febrero"]) {
      expect(parseQuickEvent(`cita ${date}`, on(2028, 1, 10))).toMatchObject(leap);
      expect(parseQuickEvent(`cita ${date}`, on(2027, 12, 22))).toMatchObject(leap);
      expect(parseQuickEvent(`cita ${date}`, on(2027, 1, 10)).hasDate).toBe(false);
      expect(parseQuickEvent(`cita ${date}`, on(2028, 3, 1)).hasDate).toBe(false);
    }
  });

  it("a date that does not exist does not hide one that does", () => {
    expect(parseQuickEvent("sala 12/25 el 28/12", spanish)).toMatchObject({
      title: "sala 12/25",
      day: daysFromCivil(2026, 12, 28),
    });
    expect(parseQuickEvent("sala 12/25 mañana", spanish)).toMatchObject({
      title: "sala 12/25",
      day: spanish.today + 1,
    });
  });

  it.each([
    ["12/31", 2026, 12, 31],
    ["12/31/2027", 2027, 12, 31],
    ["1/2", 2027, 1, 2],
    ["2026-12-31", 2026, 12, 31],
    ["30 dec", 2026, 12, 30],
    ["dec 30", 2026, 12, 30],
    ["December 30", 2026, 12, 30],
    ["mar 5", 2027, 3, 5],
    ["sept 9", 2027, 9, 9],
  ])("English reads «%s» month first", (date, y, m, d) => {
    expect(parseQuickEvent(`dentist ${date} 10am`, english)).toMatchObject({
      title: "dentist",
      day: daysFromCivil(y, m, d),
      start: 600,
      hasDate: true,
    });
  });

  it.each(["25/12", "2/30", "0/0", "2026-02-31", "feb 30", "31 feb"])(
    "English does not read «%s» as a date",
    (date) => {
      expect(parseQuickEvent(`dentist ${date} 10am`, english)).toMatchObject({
        title: `dentist ${date}`,
        day: english.today,
        start: 600,
        hasDate: false,
      });
    },
  );

  it("a number after an English month that is a time stays a time", () => {
    expect(parseQuickEvent("call dec 10 am", english)).toMatchObject({
      title: "call dec",
      start: 600,
      hasDate: false,
    });
    expect(parseQuickEvent("call dec 10 - 12", english)).toMatchObject({ start: 600, end: 720 });
    // A day before the month wins, also when it does not exist.
    expect(parseQuickEvent("call 31 feb 10", english).hasDate).toBe(false);
  });

  it("day before month without a language and in Spanish; month names first only in English", () => {
    for (const c of [spanish, { ...spanish, locale: "es" as const }]) {
      expect(parseQuickEvent("cita 1/2", c).day).toBe(daysFromCivil(2027, 2, 1));
      expect(parseQuickEvent("cita dec 30", c)).toMatchObject({
        title: "cita dec 30",
        hasDate: false,
      });
    }
  });
});

describe("parseQuickEvent: times that do not exist", () => {
  const none = { start: null, end: null, hasDate: false, matched: [] };

  it.each([
    "cita 31-02",
    "cita 12-31",
    "cita 31 - 02 - 12",
    "cita de 10:30 a 25:00",
    "cita 10:30 - 25:00",
    "cita 10:75-11:30",
    "temas 31 a 45",
    "cita a las 25",
    "cita a las 10:75",
    "cita 25:00",
    "cita 30pm",
  ])("«%s» stays whole in the title, in both languages", (text) => {
    for (const locale of ["es", "en"] as const) {
      expect(parseQuickEvent(text, { ...ctx, locale })).toMatchObject({ title: text, ...none });
    }
  });

  it("one that does not exist does not hide one that does", () => {
    const at = (start: number, end: number) => ({ start, end });
    expect(parseQuickEvent("cita 31-02 10-12", ctx)).toMatchObject({
      title: "cita 31-02",
      ...at(600, 720),
      matched: ["10-12"],
    });
    expect(parseQuickEvent("cita 31-02 a las 17:30", ctx)).toMatchObject({
      title: "cita 31-02",
      ...at(1050, 1110),
    });
    expect(parseQuickEvent("sala 25:00 mañana 9:15", ctx)).toMatchObject({
      title: "sala 25:00",
      day: today + 1,
      ...at(555, 615),
    });
  });

  it.each([
    ["10-12", 600, 720],
    ["10:30–11:45", 630, 705],
    ["de 10 a 12", 600, 720],
    ["from 5 to 7pm", 1020, 1140],
    ["11-1", 660, 780],
    ["22-24", 1320, 1440],
    ["9h hasta 10.30", 540, 630],
    ["@ 9:05", 545, 605],
    ["12am", 0, 60],
  ])("«%s» is still a time", (text, start, end) => {
    expect(parseQuickEvent(`cita ${text}`, ctx)).toMatchObject({ title: "cita", start, end });
  });
});

/** Monday 21 December 2026, the day of the campaign's findings. */
const monday = { ...ctx, today: daysFromCivil(2026, 12, 21), repeats: () => true };
const read = (text: string, c: Parameters<typeof parseQuickEvent>[1] = monday) => {
  const q = parseQuickEvent(text, c);
  return [q.title, q.day - c.today, q.start, q.end];
};

describe("parseQuickEvent: an end after midnight (197, 198)", () => {
  it.each([
    ["Reunión 22:30-01:00", 1350, 1500],
    ["Reunión 23-1", 1380, 1500],
    ["Reunión 11pm-1am", 1380, 1500],
    ["Reunión 22-6", 1320, 1800],
    ["Reunión 10-2am", 1320, 1560],
    ["Reunión 14-3", 840, 900],
    ["Reunión 9:00-9:00", 540, 600],
    ["Reunión 9pm-11", 1260, 1380],
    ["Reunión 11-1pm", 660, 780],
    ["Reunión 9-5pm", 540, 1020],
    ["Reunión 8-10pm", 1200, 1320],
    ["Reunión 23:30", 1410, 1470],
  ])("«%s»", (text, start, end) => {
    expect(read(text)).toEqual(["Reunión", 0, start, end]);
  });

  it.each(["prueba 24:00", "prueba a las 24", "prueba medianoche", "prueba a medianoche"])(
    "«%s» is the next day's 00:00, and lasts",
    (text) => expect(read(text)).toEqual(["prueba", 1, 0, 60]),
  );
});

describe("parseQuickEvent: how an hour is said (199, 200)", () => {
  it.each([
    ["Reunión a las 5 de la tarde", 0, 1020, 1080],
    ["Reunión mañana 21h", 1, 1260, 1320],
    ["Reunión 18h", 0, 1080, 1140],
    ["Reunión mediodía", 0, 720, 780],
    ["Reunión al mediodia", 0, 720, 780],
    ["Reunión at noon", 0, 720, 780],
    ["Reunión a las 9 y media", 0, 570, 630],
    ["Reunión a las 9 y media de la noche", 0, 1290, 1350],
    ["Reunión a las 10 menos cuarto", 0, 585, 645],
    ["Reunión a las cinco y cuarto de la tarde", 0, 1035, 1095],
    ["Reunión a la una de la tarde", 0, 780, 840],
    ["Reunión a las 12 de la noche", 1, 0, 60],
    ["Reunión 9 de la noche", 0, 1260, 1320],
    ["Reunión de 9 a 10 de la mañana", 0, 540, 600],
    ["Reunión de 9 a 10 de la noche", 0, 1260, 1320],
    ["Reunión de 11 a 1 de la tarde", 0, 660, 780],
    ["Reunión de las 5 a las 6 de la tarde", 0, 1020, 1080],
    ["Reunión a las 5 a 6", 0, 300, 360],
    ["Reunión mañana a las 9 de la mañana", 1, 540, 600],
    ["Reunión at 5 in the afternoon", 0, 1020, 1080],
  ])("«%s»", (text, day, start, end) => {
    expect(read(text)).toEqual(["Reunión", day, start, end]);
  });

  it("«de la mañana» without an hour, or «esta mañana», is not tomorrow", () => {
    expect(read("Turno de la mañana")).toEqual(["Turno de la mañana", 0, null, null]);
    expect(read("Turno esta mañana")).toEqual(["Turno esta mañana", 0, null, null]);
  });
});

describe("parseQuickEvent: the day (201, 203, 317)", () => {
  it.each([
    ["Reunión en 3 días a las 10", 3],
    ["Reunión dentro de dos semanas a las 10", 14],
    ["Reunión in 3 days at 10", 3],
    ["Reunión ayer a las 10", -1],
    ["Reunión anteayer a las 10", -2],
    ["Reunión hace 3 días a las 10", -3],
    ["Reunión 1 de enero de 2020 a las 10", daysFromCivil(2020, 1, 1) - monday.today],
    ["Reunión 3 de ene. a las 10", 13],
    ["Reunión 3 mar a las 10", daysFromCivil(2027, 3, 3) - monday.today],
    ["Reunión lunes 21 a las 10", 0],
    ["Reunión viernes 13 a las 10", daysFromCivil(2027, 8, 13) - monday.today],
    ["Reunión lunes 4 de enero a las 10", 14],
    ["Reunión lunes a las 10", 7],
    ["Reunión a las 10 mar", 1],
  ])("«%s»", (text, day) => {
    expect(read(text)).toEqual(["Reunión", day, 600, 660]);
  });

  it("a number after a weekday that is an hour stays one", () => {
    expect(read("Reunión viernes 10-12")).toEqual(["Reunión", 4, 600, 720]);
    expect(read("Reunión viernes 10 a 12")).toEqual(["Reunión", 4, 600, 720]);
    expect(read("Reunión viernes 10 2h")).toEqual(["Reunión", 4, 600, 720]);
    expect(read("Reunión viernes 5pm")).toEqual(["Reunión", 4, 1020, 1080]);
    expect(read("Reunión viernes 5 de la tarde")).toEqual(["Reunión", 4, 1020, 1080]);
  });

  it("English reads the year too", () => {
    expect(read("Dentist dec 25 2027 10am", { ...monday, locale: "en" })).toEqual([
      "Dentist",
      daysFromCivil(2027, 12, 25) - monday.today,
      600,
      660,
    ]);
  });
});

describe("parseQuickEvent: how long, and which calendar (203)", () => {
  it.each([
    ["Reunión 10 2h", 600, 720],
    ["Reunión a las 10 durante 2 horas", 600, 720],
    ["Reunión 10:00 1h30", 600, 690],
    ["Reunión 10:00 1,5 h", 600, 690],
    ["Reunión at 10 45 min", 600, 645],
  ])("«%s»", (text, start, end) => {
    expect(read(text)).toEqual(["Reunión", 0, start, end]);
  });

  it("a length with no hour stays in the title", () => {
    expect(read("Estudiar 2h")).toEqual(["Estudiar 2h", 0, null, null]);
    expect(read("Correr 45 min")).toEqual(["Correr 45 min", 0, null, null]);
  });

  it("a calendar that is not there stays in the title, and is said", () => {
    expect(parseQuickEvent("Cena #inexistente", monday)).toMatchObject({
      title: "Cena #inexistente",
      calendarId: null,
      unknownCalendar: "inexistente",
    });
    expect(parseQuickEvent("Cena #dep", monday).unknownCalendar).toBeNull();
  });
});

describe("parseQuickEvent: repeated (202)", () => {
  const weekly = (...byWeekday: number[]) => ({ freq: "weekly", interval: 1, byWeekday });
  it.each([
    ["Reunión todos los lunes 10", 0, weekly(1)],
    ["Reunión todos los martes a las 10", 1, weekly(2)],
    ["Reunión every friday 10am", 4, weekly(5)],
    ["Reunión todos los martes y jueves 10-11", 1, weekly(2, 4)],
    ["Reunión cada sábado 10:00", 5, weekly(6)],
    ["Reunión todos los días a las 10", 0, { freq: "daily", interval: 1 }],
  ])("«%s»", (text, day, recurrence) => {
    expect(read(text)).toEqual(["Reunión", day, 600, 660]);
    expect(parseQuickEvent(text, monday).recurrence).toEqual(recurrence);
  });

  it("«cada informe» repeats nothing: the day said after it is the event's", () => {
    expect(read("Revisar cada informe el martes a las 10")).toEqual([
      "Revisar cada informe",
      1,
      600,
      660,
    ]);
    expect(read("Llamar a todos los padres el martes 10:00")).toEqual([
      "Llamar a todos los padres",
      1,
      600,
      660,
    ]);
  });

  it("in «10 a 12 mar» both numbers are hours and «mar» the day", () => {
    expect(read("Reunión de 10 a 12 mar")).toEqual(["Reunión", 1, 600, 720]);
  });

  it("where nothing repeats, the phrase stays whole in the title", () => {
    const once = { ...monday, repeats: () => false };
    expect(read("Reunión todos los lunes 10:00", once)).toEqual([
      "Reunión todos los lunes",
      0,
      600,
      660,
    ]);
    expect(parseQuickEvent("Meeting every friday", once)).toMatchObject({
      title: "Meeting every friday",
      recurrence: null,
      hasDate: false,
    });
  });
});

describe("parseQuickEvent: what the invented lines found (D-151)", () => {
  it.each([
    // The half of the day, said apart from the hour.
    ["Cena esta noche a las 9", ["Cena", 0, 1260, 1320]],
    ["Cena esta noche 9:30", ["Cena", 0, 1290, 1350]],
    ["Café esta tarde a las cinco", ["Café", 0, 1020, 1080]],
    ["Reunión mañana por la tarde a las 5", ["Reunión", 1, 1020, 1080]],
    ["Reunión mañana por la tarde de 5 a 7", ["Reunión", 1, 1020, 1140]],
    ["Reunión a las 9 mañana por la noche", ["Reunión", 1, 1260, 1320]],
    ["Reunión mañana por la mañana a las 9", ["Reunión", 1, 540, 600]],
    ["Reunión a las 5 mañana de la tarde", ["Reunión", 1, 1020, 1080]],
    ["Cena esta noche con Ana a las 9", ["Cena esta noche con Ana", 0, 1260, 1320]],
    ["Médico mañana por la tarde, a las 5", ["Médico", 1, 1020, 1080]],
    ["Guardia esta noche 22-7", ["Guardia", 0, 1320, 1860]],
    ["Guardia esta noche de 10 a 8", ["Guardia", 0, 1320, 1920]],
    ["Comida esta tarde de 11 a 1", ["Comida", 0, 660, 780]],
    ["Fiesta esta noche a las 12:30", ["Fiesta", 1, 30, 90]],
    ["Fiesta esta noche a la 1 de la madrugada", ["Fiesta", 1, 60, 120]],
    // One that is of something else changes no hour and loses no word.
    ["Turno de la noche 22-7", ["Turno de la noche", 0, 1320, 1860]],
    ["Llamar a las 10 al turno de la tarde", ["Llamar al turno de la tarde", 0, 600, 660]],
    [
      "Reunión a las 10 para la cena de esta noche",
      ["Reunión para la cena de esta noche", 0, 600, 660],
    ],
    ["Reunión 9:30, por la noche cena", ["Reunión, por la noche cena", 0, 570, 630]],
    ["Reunión a las 9 y por la tarde médico", ["Reunión y por la tarde médico", 0, 540, 600]],
    ["Fiesta esta noche a las 2", ["Fiesta", 1, 120, 180]],
    ["Fiesta esta noche de 10 a 2", ["Fiesta", 0, 1320, 1560]],
    ["Dinner tonight at 9", ["Dinner", 0, 1260, 1320]],
    // «p. m.», with its points.
    ["Reunión a las 9 p. m.", ["Reunión", 0, 1260, 1320]],
    ["Reunión 9:30 p.m.", ["Reunión", 0, 1290, 1350]],
    ["Reunión viernes 10 p. m.", ["Reunión", 4, 1320, 1380]],
    // Twelve.
    ["Reunión a las 12 de la mañana", ["Reunión", 0, 720, 780]],
    ["Reunión a las 12 menos cuarto de la noche", ["Reunión", 0, 1425, 1485]],
    ["Reunión mañana a las 12 de la noche", ["Reunión", 2, 0, 60]],
    ["Reunión de 12 a 2 de la noche", ["Reunión", 1, 0, 120]],
    ["Reunión a las 0 menos cuarto", ["Reunión", 0, 1425, 1485]],
    ["Reunión a las 12:30 de la noche", ["Reunión", 1, 30, 90]],
    ["Reunión de 10 a 12:30 de la noche", ["Reunión", 0, 1320, 1470]],
    // The minutes said after the hour.
    ["Reunión a las 9 y diez", ["Reunión", 0, 550, 610]],
    ["Reunión a las nueve menos veinte", ["Reunión", 0, 520, 580]],
    ["Reunión a las 9 y 20 de la noche", ["Reunión", 0, 1280, 1340]],
    ["Visita a las 10 y 12", ["Visita y 12", 0, 600, 660]],
    ["Cena a las 9 y cinco personas", ["Cena y cinco personas", 0, 540, 600]],
    ["Reunión 9h", ["Reunión", 0, 540, 600]],
    ["Dentista mañana 9h30", ["Dentista", 1, 570, 630]],
    ["Reunión a las 21 horas", ["Reunión", 0, 1260, 1320]],
    // A number of the title, or how long it lasts, is not when it starts.
    ["Mesa para 4 a las 21:00", ["Mesa para 4", 0, 1260, 1320]],
    ["Mesa para 4 21h", ["Mesa para 4", 0, 1260, 1320]],
    ["Estudiar tema 3 todos los lunes", ["Estudiar tema 3", 0, null, null]],
    ["Estudiar 2h mañana a las 9", ["Estudiar", 1, 540, 660]],
    ["Reunión de 2h a las 9", ["Reunión", 0, 540, 660]],
    ["Turno de 12h mañana a las 8", ["Turno", 1, 480, 1200]],
    ["9h reunión 14h comida", ["reunión comida", 0, 540, 1380]],
    ["Party tonight at 9-11", ["Party", 0, 1260, 1380]],
    ["Estudiar 2h a las 9", ["Estudiar", 0, 540, 660]],
    ["Estudiar a las 9 1 hora y media", ["Estudiar", 0, 540, 630]],
    // The signs that close a phrase.
    ["Reunión mañana, a las 9", ["Reunión", 1, 540, 600]],
    ["Reunión mañana a las 9, con Ana", ["Reunión, con Ana", 1, 540, 600]],
    ["Reunión, el lunes a las 9.", ["Reunión", 7, 540, 600]],
    ["¿Reunión mañana?", ["¿Reunión?", 1, null, null]],
    ["Reunión  a  las 9", ["Reunión", 0, 540, 600]],
    // The words that lead to a date go with it.
    ["Reunión el 28/12", ["Reunión", 7, null, null]],
    ["Reunión el lunes 28/12", ["Reunión", 7, null, null]],
    ["Reunión el día 28 de diciembre", ["Reunión", 7, null, null]],
    ["Reunión el lunes que viene", ["Reunión", 7, null, null]],
    ["Informe para el próximo viernes", ["Informe", 4, null, null]],
    ["Entregar antes del viernes", ["Entregar antes del", 4, null, null]],
    ["Cena (viernes a las 9)", ["Cena (viernes a las 9)", 0, null, null]],
    // Two days apart are not one of them.
    ["Partido el 9 y el 10 de enero", ["Partido el 9 y el 10 de enero", 0, null, null]],
    ["Cena mañana, llevar vino", ["Cena, llevar vino", 1, null, null]],
    ["Finish this tomorrow", ["Finish this", 1, null, null]],
    ["Finish it this friday", ["Finish it", 4, null, null]],
    // The sea is no Tuesday, and a year has four figures.
    ["Viaje al mar", ["Viaje al mar", 0, null, null]],
    ["Paseo por el mar mañana", ["Paseo por el mar", 1, null, null]],
    ["Watch the sun", ["Watch the sun", 0, null, null]],
    ["Reunión 31/12/202", ["Reunión 31/12/202", 0, null, null]],
    // A letter that is two when taken apart does not move what is cut.
    ["한국 mañana a las 10", ["한국", 1, 600, 660]],
  ])("«%s»", (text, is) => expect(read(text)).toEqual(is));

  it("a calendar's name takes no sign that closes the phrase", () => {
    expect(parseQuickEvent("Clase #docencia, mañana", monday)).toMatchObject({
      title: "Clase",
      calendarId: "teaching",
      day: monday.today + 1,
    });
  });
});

describe("parseQuickEvent: how long, in words (D-162)", () => {
  it.each([
    ["Correr a las 9 media hora", ["Correr", 0, 540, 570]],
    ["Correr media hora a las 9", ["Correr", 0, 540, 570]],
    ["Reunión a las 9 una hora", ["Reunión", 0, 540, 600]],
    ["Reunión a las 9 durante una hora y media", ["Reunión", 0, 540, 630]],
    ["Reunión mañana a las 9, dos horas y cuarto", ["Reunión", 1, 540, 675]],
    ["Reunión a las 9 tres cuartos de hora", ["Reunión", 0, 540, 585]],
    ["Reunión a las 9 un cuarto de hora", ["Reunión", 0, 540, 555]],
    ["Reunión a las 9 veinte minutos", ["Reunión", 0, 540, 560]],
    ["Reunión a las 9 cuarenta y cinco minutos", ["Reunión", 0, 540, 585]],
    ["Reunión a las 9 1 hora y 20 minutos", ["Reunión", 0, 540, 620]],
    ["Reunión de unas dos horas a las 9", ["Reunión", 0, 540, 660]],
    ["Reunión a la una una hora", ["Reunión", 0, 60, 120]],
    ["Reunión a las 9 1 hora 30 minutos", ["Reunión", 0, 540, 630]],
    ["Reunión a las 9 una hora 30 minutos", ["Reunión", 0, 540, 630]],
    ["Reunión a las 9 hora y media", ["Reunión", 0, 540, 630]],
    ["Reunión 9:30 hora y media", ["Reunión", 0, 570, 660]],
    ["Reunión casi 2h a las 9", ["Reunión", 0, 540, 660]],
    ["Call at 9 for 1 hour 15 minutes", ["Call", 0, 540, 615]],
    ["Call at 9 for 1 hour and a half", ["Call", 0, 540, 630]],
    ["A 30 minute call at 9", ["A call", 0, 540, 570]],
    ["The 2 hour exam at 9", ["The exam", 0, 540, 660]],
    // A fraction of an hour is no day.
    ["Reunión 1/2 hora a las 9", ["Reunión", 0, 540, 570]],
    ["Reunión 3/4 de hora a las 9", ["Reunión", 0, 540, 585]],
    // What the length was of keeps its name alone.
    ["Media hora de inglés a las 9", ["inglés", 0, 540, 570]],
    ["30 min de yoga a las 9", ["yoga", 0, 540, 570]],
    ["Examen de una hora de inglés a las 9", ["Examen de inglés", 0, 540, 600]],
    ["Call at 9 half an hour", ["Call", 0, 540, 570]],
    ["Call at 9 for an hour and a half", ["Call", 0, 540, 630]],
    ["Call at 9 two hours", ["Call", 0, 540, 660]],
    ["Call at 9 two and a half hours", ["Call", 0, 540, 690]],
    // An amount of time that is not how long it lasts, or may not be: it stays.
    ["Beber agua cada media hora a las 9", ["Beber agua cada media hora", 0, 540, 600]],
    ["Beber agua cada 2h a las 9", ["Beber agua cada 2h", 0, 540, 600]],
    ["Llegar media hora antes a las 9", ["Llegar media hora antes", 0, 540, 600]],
    ["Llegar hora y media antes a las 9:15", ["Llegar hora y media antes", 0, 555, 615]],
    ["Estudiar una hora al día a las 9", ["Estudiar una hora al día", 0, 540, 600]],
    ["Examen en 2 horas a las 9", ["Examen en 2 horas", 0, 540, 600]],
    ["Más de una hora de cola a las 9", ["Más de una hora de cola", 0, 540, 600]],
    ["A las 9 y diez minutos dentista", ["y diez minutos dentista", 0, 540, 600]],
    ["Una o dos horas a las 9", ["Una o dos horas", 0, 540, 600]],
    [
      "Llegar con media hora de antelación a las 9",
      ["Llegar con media hora de antelación", 0, 540, 600],
    ],
    ["Pedir una hora al médico a las 9", ["Pedir una hora al médico", 0, 540, 600]],
    ["Hotel a 2h de Madrid a las 9", ["Hotel a 2h de Madrid", 0, 540, 600]],
    ["Call half an hour before lunch at 9", ["Call half an hour before lunch", 0, 540, 600]],
    // With no hour to start from, all of it is the title, and a number before it is of something else.
    ["Correr media hora", ["Correr media hora", 0, null, null]],
    ["Llamar en una hora", ["Llamar en una hora", 0, null, null]],
    ["Leer 10 media hora", ["Leer 10 media hora", 0, null, null]],
  ])("«%s»", (text, is) => expect(read(text)).toEqual(is));
});

describe("parseQuickEvent: several days (D-162)", () => {
  const on = (y: number, m: number, d: number) => daysFromCivil(y, m, d);
  /** Said on Tuesday 22 December 2026, unless it says when: the title, its first day and its last. */
  const days = (text: string, now = on(2026, 12, 22), locale: "es" | "en" = "es") => {
    const q = parseQuickEvent(text, { ...ctx, today: now, locale });
    return [q.title, q.day, q.endDay];
  };
  const trip = [on(2026, 12, 28), on(2027, 1, 3)];

  it.each([
    "Viaje del 28/12 al 3/1",
    "Viaje 28/12 al 3/1",
    "Viaje 28/12 - 3/1",
    "Viaje 28/12-3/1",
    "Viaje 28/12/26-3/1/27",
    "Del 28/12 al 3/1 Viaje",
    "Viaje, del 28/12 al 3/1.",
    "Viaje desde el 28/12 hasta el 3/1",
    "Viaje del 28 de diciembre al 3 de enero",
    "Viaje del 28 dic al 3 ene",
    "Viaje del 28 al 3 de enero",
    "Viaje del 28 al 3 de enero de 2027",
    "Viaje del día 28 de diciembre al día 3 de enero",
    "Viaje del lunes 28 al domingo 3",
    "Viaje del lunes 28/12 al domingo 3/1",
    "Viaje del lunes al 3/1",
    "Viaje del 2026-12-28 al 2027-01-03",
    "Viaje del 28/12/2026 al 3/1",
    "Viaje del 28/12 al 3/1/2027",
    "Viaje del lunes 28 al 3",
  ])("«%s» goes over the end of the year", (text) => {
    expect(days(text)).toEqual(["Viaje", ...trip]);
  });

  it.each([
    "Trip from 12/28 to 1/3",
    "Trip 12/28 - 1/3",
    "Trip dec 28 to jan 3",
    "Trip from Dec 28, 2026 to Jan 3, 2027",
    "Trip 28 december to 3 january",
  ])("«%s», in English", (text) => {
    expect(days(text, undefined, "en")).toEqual(["Trip", ...trip]);
  });

  it("the ones that have begun are these, and the ones that are over, next year's", () => {
    const text = "Viaje del 28/12 al 3/1";
    expect(days(text, on(2026, 12, 30))).toEqual(["Viaje", ...trip]);
    expect(days(text, on(2027, 1, 3))).toEqual(["Viaje", ...trip]);
    expect(days(text, on(2027, 1, 4))).toEqual(["Viaje", on(2027, 12, 28), on(2028, 1, 3)]);
    // The next course, not the one that ends in two weeks.
    expect(days("Curso del 1/9 al 30/6", on(2026, 6, 15))).toEqual([
      "Curso",
      on(2026, 9, 1),
      on(2027, 6, 30),
    ]);
    expect(days("Viaje del lunes 21 al viernes 25", on(2026, 12, 23))).toEqual([
      "Viaje",
      on(2026, 12, 21),
      on(2026, 12, 25),
    ]);
  });

  it("other ways to say some days", () => {
    const march = [on(2027, 3, 3), on(2027, 3, 5)];
    expect(days("Congreso del 3 al 5 de marzo")).toEqual(["Congreso", ...march]);
    expect(days("Congreso 3-5 marzo")).toEqual(["Congreso", ...march]);
    expect(days("Congreso del 3 al 5 mar")).toEqual(["Congreso", ...march]);
    expect(days("Viaje del lunes al viernes")).toEqual(["Viaje", on(2026, 12, 28), on(2027, 1, 1)]);
    // A number after the last day of the week is of what follows.
    expect(days("Hotel del viernes al domingo 2 personas")).toEqual([
      "Hotel 2 personas",
      on(2026, 12, 25),
      on(2026, 12, 27),
    ]);
    expect(days("Obras del 1/1 al 31/12")).toEqual(["Obras", on(2027, 1, 1), on(2027, 12, 31)]);
    expect(days("Trip dec 23 to 27", undefined, "en")).toEqual([
      "Trip",
      on(2026, 12, 23),
      on(2026, 12, 27),
    ]);
    expect(days("Viaje desde hoy hasta el viernes")).toEqual([
      "Viaje",
      on(2026, 12, 22),
      on(2026, 12, 25),
    ]);
  });

  it("what can be read in two ways, or does not exist, stays whole and gives no day", () => {
    for (const text of [
      "Clase de lunes a viernes",
      "Clase viernes - domingo",
      "Congreso de 3 a 5 de marzo",
      "Congreso de 10 a 12 marzo",
      "Viaje del 5/3 al 3/3",
      "Viaje del 5/3/2027 al 3/3/2027",
      "Viaje del 28/2 al 31/2",
      "Viaje del 28/12 al 28/12",
      "Viaje del lunes al viernes 8",
      // That Thursday is in September, and the 3rd is before the 5th.
      "Viaje del lunes 28 al jueves 30",
      "Viaje del 5 al 3 de marzo",
      // On which of the two days?
      "Mover la cita de hoy a mañana",
      "Pasar la clase del martes al jueves",
      "Todos los días del 3 al 5 de marzo",
      "Todos los lunes del 28/12 al 3/1",
    ]) {
      const q = parseQuickEvent(text, { ...ctx, today: on(2026, 12, 22) });
      expect([q.title, q.hasDate, q.start], text).toEqual([text, false, null]);
    }
    const q = parseQuickEvent("Hablar mañana del horario de lunes a viernes de 9 a 10", monday);
    expect(q).toMatchObject({
      title: "Hablar del horario de lunes a viernes",
      day: monday.today + 1,
      endDay: monday.today + 1,
      start: 540,
    });
  });

  it("several days have no hour of their own: what is said of it stays in the title", () => {
    const q = parseQuickEvent("Curso del 28/12 al 3/1 de 9 a 14 #docencia", {
      ...ctx,
      today: on(2026, 12, 22),
    });
    expect(q).toMatchObject({ title: "Curso de 9 a 14", start: null, calendarId: "teaching" });
    expect([q.day, q.endDay]).toEqual(trip);
  });

  it("hours stay hours: «10-12 mar», «viernes 10 a 12» and the ones beside a date", () => {
    expect(read("Reunión 10-12 mar")).toEqual(["Reunión", 1, 600, 720]);
    expect(read("Reunión viernes 10 - 12")).toEqual(["Reunión", 4, 600, 720]);
    expect(read("Clase de lunes a viernes 9 a 14")).toEqual([
      "Clase de lunes a viernes",
      0,
      540,
      840,
    ]);
    // The number before the dash may be the title's: only the date is read, as ever.
    expect(read("Tema 8 - 12/1").slice(0, 1)).toEqual(["Tema 8 -"]);
    expect(days("Examen tema 3 - 12 de enero")).toEqual([
      "Examen tema 3 -",
      on(2027, 1, 12),
      on(2027, 1, 12),
    ]);
  });
});
