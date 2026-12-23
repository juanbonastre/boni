/** (test) The palette's order: an all-day event starts at its midnight where the person is. */
import { daysFromCivil, fromLocal, type When } from "@boni/calendar";
import { expect, it } from "vitest";
import { nearestFirst } from "./nearest.ts";

const TZ = "Europe/Madrid";
const allDay = (y: number, m: number, d: number): When => {
  const day = daysFromCivil(y, m, d);
  return { kind: "allday", startDay: day, endDay: day };
};
const timed = (y: number, m: number, d: number, minute: number): When => {
  const start = fromLocal(daysFromCivil(y, m, d), minute, TZ);
  return { kind: "timed", start, end: start + 3_600_000, tz: TZ };
};
const order = (now: string, events: Record<string, When>) =>
  nearestFirst(
    Object.entries(events).map(([title, when]) => ({ title, when })),
    Date.parse(now),
    TZ,
  ).map((e) => e.title);

it("today's all-day event, just past midnight, is nearer than an hour later", () => {
  // Summer, two hours from UTC, and the day the clocks go back, which starts at that offset too.
  expect(
    order("2026-07-14T22:05:00Z", {
      "a la 1:00": timed(2026, 7, 15, 60),
      hoy: allDay(2026, 7, 15),
    }),
  ).toEqual(["hoy", "a la 1:00"]);
  expect(
    order("2026-10-24T22:05:00Z", {
      "a la 1:00": timed(2026, 10, 25, 60),
      hoy: allDay(2026, 10, 25),
    }),
  ).toEqual(["hoy", "a la 1:00"]);
});

it("late at night, tomorrow's all-day event is nearer than what began an hour and a half ago", () => {
  // The Sunday the clocks went forward, at 23:30.
  expect(
    order("2026-03-29T21:30:00Z", {
      "a las 22:00": timed(2026, 3, 29, 22 * 60),
      mañana: allDay(2026, 3, 30),
    }),
  ).toEqual(["mañana", "a las 22:00"]);
});
