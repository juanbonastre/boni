/** What «Repetir» offers and says of a repetition by the weekday of the month (task 306). */
import { daysFromCivil } from "@boni/calendar";
import { describe, expect, it } from "vitest";
import { monthlyChoices, nthText, presetOf, recurrenceLabel, ruleOf } from "./recurrence.ts";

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
