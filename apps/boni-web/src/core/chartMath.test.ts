import { afterEach, describe, expect, it } from "vitest";
import * as M from "./chartMath.ts";
import { setFormatLanguage } from "./format.ts";

/** How a chart's figures and axes are written (task 223): the same decimals side by side, and each unit's own words. */
afterEach(() => setFormatLanguage("es"));

describe("an axis' labels", () => {
  it("problem 349 · are short as the language writes them, and never rounded to another number", () => {
    const written = (max: number) => M.ticks(max).map((v) => M.compact(v));
    expect(written(6000)).toEqual(["0", "2 mil", "4 mil", "6 mil"]);
    expect(written(4700)).toEqual(["0", "2 mil", "4 mil", "6 mil"]);
    expect(M.compact(1250)).toBe("1,25 mil");
    setFormatLanguage("en");
    expect(written(6000)).toEqual(["0", "2K", "4K", "6K"]);
    expect(M.compact(1_250_000)).toBe("1.25M");
  });

  it("problem 406 · of a time go by whole hours", () => {
    const written = (max: number) => M.axisTicks(max, 4, "min").map((v) => M.compact(v, "min"));
    expect(written(2160)).toEqual(["0min", "10h", "20h", "30h", "40h"]);
    expect(written(45)).toEqual(["0min", "20min", "40min", "1h"]);
  });

  it("task 245 · go under zero as far as the values do, and zero is one of them", () => {
    expect(M.ticks(0, 4, -870)).toEqual([-1000, -750, -500, -250, 0]);
    expect(M.ticks(870, 4, -719)).toEqual([-1000, -500, 0, 500, 1000]);
    expect(M.ticks(3, 4, -100)).toEqual([-100, -50, 0, 50]);
    const time = M.axisTicks(60, 4, "min", -300);
    expect(time.map((v) => M.compact(v, "min"))).toEqual(["-6h", "-4h", "-2h", "0min", "2h"]);
  });
});

describe("values shown together", () => {
  const all = (values: number[], unit: string, o?: { short?: boolean; digits?: number }) =>
    values.map(M.alike(values, unit, o));

  it("problems 404 to 406 · have the same decimals", () => {
    expect(all([-4952.5, 12], "EUR")).toEqual(["-4.952,50 €", "12,00 €"]);
    expect(all([90, 136.4], "EUR", { short: true })).toEqual(["90 €", "136 €"]);
    expect(all([90, 82.29], "EUR", { short: true })).toEqual(["90,00 €", "82,29 €"]);
    expect(all([1234, 2.5], "")).toEqual(["1.234,0", "2,5"]);
    expect(all([1234, 2], "")).toEqual(["1.234", "2"]);
    const shares = [51.62, 30, 18.38];
    expect(shares.map(M.shares(shares))).toEqual(["51,6 %", "30,0 %", "18,4 %"]);
    setFormatLanguage("en");
    expect(all([-4952.5, 12], "EUR")).toEqual(["-€4,952.50", "€12.00"]);
    expect(shares.map(M.shares(shares))).toEqual(["51.6%", "30.0%", "18.4%"]);
  });

  it("task 277 · in another currency are written in it, one Intl does not know after its number", () => {
    expect(all([4952.5, 12], "USD")).toEqual(["4.952,50 US$", "12,00 US$"]);
    expect(all([4952.5, 12], "JPY", { short: true })).toEqual(["4.953 JPY", "12 JPY"]);
    expect(M.formatAuto(1260.5, "GBP")).toBe("1.261 GBP");
    expect(M.formatAuto(3, "yenes de viaje")).toBe("3,00 yenes de viaje");
    expect(M.formatAuto(3, "")).toBe("3");
  });

  it("problem 406 · of a time are hours and minutes, never bare minutes", () => {
    expect(all([2160, 90, 45, 0, -90, 62.4], "min")).toEqual([
      "36h",
      "1h 30min",
      "45min",
      "0min",
      "-1h 30min",
      "1h 2min",
    ]);
  });
});
