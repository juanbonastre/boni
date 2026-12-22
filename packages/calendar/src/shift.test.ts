import { describe, expect, it } from "vitest";
import {
  allDaySpan,
  daysFromCivil,
  endAtMinute,
  fromLocal,
  resizeAllDay,
  shiftWhenByDays,
  startAtMinute,
  timedSpan,
  timesBack,
  toLocal,
  whenEndDay,
  whenStartDay,
} from "./index.ts";

const tz = "Europe/Madrid";

describe("shiftWhenByDays", () => {
  it("moves all-day spans", () => {
    expect(shiftWhenByDays({ kind: "allday", startDay: 10, endDay: 12 }, 3)).toEqual({
      kind: "allday",
      startDay: 13,
      endDay: 15,
    });
  });
  it("keeps the wall-clock time across a DST change", () => {
    const day = daysFromCivil(2025, 3, 28);
    const when = {
      kind: "timed" as const,
      start: fromLocal(day, 600, tz),
      end: fromLocal(day, 660, tz),
      tz,
    };
    const moved = shiftWhenByDays(when, 4); // crosses the 30 March switch
    if (moved.kind !== "timed") throw new Error("timed expected");
    expect(toLocal(moved.start, tz)).toEqual({ day: day + 4, minute: 600 });
    expect(toLocal(moved.end, tz)).toEqual({ day: day + 4, minute: 660 });
  });
});

describe("timedSpan: the hour March skips (28 March 2027, 2:00 to 3:00)", () => {
  const day = daysFromCivil(2027, 3, 28);
  const span = (fromDay: number, from: number, toDay: number, to: number) => {
    const w = timedSpan({ day: fromDay, minute: from }, { day: toDay, minute: to }, tz);
    return [toLocal(w.start, tz), toLocal(w.end, tz), (w.end - w.start) / 60_000];
  };
  const at = (d: number, minute: number) => ({ day: d, minute });
  it("keeps the length when it starts, ends or is whole in it", () => {
    expect(span(day, 150, day, 210)).toEqual([at(day, 210), at(day, 270), 60]);
    expect(span(day, 120, day, 180)).toEqual([at(day, 180), at(day, 240), 60]);
    expect(span(day, 135, day, 150)).toEqual([at(day, 195), at(day, 210), 15]);
    expect(span(day, 90, day, 150)).toEqual([at(day, 90), at(day, 210), 60]);
  });
  it("only touches those: across the change, and on any other day, both ends are what the clock says", () => {
    expect(span(day, 60, day, 240)).toEqual([at(day, 60), at(day, 240), 120]);
    expect(span(day - 1, 150, day - 1, 210)).toEqual([at(day - 1, 150), at(day - 1, 210), 60]);
    const autumn = daysFromCivil(2027, 10, 31);
    expect(span(autumn, 60, autumn, 240)).toEqual([at(autumn, 60), at(autumn, 240), 240]);
  });
  it("keeps it west of Greenwich too, where the skipped hour is read one earlier", () => {
    const ny = "America/New_York";
    const d = daysFromCivil(2027, 3, 14);
    const w = timedSpan({ day: d, minute: 150 }, { day: d, minute: 210 }, ny);
    expect([toLocal(w.start, ny), (w.end - w.start) / 60_000]).toEqual([at(d, 90), 60]);
  });
  it("an event moved by days onto it keeps its length", () => {
    const when = timedSpan(at(day - 1, 150), at(day - 1, 210), tz);
    const moved = shiftWhenByDays(when, 1);
    expect(moved.kind === "timed" && moved.end - moved.start).toBe(60 * 60_000);
  });
});

describe("timesBack: the hours of an event that was made all day", () => {
  const day = daysFromCivil(2027, 5, 10);
  const at = (d: number, minute: number) => ({ day: d, minute });
  const allday = (startDay: number, endDay: number) => ({
    kind: "allday" as const,
    startDay,
    endDay,
  });
  const read = (w: ReturnType<typeof timesBack>) => w && [toLocal(w.start, tz), toLocal(w.end, tz)];
  const oneDay = timedSpan(at(day, 975), at(day, 1065), tz);
  it("comes back on the day it is on now, and over the days it was stretched to", () => {
    expect(timesBack(oneDay, allday(day, day))).toBe(oneDay);
    expect(read(timesBack(oneDay, allday(day + 3, day + 3)))).toEqual([
      at(day + 3, 975),
      at(day + 3, 1065),
    ]);
    expect(read(timesBack(oneDay, allday(day, day + 2)))).toEqual([
      at(day, 975),
      at(day + 2, 1065),
    ]);
  });
  it("one that ended at midnight or after it does so again", () => {
    const toMidnight = timedSpan(at(day, 1320), at(day + 1, 0), tz);
    expect(read(timesBack(toMidnight, allday(day + 1, day + 1)))).toEqual([
      at(day + 1, 1320),
      at(day + 2, 0),
    ]);
  });
  it("is nothing when the days left no room for them", () => {
    const overnight = timedSpan(at(day, 1320), at(day + 1, 120), tz);
    expect(timesBack(overnight, allday(day, day))).toBeNull();
  });
});

