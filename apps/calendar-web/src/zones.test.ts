/** (test) Time zones by the names people give them, and the hour an event is at in its own (task 388, D-141). */
import { type CalEvent, daysFromCivil, fromLocal } from "@boni/calendar";
import { describe, expect, it } from "vitest";
import { eventName, eventThere } from "./eventName.ts";
import { findZones, otherClock, TIMEZONES, zoneName } from "./zones.ts";

const NY = "America/New_York";
const DAY = daysFromCivil(2025, 12, 22);
const event = (zone: string | null, tz = "Europe/Madrid"): CalEvent => ({
  id: "ev-1",
  calendarId: "main",
  title: "Vuelo",
  when: {
    kind: "timed",
    start: fromLocal(DAY, 18 * 60, NY),
    end: fromLocal(DAY, 20 * 60, NY),
    tz,
  },
  zone,
  location: "",
  description: "",
  props: {},
  isTask: false,
  done: false,
  created: 0,
  updated: 0,
});

describe("the zones of a place", () => {
  it("D-141 · are called by their city, in the person's language", () => {
    expect(
      [NY, "Asia/Tokyo", "Europe/Madrid", "America/Argentina/Buenos_Aires", "UTC"].map((z) =>
        zoneName(z, "es"),
      ),
    ).toEqual(["Nueva York", "Tokio", "Madrid", "Buenos Aires", "UTC"]);
    expect(zoneName(NY, "en")).toBe("New York");
    // Two of the ones offered never read the same.
    for (const l of ["es", "en"] as const)
      expect(new Set(TIMEZONES.map((z) => zoneName(z, l))).size).toBe(TIMEZONES.length);
  });

  it("D-141 · are found by the city, the country or how it is written, with no accents and nothing found said", () => {
    const first = (typed: string, l: "es" | "en" = "es") => findZones(typed, l)[0];
    expect(first("nueva y")).toBe(NY);
    expect(first("NEW YORK")).toBe(NY);
    expect(first("america/new_york")).toBe(NY);
    expect(first("bogota")).toBe("America/Bogota");
    expect(first("Japón")).toBe("Asia/Tokyo");
    expect(first("japan", "en")).toBe("Asia/Tokyo");
    expect(first("miami")).toBe(NY);
    expect(first("pekín")).toBe("Asia/Shanghai");
    expect(first("utc")).toBe("UTC");
    expect(findZones("zzz", "es")).toEqual([]);
    expect(findZones("  ", "es")).toEqual([]);
    expect(findZones("a", "es").length).toBeLessThanOrEqual(12);
  });

  it("D-141 · an event says its hour there only where the clock is another", () => {
    expect(eventThere(event(NY), true, "es")).toBe("18:00 en Nueva York");
    expect(eventThere(event(NY), false, "en")).toBe("6\u00a0PM in New York");
    expect(eventName(event(NY), "es", true)).toBe(
      "Vuelo, martes, 23 de diciembre, de 00:00 a 02:00, 18:00 en Nueva York",
    );
    expect(eventThere(event(null), true, "es")).toBe("");
    expect(eventThere(event(NY, NY), true, "es")).toBe("");
    // The same clock under another name.
    expect(otherClock(event("Europe/Paris"))).toBeNull();
    expect(
      otherClock({ ...event(NY), when: { kind: "allday", startDay: DAY, endDay: DAY } }),
    ).toBeNull();
  });
});
