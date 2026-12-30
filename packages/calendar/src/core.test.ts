import { describe, expect, it } from "vitest";
import {
  addMonths,
  type CalEvent,
  civilFromDays,
  daySegments,
  daysFromCivil,
  fitSpans,
  formatMinute,
  fromLocal,
  fromLocalNear,
  generateSample,
  gmtLabel,
  isoWeek,
  layoutColumns,
  layoutSpans,
  monthWeeks,
  overlapsDays,
  startOfWeek,
  timedSpan,
  toLocal,
  weekday,
} from "./index.ts";

describe("civil days", () => {
  it("round trips and knows weekdays", () => {
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
    expect(civilFromDays(daysFromCivil(2025, 9, 17))).toEqual({ y: 2025, m: 9, d: 17 });
    expect(weekday(daysFromCivil(2025, 9, 17))).toBe(3); // Wednesday
    for (let d = -800; d < 800; d += 37)
      expect(daysFromCivil(civilFromDays(d).y, civilFromDays(d).m, civilFromDays(d).d)).toBe(d);
  });
  it("starts weeks on Monday or Sunday", () => {
    const wed = daysFromCivil(2025, 9, 17);
    expect(civilFromDays(startOfWeek(wed, 1)).d).toBe(15);
    expect(civilFromDays(startOfWeek(wed, 0)).d).toBe(14);
  });
  it("builds month grids", () => {
    const sep = daysFromCivil(2025, 9, 10);
    expect(monthWeeks(sep, 1, true)).toHaveLength(6);
    expect(monthWeeks(sep, 1)).toHaveLength(5);
    expect(civilFromDays(monthWeeks(sep, 1)[0] ?? 0).d).toBe(1);
    expect(civilFromDays(addMonths(daysFromCivil(2025, 1, 31), 1))).toEqual({
      y: 2025,
      m: 2,
      d: 28,
    });
  });
  it("computes ISO weeks", () => {
    expect(isoWeek(daysFromCivil(2025, 9, 17))).toBe(38);
    expect(isoWeek(daysFromCivil(2026, 1, 1))).toBe(1);
  });
});

describe("timezones", () => {
  const tz = "Europe/Madrid";
  it("converts wall clock <-> instant", () => {
    const day = daysFromCivil(2025, 9, 17);
    const ms = fromLocal(day, 11 * 60, tz);
    expect(new Date(ms).toISOString()).toBe("2025-09-17T09:00:00.000Z");
    expect(toLocal(ms, tz)).toEqual({ day, minute: 660 });
    expect(gmtLabel(ms, tz)).toBe("GMT+2");
  });
  it("handles DST changes", () => {
    const day = daysFromCivil(2025, 3, 30); // spring forward, 02:00 -> 03:00
    const ms = fromLocal(day, 4 * 60, tz);
    expect(toLocal(ms, tz).minute).toBe(240);
    expect(gmtLabel(fromLocal(daysFromCivil(2025, 12, 1), 0, tz), tz)).toBe("GMT+1");
  });
  it("reads the repeated hour of a change of clocks with the offset of the instant it came from (task 209)", () => {
    const day = daysFromCivil(2025, 10, 26); // fall back, 03:00 -> 02:00: 02:30 happens twice
    const summer = Date.parse("2025-10-26T00:30:00Z"); // 02:30 GMT+2
    const winter = Date.parse("2025-10-26T01:30:00Z"); // 02:30 GMT+1
    expect(fromLocalNear(day, 150, tz, summer)).toBe(summer);
    expect(fromLocalNear(day, 150, tz, winter)).toBe(winter);
    expect(fromLocalNear(day, 165, tz, winter)).toBe(winter + 15 * 60_000);
    // Off that hour, or read from another day's offset: the same as fromLocal.
    const july = daysFromCivil(2025, 7, 1);
    expect(fromLocalNear(july, 600, tz, winter)).toBe(fromLocal(july, 600, tz));
    expect(fromLocalNear(day, 600, tz, summer)).toBe(fromLocal(day, 600, tz));
  });
  it("reads a time told twice as the first of the two in every zone, and an end told again after its start as the second (task 245)", () => {
    for (const [zone, day, utc] of [
      [tz, daysFromCivil(2025, 10, 26), "2025-10-26T00:30:00Z"],
      ["Europe/London", daysFromCivil(2025, 10, 26), "2025-10-26T00:30:00Z"],
      ["America/New_York", daysFromCivil(2025, 11, 2), "2025-11-02T05:30:00Z"],
      ["Australia/Sydney", daysFromCivil(2025, 4, 6), "2025-04-05T15:30:00Z"],
    ] as const) {
      const first = Date.parse(utc);
      const { minute } = toLocal(first, zone);
      expect(fromLocal(day, minute, zone)).toBe(first);
      expect(toLocal(first + 3_600_000, zone)).toEqual({ day, minute });
      const at = (m: number) => ({ day, minute: m });
      // Half an hour and an hour from there, as the clock tells their ends.
      expect(timedSpan(at(minute), at(minute - 30), zone).end - first).toBe(1_800_000);
      expect(timedSpan(at(minute), at(minute), zone).end - first).toBe(3_600_000);
      expect(fromLocal(day, 240, zone)).toBe(fromLocal(day, 0, zone) + 5 * 3_600_000);
    }
    // In spring nothing is told twice.
    const spring = daysFromCivil(2025, 3, 30);
    expect(fromLocal(spring, 210, tz)).toBe(Date.parse("2025-03-30T01:30:00Z"));
  });
  it("formats minutes", () => {
    expect(formatMinute(7 * 60, true)).toBe("07:00");
    expect(formatMinute(15 * 60 + 30, false)).toBe("3:30\u00a0PM");
    expect(formatMinute(15 * 60 + 30, false, "es")).toBe("3:30\u00a0p.\u00a0m.");
    expect(formatMinute(9 * 60, false, "es")).toBe("9\u00a0a.\u00a0m.");
  });
  it("says the minute it is in until it ends (537)", () => {
    expect(formatMinute(1439.9, true)).toBe("23:59");
    expect(formatMinute(119.9, true)).toBe("01:59");
    expect(formatMinute(120, true)).toBe("02:00");
  });
});

