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
