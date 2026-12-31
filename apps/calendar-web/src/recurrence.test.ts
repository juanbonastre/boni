/** What «Repetir» offers and says of a repetition by the weekday of the month (task 306). */
import { daysFromCivil } from "@boni/calendar";
import { describe, expect, it } from "vitest";
import {
  monthlyChoices,
  nthText,
  ownPicks,
  pickedOn,
  pickName,
  picksOf,
  presetOf,
  recurrenceLabel,
  ruleOf,
  severalText,
} from "./recurrence.ts";

const day = (y: number, m: number, d: number) => daysFromCivil(y, m, d);
const said = (d: number) =>
  monthlyChoices(d).map((x) => (x.nth ? nthText(x, "es") : "el día del mes"));

describe("a repetition by the weekday of the month (task 306)", () => {
  it("offers the ones the event's own day is: a fourth one that is the last is both, a fifth one only the last", () => {
    expect(said(day(2026, 12, 8))).toEqual(["el día del mes", "el segundo martes"]);
    expect(said(day(2027, 2, 23))).toEqual([
      "el día del mes",
      "el cuarto martes",
      "el último martes",
    ]);
    expect(said(day(2026, 12, 29))).toEqual(["el día del mes", "el último martes"]);
    expect(ruleOf("last", day(2026, 12, 29))).toEqual({
      freq: "monthly",
      interval: 1,
      byWeekday: [2],
      nth: -1,
    });
  });

  it("says and keeps one counted from another day, as another zone's clock tells it", () => {
    const wednesday = day(2026, 12, 9);
    const after = { freq: "monthly", interval: 1, byWeekday: [3], nth: 2, offset: 1 } as const;
    const rule = { ...after, byWeekday: [3] };
    expect(recurrenceLabel(rule, "es", 2026)).toBe("Cada mes, el día después del segundo martes");
    expect(recurrenceLabel(rule, "en", 2026)).toBe("Every month, the day after the second Tuesday");
    // It is among the ones to choose from, so that the dialog saves it as it was.
    expect(monthlyChoices(wednesday, rule).at(-1)).toEqual({ byWeekday: [3], nth: 2, offset: 1 });
    expect(presetOf(rule, wednesday)).toBe("custom");
  });
});

describe("D-116 · a repetition on several days of the month (task 365)", () => {
  const tuesday = day(2026, 12, 8);
  const on = (by: "weekday" | "number", n: number[], d = tuesday) => ({
    freq: "monthly" as const,
    interval: 1,
    ...pickedOn(by, n, d),
  });

  it("says each of them, in both languages, whatever order they were picked in", () => {
    const said = (r: ReturnType<typeof on>) =>
      (["es", "en"] as const).map((l) => recurrenceLabel(r, l, 2026));
    expect(said(on("weekday", [4, 2]))).toEqual([
      "Cada mes, el segundo y el cuarto martes",
      "Every month, on the second and the fourth Tuesday",
    ]);
    expect(said(on("weekday", [-1, 1, 3]))).toEqual([
      "Cada mes, el primer, el tercer y el último martes",
      "Every month, on the first, the third, and the last Tuesday",
    ]);
    expect(said(on("number", [22, 8, -1]))).toEqual([
      "Cada mes, el día 8, el 22 y el último día",
      "Every month, on the 8th, the 22nd, and the last day",
    ]);
    const two = { n: 2, wd: 1 };
    expect(nthText({ on: [two, { n: 4, wd: 4 }] }, "es")).toBe(
      "el segundo lunes y el cuarto jueves",
    );
    expect(nthText({ ...on("weekday", [2, 4]), offset: 1 }, "es")).toBe(
      "el día después del segundo y el cuarto martes",
    );
    expect(severalText("weekday", tuesday, "es")).toBe("varios martes");
    expect(severalText("weekday", tuesday + 4, "es")).toBe("varios sábados");
    expect(severalText("weekday", tuesday, "en")).toBe("several Tuesdays");
    expect(pickName("weekday", 2, tuesday, "es")).toEqual({
      whole: "segundo martes",
      short: "2.º",
    });
    expect(pickName("number", 22, tuesday, "en")).toEqual({ whole: "22nd", short: "22" });
  });

  it("only the event's own day picked is the repetition it had alone", () => {
    expect(pickedOn("weekday", [2], tuesday)).toEqual({ byWeekday: [2], nth: 2 });
    expect(pickedOn("number", [8], tuesday)).toEqual({});
    // The 31st alone, of the ones to pick, skips the months without it; «Cada mes» falls on their last day.
    expect(pickedOn("number", [31], day(2027, 1, 31))).toEqual({ on: [{ n: 31, wd: null }] });
    // The 30th of November is its last day too, and that is another repetition.
    const last = day(2026, 11, 30);
    expect(ownPicks(last, "number")).toEqual([30, -1]);
    expect(pickedOn("number", [-1], last)).toEqual({ on: [{ n: -1, wd: null }] });
    expect(ownPicks(day(2026, 12, 29), "weekday")).toEqual([-1]);
  });

  it("is picked again as it was, and one the buttons cannot make is offered whole", () => {
    const twice = on("weekday", [2, 4]);
    expect(picksOf(twice, tuesday)).toEqual({ by: "weekday", n: [2, 4] });
    expect(presetOf(twice, tuesday)).toBe("custom");
    expect(monthlyChoices(tuesday, twice)).toHaveLength(2);
    expect(picksOf(on("number", [8, 22]), tuesday)).toEqual({ by: "number", n: [8, 22] });
    // Told by another clock, of two weekdays, or of an event put on a day that is none of them.
    for (const r of [
      { ...twice, offset: 1 },
      {
        ...twice,
        on: [
          { n: 2, wd: 2 },
          { n: 4, wd: 4 },
        ],
      },
      {
        ...twice,
        on: [
          { n: 1, wd: 2 },
          { n: 3, wd: 2 },
        ],
      },
    ]) {
      expect(picksOf(r, tuesday)).toBeNull();
      const { freq: _f, interval: _i, ...own } = r;
      expect(monthlyChoices(tuesday, r).at(-1)).toEqual(own);
    }
  });
});