describe("layoutColumns", () => {
  it("puts overlapping events side by side and lets others expand", () => {
    const { placed } = layoutColumns([
      { id: "a", start: 600, end: 750 },
      { id: "b", start: 630, end: 660 },
      { id: "c", start: 660, end: 705 },
      { id: "d", start: 900, end: 960 },
    ]);
    const by = Object.fromEntries(placed.map((p) => [p.id, p]));
    expect(by.a).toMatchObject({ col: 0, cols: 2, span: 1 });
    expect(by.b).toMatchObject({ col: 1, cols: 2 });
    expect(by.c).toMatchObject({ col: 1, cols: 2 });
    expect(by.d).toMatchObject({ col: 0, cols: 1, span: 1 });
  });
  it("expands into free columns", () => {
    const { placed } = layoutColumns([
      { id: "a", start: 600, end: 700 },
      { id: "b", start: 600, end: 620 },
      { id: "c", start: 600, end: 620 },
    ]);
    expect(placed.find((p) => p.id === "a")?.cols).toBe(3);
    const { placed: late } = layoutColumns([
      { id: "a", start: 600, end: 700 },
      { id: "b", start: 600, end: 620 },
      { id: "c", start: 640, end: 700 },
    ]);
    expect(late.find((p) => p.id === "b")?.span).toBe(1);
  });
  it("keeps together, in the last column, the events that do not fit side by side (412)", () => {
    const many = Array.from({ length: 330 }, (_, i) => ({ id: `e${i}`, start: 600, end: 660 }));
    const { placed, crowds } = layoutColumns([...many, { id: "alone", start: 700, end: 760 }], 6);
    expect(placed.filter((p) => p.id !== "alone")).toHaveLength(5);
    expect(crowds).toHaveLength(1);
    expect(crowds[0]).toMatchObject({ start: 600, end: 660, cols: 6 });
    // Nobody is lost.
    expect(new Set([...placed.map((p) => p.id), ...(crowds[0]?.ids ?? [])]).size).toBe(331);
    expect(placed.find((p) => p.id === "alone")).toMatchObject({ col: 0, cols: 1 });
  });
  it("has a box only for two or more, and one for each group that overlaps", () => {
    const day = [
      { id: "a", start: 600, end: 900 },
      { id: "b", start: 600, end: 900 },
      { id: "c", start: 600, end: 630 },
      { id: "d", start: 700, end: 730 },
      { id: "e", start: 710, end: 740 },
    ];
    const { placed, crowds } = layoutColumns(day, 3);
    expect(placed.find((p) => p.id === "c")).toMatchObject({ col: 2, cols: 3 });
    expect(crowds).toEqual([{ ids: ["d", "e"], start: 700, end: 740, cols: 3 }]);
    expect(layoutColumns(day).crowds).toEqual([]);
  });
  it("gives a column to what is in hand, however many are at its time", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, start: 600, end: 660 }));
    const { placed, crowds } = layoutColumns([...many, { id: "mine", start: 630, end: 650 }], 3, [
      "mine",
      "elsewhere",
    ]);
    expect(placed.map((p) => p.id)).toContain("mine");
    expect(crowds.flatMap((c) => c.ids)).not.toContain("mine");
    expect(new Set([...placed.map((p) => p.id), ...crowds.flatMap((c) => c.ids)]).size).toBe(41);
    // More in hand than columns: as many as fit.
    const all = layoutColumns(
      many,
      3,
      many.map((m) => m.id),
    );
    expect(all.placed).toHaveLength(2);
    expect(all.crowds[0]?.ids).toHaveLength(38);
  });
});

