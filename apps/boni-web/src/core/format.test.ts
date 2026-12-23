import { afterEach, expect, it } from "vitest";
import {
  day,
  dayAndTime,
  dayOfInstant,
  moment,
  money,
  number,
  setFormatLanguage,
} from "./format.ts";

/** One format of money, numbers and dates per language (problems 101, 298 and 299). */
afterEach(() => setFormatLanguage("es"));
const plain = (s: string) => s.replace(/\s/g, " ");

it("problem 298 · money, numbers and days are the app's language's, and follow it when it changes", () => {
  const said = () =>
    [money(0), money(1234.5), money(-12.3), number(1261), day("2026-09-24")].map(plain);
  expect(said()).toEqual(["0,00 €", "1.234,50 €", "-12,30 €", "1.261", "24 sept 2026"]);
  setFormatLanguage("en");
  expect(said()).toEqual(["€0.00", "€1,234.50", "-€12.30", "1,261", "24 Sept 2026"]);
});

it("problem 452 · a moment has its month in letters, and «Hoy» with its hour when it is of today", () => {
  const at = (y: number, m: number, d: number, h: number, min = 0) => +new Date(y, m, d, h, min);
  const now = at(2026, 11, 21, 23, 59);
  const said = (ms: number, locale: string) => plain(moment(ms, locale, now));
  expect(said(at(2026, 11, 21, 21, 40), "es-ES")).toBe("Hoy, 21:40");
  expect(said(at(2026, 11, 20, 23, 59), "es-ES")).toBe("20 dic, 23:59");
  expect(said(at(2025, 11, 21, 21, 40), "es-ES")).toBe("21 dic 2025, 21:40");
  expect(said(at(2026, 11, 21, 0, 5), "en-GB")).toBe("Today, 00:05");
  expect(said(at(2026, 11, 20, 21, 40), "en-GB")).toBe("20 Dec, 21:40");
});

it("problem 489 · a day, a day and an hour, and a list's moment are written one way: the hour in two figures, the year where it is not this one", () => {
  const now = new Date(2026, 11, 24, 12).getTime();
  const at = new Date(2027, 0, 7, 9, 5).getTime();
  expect(dayAndTime(at)).toBe("7 ene 2027, 09:05");
  expect(dayAndTime("2027-01-07T09:05")).toBe("7 ene 2027, 09:05");
  expect(dayOfInstant(at)).toBe("7 ene 2027");
  expect(moment(at, undefined, now)).toBe("7 ene 2027, 09:05");
  expect(moment(new Date(2026, 11, 21, 0, 11).getTime(), undefined, now)).toBe("21 dic, 00:11");
  setFormatLanguage("en");
  expect(dayAndTime(at)).toBe("7 Jan 2027, 09:05");
  expect(moment(new Date(2026, 11, 21, 18, 11).getTime(), undefined, now)).toBe("21 Dec, 18:11");
});
