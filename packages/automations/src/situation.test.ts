import { describe, expect, it } from "vitest";
import type { Step } from "./format.ts";
import type { ParamValue } from "./paramValue.ts";
import { situationHoursWrong, situationOf, situationStarts } from "./situation.ts";

const trigger = (params: Record<string, ParamValue>, type = "situation"): Step => ({
  id: "s_1",
  name: "En el coche",
  type,
  params: { situation: "s_coche", ...params },
});
const at = { id: "s_coche", when: "began", day: "tuesday", hour: "14:00" } as const;
const starts = (params: Record<string, ParamValue>, o: object = {}) =>
  situationStarts({ steps: [trigger(params)] }, { ...at, ...o }).length === 1;

describe("«Cuando empieza o acaba una situación» (D-127)", () => {
  it("D-127 · it starts by its own situation, as it begins unless it says as it ends", () => {
    expect(starts({})).toBe(true);
    expect(starts({}, { id: "s_otra" })).toBe(false);
    expect(starts({}, { when: "ended" })).toBe(false);
    expect(starts({ when: "ended" }, { when: "ended" })).toBe(true);
    expect(starts({ when: "ended" })).toBe(false);
    expect(situationOf(trigger({}, "schedule"))).toBeNull();
    expect(situationOf(trigger({ situation: "" }))).toBeNull();
  });
  it("D-127 · on the days ticked, any with none, from its first hour until just before its last", () => {
    expect(starts({ days: [] })).toBe(true);
    expect(starts({ days: ["tuesday"] })).toBe(true);
    expect(starts({ days: ["monday"] })).toBe(false);
    const hours = { from: "14:00", to: "16:00" };
    expect(["13:59", "14:00", "15:59", "16:00"].map((hour) => starts(hours, { hour }))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    // None written: as it is born.
    expect(["08:59", "09:00", "21:00"].map((hour) => starts({}, { hour }))).toEqual([
      false,
      true,
      false,
    ]);
    expect(situationHoursWrong(trigger({ from: "16:00", to: "14:00" }))).toBe(true);
    expect(situationHoursWrong(trigger({ from: "14:00", to: "14:00" }))).toBe(true);
    expect(situationHoursWrong(trigger({}))).toBe(false);
  });
});