describe("day helpers", () => {
  it("finds first and last day", () => {
    const d = daysFromCivil(2025, 9, 17);
    const night = {
      kind: "timed" as const,
      start: fromLocal(d, 1320, tz),
      end: fromLocal(d + 1, 150, tz),
      tz,
    };
    expect(whenStartDay(night)).toBe(d);
    expect(whenEndDay(night)).toBe(d + 1);
    const toMidnight = {
      kind: "timed" as const,
      start: fromLocal(d, 1200, tz),
      end: fromLocal(d + 1, 0, tz),
      tz,
    };
    expect(whenEndDay(toMidnight)).toBe(d);
  });
  it("resizes all-day spans without inverting them", () => {
    const w = { kind: "allday" as const, startDay: 10, endDay: 12 };
    expect(resizeAllDay(w, "end", 15)).toEqual({ kind: "allday", startDay: 10, endDay: 15 });
    expect(resizeAllDay(w, "end", 5)).toEqual({ kind: "allday", startDay: 10, endDay: 10 });
    expect(resizeAllDay(w, "start", 8)).toEqual({ kind: "allday", startDay: 8, endDay: 12 });
    expect(resizeAllDay(w, "start", 20)).toEqual({ kind: "allday", startDay: 12, endDay: 12 });
    expect(allDaySpan(9, 4)).toEqual({ kind: "allday", startDay: 4, endDay: 9 });
  });
});

describe("startAtMinute", () => {
  const day = daysFromCivil(2026, 12, 23);
  const event = (start: number, minutes: number, zone = tz) => ({
    kind: "timed" as const,
    start,
    end: start + minutes * 60_000,
    tz: zone,
  });

  it("moves the event to the typed time of its day, with its duration", () => {
    const night = event(fromLocal(day, 1320, tz), 480);
    for (const minute of [0, 435, 1200, 1439]) {
      expect(startAtMinute(night, minute)).toEqual(event(fromLocal(day, minute, tz), 480));
    }
  });
  it("reads 24:00 as the midnight that ends the day, however often it is typed", () => {
    const once = startAtMinute(event(fromLocal(day, 600, tz), 60), 1440);
    expect(once).toEqual(event(fromLocal(day + 1, 0, tz), 60));
    expect(startAtMinute(startAtMinute(once, 1440), 1440)).toEqual(once);
  });
  it("also where a clock change skips midnight", () => {
    const zone = "Africa/Cairo"; // 24 April 2026 begins at 01:00
    const eve = event(fromLocal(daysFromCivil(2026, 4, 23), 600, zone), 60, zone);
    const once = startAtMinute(eve, 1440);
    expect(once.start).toBeGreaterThan(eve.start);
    expect(startAtMinute(once, 1440)).toEqual(once);
  });
});

