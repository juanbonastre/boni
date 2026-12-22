import { afterEach, expect, it } from "vitest";
import { day, money, number, setFormatLanguage } from "./format.ts";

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
