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
      allDay: false,
      start: 1080,
      end: 1140,
      calendarId: null,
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
      title: "sala 12/25 el",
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
