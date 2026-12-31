// A date-time field's wall clock (task 209): what a table's cell opens with and saves, in a zone with summer time.
import { describe, expect, it } from "vitest";
import { fromLocalInput, localInput, nextAt, untilTomorrow } from "./clock.ts";

const TZ = "Europe/Madrid";

describe("a date-time cell's field, on the wall clock of a zone with summer time", () => {
  it.each([
    ["winter", "2026-12-24T08:30:00.000Z", "2026-12-24T09:30"],
    ["summer", "2026-07-01T07:30:00.000Z", "2026-07-01T09:30"],
    ["winter, past midnight", "2026-12-31T23:30:00.000Z", "2027-01-01T00:30"],
    ["summer, past midnight", "2026-06-30T22:15:00.000Z", "2026-07-01T00:15"],
    ["clocks forward, before", "2026-03-29T00:30:00.000Z", "2026-03-29T01:30"],
    ["clocks forward, after", "2026-03-29T01:30:00.000Z", "2026-03-29T03:30"],
    ["clocks back, first 02:30", "2026-10-25T00:30:00.000Z", "2026-10-25T02:30"],
    ["clocks back, second 02:30", "2026-10-25T01:30:00.000Z", "2026-10-25T02:30"],
  ])(
    "%s: opens with the hour the cell shows, and saved unchanged it is the same instant",
    (_, at, shown) => {
      expect(localInput(at, TZ)).toBe(shown);
      expect(fromLocalInput(shown, TZ, at)).toBe(at);
    },
  );

  it("changing only the minutes keeps the day and the hour", () => {
    expect(fromLocalInput("2026-12-24T09:15", TZ, "2026-12-24T08:30:00.000Z")).toBe(
      "2026-12-24T08:15:00.000Z",
    );
    expect(fromLocalInput("2026-07-01T09:15", TZ, "2026-07-01T07:30:00.000Z")).toBe(
      "2026-07-01T07:15:00.000Z",
    );
    // In the hour the clocks repeat, each of the two keeps its own offset.
    expect(fromLocalInput("2026-10-25T02:45", TZ, "2026-10-25T00:30:00.000Z")).toBe(
      "2026-10-25T00:45:00.000Z",
    );
    expect(fromLocalInput("2026-10-25T02:45", TZ, "2026-10-25T01:30:00.000Z")).toBe(
      "2026-10-25T01:45:00.000Z",
    );
  });

  it("a new day or hour is read on the zone's clock of that day", () => {
    // Opened in winter, moved to a summer day: the summer offset, not the one it had.
    expect(fromLocalInput("2026-07-01T09:30", TZ, "2026-12-24T08:30:00.000Z")).toBe(
      "2026-07-01T07:30:00.000Z",
    );
    expect(fromLocalInput("2026-12-24T09:30", TZ)).toBe("2026-12-24T08:30:00.000Z");
  });

  it("an instant written with an offset opens on the zone's clock; what is not a date and time is nothing", () => {
    expect(localInput("2026-12-24T09:30:00+01:00", TZ)).toBe("2026-12-24T09:30");
    expect(localInput("mañana", TZ)).toBe("");
    expect(fromLocalInput("", TZ)).toBeNull();
    expect(fromLocalInput("2026-13-01T09:30", TZ)).toBeNull();
    // A year of more than four figures, which the browser's field takes: nothing to save, the value it had stays.
    expect(fromLocalInput("20260-12-24T09:30", TZ)).toBeNull();
  });
});

it("problem 331 · how long until midnight, on the days the clocks change too", () => {
  const hours = (at: string) => untilTomorrow(Date.parse(at), TZ) / 3_600_000;
  expect(hours("2026-12-22T22:59:00Z")).toBeCloseTo(1 / 60);
  expect(hours("2026-12-22T23:00:00Z")).toBe(24);
  expect(hours("2026-03-28T23:00:00Z")).toBe(23);
  expect(hours("2026-10-24T22:00:00Z")).toBe(25);
});

describe("the next time that the clock says an hour (D-127)", () => {
  it.each([
    ["later today", "2026-12-24T08:30:00Z", "21:30", "2026-12-24T20:30:00.000Z"],
    ["tomorrow, once passed", "2026-12-24T21:00:00Z", "21:30", "2026-12-25T20:30:00.000Z"],
    ["tomorrow, this very minute", "2026-12-24T20:30:00Z", "21:30", "2026-12-25T20:30:00.000Z"],
    ["across the change of hour", "2026-10-24T20:00:00Z", "09:00", "2026-10-25T08:00:00.000Z"],
  ])("%s", (_, now, time, at) => {
    expect(new Date(nextAt(time, Date.parse(now), TZ)).toISOString()).toBe(at);
  });
});