describe("endAtMinute", () => {
  const day = daysFromCivil(2026, 12, 23);
  const at = (d: number, h: number, m = 0, zone = tz) => fromLocal(d, h * 60 + m, zone);
  const timed = (start: number, end: number, zone = tz) => ({
    kind: "timed" as const,
    start,
    end,
    tz: zone,
  });
  /** The event with its end typed as each time in turn, one correction after another. */
  const typed = (when: ReturnType<typeof timed>, ...hours: number[]) => {
    const w = { ...when };
    for (const h of hours) w.end = endAtMinute(w, h * 60);
    return w;
  };

  it("takes back the added day when a wrong end is corrected", () => {
    const wrong = typed(timed(at(day, 10), at(day, 11)), 9);
    expect(wrong.end).toBe(at(day + 1, 9));
    expect(typed(wrong, 11).end).toBe(at(day, 11));
    expect(typed(wrong, 8, 23, 9, 11).end).toBe(at(day, 11));
  });
  it("works in the event's zone, not in the machine's", () => {
    const zone = "America/New_York";
    const wrong = typed(timed(at(day, 22, 0, zone), at(day, 23, 0, zone), zone), 21);
    expect(wrong.end).toBe(at(day + 1, 21, 0, zone));
    expect(typed(wrong, 23).end).toBe(at(day, 23, 0, zone));
  });
  it("keeps a night shift across midnight, or ends it the same day", () => {
    const night = timed(at(day, 22), at(day + 1, 6));
    expect(typed(night, 7).end).toBe(at(day + 1, 7));
    expect(typed(night, 23).end).toBe(at(day, 23));
  });
  it("keeps the end's day of an event longer than a day", () => {
    const trip = timed(at(day, 10), at(day + 2, 18));
    expect(typed(trip, 20).end).toBe(at(day + 2, 20));
    expect(typed(trip, 9).end).toBe(at(day + 2, 9));
    expect(typed(trip, 0).end).toBe(at(day + 2, 0));
  });
  it("reads 24:00 as the midnight that ends the day, however often it is typed", () => {
    const short = timed(at(day, 10), at(day, 11));
    expect(typed(short, 24).end).toBe(at(day + 1, 0));
    expect(typed(short, 24, 24, 24).end).toBe(at(day + 1, 0));
    expect(typed(short, 24, 11).end).toBe(at(day, 11));
    const trip = timed(at(day, 10), at(day + 2, 18));
    expect(typed(trip, 24).end).toBe(at(day + 3, 0));
    expect(typed(trip, 24, 24, 24).end).toBe(at(day + 3, 0));
    const fromMidnight = timed(at(day, 0), at(day, 1));
    expect(typed(fromMidnight, 24, 24).end).toBe(at(day + 1, 0));
  });
  it("changes nothing when the end's own time is typed", () => {
    for (const end of [at(day, 11), at(day + 1, 9), at(day + 1, 10), at(day + 3, 11)]) {
      const when = timed(at(day, 10), end);
      expect(endAtMinute(when, toLocal(end, tz).minute)).toBe(end);
    }
  });
  it("lasts a day when the start's time is typed, and can be corrected", () => {
    const whole = typed(timed(at(day, 10), at(day, 11)), 10);
    expect(whole.end - whole.start).toBe(24 * 3_600_000);
    expect(typed(whole, 11).end).toBe(at(day, 11));
  });
  it("never ends at or before the start, even from a broken event", () => {
    const start = at(day, 10);
    for (const end of [start, start - 3_600_000]) {
      for (let minute = 0; minute <= 1440; minute += 15) {
        expect(endAtMinute(timed(start, end), minute)).toBeGreaterThan(start);
      }
    }
  });

  describe.each([
    ["March", daysFromCivil(2026, 3, 29), 23],
    ["October", daysFromCivil(2026, 10, 25), 25],
  ])("across the clock change of %s", (_month, sunday, hours) => {
    it("lands on the typed wall-clock time and comes back", () => {
      const night = timed(at(sunday - 1, 22), at(sunday - 1, 23));
      const long = typed(night, 7);
      expect(toLocal(long.end, tz)).toEqual({ day: sunday, minute: 7 * 60 });
      expect(long.end - long.start).toBe((hours - 24 + 9) * 3_600_000);
      expect(typed(long, 23).end).toBe(night.end);
    });
    it("counts a day by the clock as a day", () => {
      const start = at(sunday - 1, 10);
      const whole = typed(timed(start, at(sunday - 1, 11)), 10);
      expect(toLocal(whole.end, tz)).toEqual({ day: sunday, minute: 600 });
      expect(whole.end - start).toBe(hours * 3_600_000);
      expect(typed(whole, 11).end).toBe(at(sunday - 1, 11));
    });
    it("keeps the day of a longer event", () => {
      const trip = timed(at(sunday - 2, 10), at(sunday, 1));
      expect(toLocal(typed(trip, 9).end, tz)).toEqual({ day: sunday, minute: 540 });
      expect(typed(trip, 24, 24).end).toBe(at(sunday + 1, 0));
    });
  });
  it("takes the first of the two times of October's repeated hour", () => {
    const start = Date.UTC(2026, 9, 25, 0, 15); // 02:15, summer time
    const half = endAtMinute(timed(start, start + 5 * 3_600_000), 150);
    expect(half - start).toBe(15 * 60_000);
    // 02:10 has passed once and comes again 55 minutes later.
    expect(endAtMinute(timed(start, half), 130) - start).toBe(55 * 60_000);
  });
});
