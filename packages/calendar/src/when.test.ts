import { describe, expect, it } from "vitest";
import { endsBeforeStart, hasLength, moveEnd } from "./when.ts";

const TZ = "Europe/Madrid";
const with_ = { tz: TZ, endDay: true };

describe("problem 26 · a start that moves takes its end with it", () => {
  const talk = { date: "2026-10-29", time: "10:00", endTime: "11:00" };
  it("hours keep their duration, on the same day or another", () => {
    expect(moveEnd(talk, { ...talk, time: "12:00" }, with_)).toEqual({ endTime: "13:00" });
    expect(moveEnd(talk, { ...talk, date: "2026-10-30" }, with_)).toEqual({ endTime: "11:00" });
    expect(moveEnd(talk, talk, with_)).toEqual({});
  });
  it("past midnight, the end day goes with it and comes back; with no field for it, the end stops at 23:59", () => {
    const late = { ...talk, time: "23:30" };
    expect(moveEnd(talk, late, with_)).toEqual({ endTime: "00:30", endDate: "2026-10-30" });
    expect(moveEnd({ ...late, endTime: "00:30", endDate: "2026-10-30" }, talk, with_)).toEqual({
      endTime: "11:00",
      endDate: null,
    });
    expect(moveEnd(talk, late, { tz: TZ, endDay: false })).toEqual({ endTime: "23:59" });
  });
  it("across a change of hour it lasts the same, as in the calendar", () => {
    // Madrid goes from 02:00 to 03:00 on 2026-03-29: two hours from 01:30 end at 04:30 on the wall.
    const v = { date: "2026-03-28", time: "01:30", endTime: "03:30" };
    expect(moveEnd(v, { ...v, date: "2026-03-29" }, with_)).toEqual({ endTime: "04:30" });
    // New York writes 01:30 twice on 2026-11-01: never an end before its start.
    const ny = { date: "2026-10-30", time: "01:30", endTime: "02:00" };
    const moved = { ...ny, date: "2026-11-01" };
    const end = moveEnd(ny, moved, { tz: "America/New_York", endDay: true });
    expect(end).toEqual({ endTime: "02:00" });
  });
  it("days and instants too; without an end, nothing moves", () => {
    expect(
      moveEnd(
        { date: "2026-10-29", endDate: "2026-10-31" },
        { date: "2026-11-02", endDate: "2026-10-31" },
        with_,
      ),
    ).toEqual({ endDate: "2026-11-04" });
    expect(
      moveEnd({ start: "2026-10-29", end: "2026-10-30" }, { start: "2026-11-02" }, with_),
    ).toEqual({ end: "2026-11-03" });
    expect(
      moveEnd(
        { start: "2026-10-29T10:00", end: "2026-10-29T11:00" },
        { start: "2026-10-29T12:00:00.000Z" },
        with_,
      ),
    ).toEqual({ end: "2026-10-29T13:00:00.000Z" });
    expect(
      moveEnd({ date: "2026-10-29", time: "10:00" }, { ...talk, time: "12:00" }, with_),
    ).toEqual({});
  });
  it("lasts something only with a start and an end, in order", () => {
    expect(hasLength(talk, TZ)).toBe(true);
    for (const v of [{ time: null }, { endTime: null }, { time: "12:00" }, { date: null }])
      expect(hasLength({ ...talk, ...v }, TZ), JSON.stringify(v)).toBe(false);
    expect(hasLength({ date: "2026-10-29", endDate: "2026-10-31" }, TZ)).toBe(true);
    expect(hasLength({ start: "2026-10-29", end: "2026-10-30" }, TZ)).toBe(true);
    expect(hasLength({ start: "2026-10-29T10:00", end: "2026-10-29T11:00" }, TZ)).toBe(true);
    expect(hasLength({ end: "2026-10-29T11:00" }, TZ)).toBe(false);
  });
  it("tells an end before its start, and an end day that makes it right", () => {
    expect(endsBeforeStart({ ...talk, time: "12:00" }, TZ)).toBe(true);
    expect(endsBeforeStart({ ...talk, time: "11:00" }, TZ)).toBe(false);
    expect(endsBeforeStart({ ...talk, time: "12:00", endDate: "2026-10-30" }, TZ)).toBe(false);
    expect(endsBeforeStart({ date: "2026-10-29", endDate: "2026-10-28" }, TZ)).toBe(true);
    expect(endsBeforeStart({ start: "2026-10-29T10:00Z", end: "2026-10-29T11:00" }, TZ)).toBe(
      false,
    );
    expect(endsBeforeStart({ start: "2026-10-29T10:30Z", end: "2026-10-29T11:00" }, TZ)).toBe(true);
    expect(endsBeforeStart({ ...talk, endTime: null }, TZ)).toBe(false);
  });
});
