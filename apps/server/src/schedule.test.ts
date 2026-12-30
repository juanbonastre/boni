import { describe, expect, it } from "vitest";
import { lastSlot } from "./schedule.ts";

/** When a schedule comes («Programada», docs/automatizaciones.md §5.9; the hours a connector or a task keeps). */
const TZ = "Europe/Madrid";
const at = (iso: string) => Date.parse(iso);

describe("a schedule's times, in the server's zone", () => {
  it("every day at a time: today's once it came, yesterday's before", () => {
    // 2026-11-05 is a Thursday; Madrid is UTC+1 in November.
    expect(lastSlot({ every: "day", at: "08:00" }, at("2026-11-05T07:00:30Z"), TZ)).toBe(
      at("2026-11-05T07:00:00Z"),
    );
    expect(lastSlot({ every: "day", at: "08:00" }, at("2026-11-05T06:59:00Z"), TZ)).toBe(
      at("2026-11-04T07:00:00Z"),
    );
    // Without a time, at 08:00.
    expect(lastSlot({ every: "day" }, at("2026-11-05T12:00:00Z"), TZ)).toBe(
      at("2026-11-05T07:00:00Z"),
    );
  });

  it("every week on a day: the latest of those days whose time came", () => {
    // Monday 2026-11-02 at 08:00 Madrid.
    expect(lastSlot({ every: "week", day: 1, at: "08:00" }, at("2026-11-05T10:00:00Z"), TZ)).toBe(
      at("2026-11-02T07:00:00Z"),
    );
    // Thursday itself, before and after its time.
    expect(lastSlot({ every: "week", day: 4, at: "09:30" }, at("2026-11-05T08:00:00Z"), TZ)).toBe(
      at("2026-10-29T08:30:00Z"),
    );
    expect(lastSlot({ every: "week", day: 4, at: "09:30" }, at("2026-11-05T08:31:00Z"), TZ)).toBe(
      at("2026-11-05T08:30:00Z"),
    );
  });

  it("every hour at its minutes, across midnight", () => {
    expect(lastSlot({ every: "hour", at: "00:15" }, at("2026-11-05T09:20:00Z"), TZ)).toBe(
      at("2026-11-05T09:15:00Z"),
    );
    expect(lastSlot({ every: "hour", at: "00:15" }, at("2026-11-05T09:10:00Z"), TZ)).toBe(
      at("2026-11-05T08:15:00Z"),
    );
    // 00:10 in Madrid: the last one was 23:15 the day before.
    expect(lastSlot({ every: "hour", at: "00:15" }, at("2026-11-04T23:10:00Z"), TZ)).toBe(
      at("2026-11-04T22:15:00Z"),
    );
  });

  it("keeps the wall clock across a change of time", () => {
    // 2026-03-29: Madrid goes from UTC+1 to UTC+2; 08:00 is 06:00 UTC that day, 07:00 the day before.
    expect(lastSlot({ every: "day", at: "08:00" }, at("2026-03-29T06:30:00Z"), TZ)).toBe(
      at("2026-03-29T06:00:00Z"),
    );
    expect(lastSlot({ every: "day", at: "08:00" }, at("2026-03-29T05:30:00Z"), TZ)).toBe(
      at("2026-03-28T07:00:00Z"),
    );
  });
});
