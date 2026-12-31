// The free hours of some days and the text that says them (free.ts, DT-55). Invented events.
import { describe, expect, it } from "vitest";
import { type FreeAsk, freeText, freeTime } from "./free.ts";
import { parseIcal } from "./ical.ts";
import type { CalEvent, When } from "./model.ts";
import { expandAll } from "./recurrence.ts";
import { daysFromCivil, fromLocal } from "./time.ts";

const TZ = "Europe/Madrid";
/** Monday 4 January 2027. */
const MON = daysFromCivil(2027, 1, 4);
const at = (day: number, hour: number, minute = 0) => fromLocal(day, hour * 60 + minute, TZ);
let n = 0;
const event = (when: When, more: Partial<CalEvent> = {}): CalEvent => ({
  id: `e${++n}`,
  calendarId: "c",
  title: "Reunión secreta",
  when,
  location: "",
  description: "",
  props: {},
  isTask: false,
  done: false,
  created: 0,
  updated: 0,
  ...more,
});
const timed = (start: number, end: number, more?: Partial<CalEvent>) =>
  event({ kind: "timed", start, end, tz: TZ }, more);
const ask = (more: Partial<FreeAsk> = {}): FreeAsk => ({
  from: MON,
  to: MON,
  start: 9 * 60,
  end: 21 * 60,
  days: [0, 1, 2, 3, 4, 5, 6],
  min: 60,
  now: at(MON - 3, 12),
  tz: TZ,
  ...more,
});
const hours = (events: CalEvent[], o?: Partial<FreeAsk>) =>
  freeTime(events, ask(o)).free.map((d) => [
    d.day - MON,
    ...d.spans.map((s) => `${s.start / 60}-${s.end / 60}`),
  ]);

describe("when he is free (DT-55)", () => {
  it("what takes hours leaves the rest, joined when it overlaps, on whole quarters and never shorter than asked", () => {
    expect(hours([])).toEqual([[0, "9-21"]]);
    const busy = [
      timed(at(MON, 12), at(MON, 14)),
      timed(at(MON, 13), at(MON, 13, 30)),
      timed(at(MON, 8), at(MON, 10, 7)),
      // 50 minutes between two: shorter than an hour, unless that is what he asks.
      timed(at(MON, 14, 50), at(MON, 16)),
      timed(at(MON, 20, 30), at(MON, 23)),
    ];
    expect(hours(busy)).toEqual([[0, "10.25-12", "16-20.5"]]);
    expect(hours(busy, { min: 45 })).toEqual([[0, "10.25-12", "14-14.75", "16-20.5"]]);
    expect(hours([timed(at(MON, 9), at(MON, 21))])).toEqual([]);
  });

  it("what crosses midnight takes hours of both days, and what lasts all day takes none and is told apart", () => {
    const night = timed(at(MON, 20), at(MON + 1, 11));
    expect(hours([night], { to: MON + 1 })).toEqual([
      [0, "9-20"],
      [1, "11-21"],
    ]);
    const trip = event({ kind: "allday", startDay: MON - 1, endDay: MON + 1 }, { title: "Viaje" });
    const r = freeTime([trip], ask({ to: MON + 2 }));
    expect(r.free).toHaveLength(3);
    expect(r.allDay).toEqual([
      { day: MON, title: "Viaje" },
      { day: MON + 1, title: "Viaje" },
    ]);
  });

  it("a task takes its hours until it is done; one its calendar marks as free takes none", () => {
    const span = [at(MON, 9), at(MON, 20)] as const;
    expect(hours([timed(...span, { isTask: true })])).toEqual([[0, "20-21"]]);
    expect(hours([timed(...span, { isTask: true, done: true })])).toEqual([[0, "9-21"]]);
    const feed = (transp: string) =>
      parseIcal(
        `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;TZID=Europe/Madrid:20270104T090000\r\nDTEND;TZID=Europe/Madrid:20270104T200000\r\n${transp}RRULE:FREQ=DAILY;COUNT=2\r\nEND:VEVENT\r\nEND:VCALENDAR`,
        { calendarId: "x", defaultTz: TZ },
      ).events;
    const both = { from: MON, to: MON + 1 };
    const of = (transp: string) => hours(expandAll(feed(transp), MON - 1, MON + 2), both);
    expect(of("")).toEqual([
      [0, "20-21"],
      [1, "20-21"],
    ]);
    expect(of("TRANSP:TRANSPARENT\r\n")).toEqual([
      [0, "9-21"],
      [1, "9-21"],
    ]);
  });

  it("only the days he gives, none that is over, and today from this moment on", () => {
    const week = { to: MON + 6, days: [1, 3], except: new Set([MON + 2]) };
    expect(hours([], week)).toEqual([[0, "9-21"]]);
    expect(hours([], { from: MON - 1, to: MON + 1, now: at(MON, 16, 5) })).toEqual([
      [0, "16.25-21"],
      [1, "9-21"],
    ]);
  });

  it("the text has days and hours, and nothing of what takes the rest", () => {
    const { free } = freeTime(
      [timed(at(MON, 12), at(MON, 14)), timed(at(MON, 16), at(MON, 17))],
      ask({ to: MON + 1 }),
    );
    expect(freeText(free, MON, MON + 1, "es")).toBe(
      "Puedo quedar:\n- lunes 4 de enero: de 9:00 a 12:00, de 14:00 a 16:00 y de 17:00 a 21:00\n- martes 5 de enero: de 9:00 a 21:00",
    );
    expect(freeText(free.slice(1), MON, MON + 1, "en")).toBe(
      "I'm free:\n- Tuesday 5 January: 9:00 to 21:00",
    );
    expect(freeText([], MON, MON + 1, "es")).toBe(
      "Del lunes 4 de enero al martes 5 de enero no tengo ningún rato libre.",
    );
    expect(freeText([], MON, MON, "en")).toBe("I have no free time on Monday 4 January.");
  });
});