describe("layoutSpans", () => {
  it("assigns lanes and clips to the range", () => {
    const out = layoutSpans(
      [
        { id: "long", startDay: 0, endDay: 10 },
        { id: "short", startDay: 2, endDay: 3 },
        { id: "later", startDay: 5, endDay: 6 },
        { id: "out", startDay: 20, endDay: 21 },
      ],
      3,
      8,
    );
    const by = Object.fromEntries(out.map((s) => [s.id, s]));
    expect(out).toHaveLength(3);
    expect(by.long).toMatchObject({
      lane: 0,
      startDay: 3,
      endDay: 8,
      clippedStart: true,
      clippedEnd: true,
    });
    expect(by.short?.lane).toBe(1);
    expect(by.later?.lane).toBe(1);
  });
  it("gives the first lines to what ranks first, and a free line to what ranks last", () => {
    const out = layoutSpans(
      [
        { id: "a-done", startDay: 1, endDay: 1, rank: 1 },
        { id: "b", startDay: 1, endDay: 3 },
        { id: "c", startDay: 5, endDay: 5 },
        { id: "d-done", startDay: 4, endDay: 4, rank: 1 },
        { id: "e-new", startDay: 3, endDay: 3, rank: -1 },
      ],
      0,
      6,
    );
    const lane = Object.fromEntries(out.map((s) => [s.id, s.lane]));
    expect(lane).toEqual({ "e-new": 0, b: 1, c: 0, "a-done": 0, "d-done": 0 });
  });
  it("a day with more than fits gives its last line to the count of the rest", () => {
    const one = (id: string, startDay: number, endDay = startDay) => ({ id, startDay, endDay });
    const placed = layoutSpans(
      [one("long", 1, 3), one("a", 2), one("b", 2), one("c", 2), one("d", 3), one("e", 3)],
      0,
      6,
    );
    const { shown, more } = fitSpans(placed, 3);
    expect(shown.map((s) => s.id).sort()).toEqual(["a", "d", "e", "long"]);
    expect([...more]).toEqual([[2, ["b", "c"]]]);
    expect(fitSpans(placed, 4)).toEqual({ shown: placed, more: new Map() });
  });
});

describe("sample data and segments", () => {
  const anchor = daysFromCivil(2025, 9, 17);
  const data = generateSample({ anchorDay: anchor });
  it("is deterministic and has plenty of events", () => {
    const again = generateSample({ anchorDay: anchor });
    expect(again.events).toEqual(data.events);
    expect(data.events.length).toBeGreaterThan(100);
    expect(data.events.filter((e) => e.recurrence).length).toBeGreaterThan(8);
    expect(new Set(data.events.map((e) => e.id)).size).toBe(data.events.length);
  });
  it("splits events that cross midnight", () => {
    const party = data.events.find((e) => e.title === "Fiesta de cumpleaños");
    expect(party).toBeDefined();
    if (!party) return;
    const segs = daySegments(party);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ start: 1320, end: 1440, continuesAfter: true });
    expect(segs[1]).toMatchObject({ start: 0, end: 150, continuesBefore: true });
  });
  it("only uses existing calendars", () => {
    const ids = new Set(data.calendars.map((c) => c.id));
    expect(data.events.every((e) => ids.has(e.calendarId))).toBe(true);
  });
});

describe("overlapsDays", () => {
  it("one with no length is on the day it is at, also at midnight (task 254)", () => {
    const tz = "Europe/Madrid";
    const day = daysFromCivil(2026, 11, 2);
    const at = (minute: number) => {
      const start = fromLocal(day, minute, tz);
      return { when: { kind: "timed", start, end: start, tz } } as CalEvent;
    };
    for (const minute of [0, 600])
      expect([-1, 0, 1].map((d) => overlapsDays(at(minute), day + d, day + d, tz))).toEqual([
        false,
        true,
        false,
      ]);
    // One that ends at midnight is not on the day that begins.
    const evening = { ...at(0), when: { ...at(0).when, start: fromLocal(day - 1, 1380, tz) } };
    expect(overlapsDays(evening as CalEvent, day, day, tz)).toBe(false);
  });
});
