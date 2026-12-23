/** (test) An event said whole: its title, its day and its hours, in both languages (task 213, problem 40). */
import { type CalEvent, daysFromCivil, fromLocal, type When } from "@boni/calendar";
import { describe, expect, it } from "vitest";
import { dayName, eventName } from "./eventName.ts";

const tz = "Europe/Madrid";
const monday = daysFromCivil(2025, 12, 22);
const event = (title: string, when: When): CalEvent => ({
  id: "ev-1",
  calendarId: "main",
  title,
  when,
  location: "",
  description: "",
  props: {},
  isTask: false,
  done: false,
  created: 0,
  updated: 0,
});
const timed = (from: number, to: number, endDay = monday): When => ({
  kind: "timed",
  start: fromLocal(monday, from, tz),
  end: fromLocal(endDay, to, tz),
  tz,
});

describe("what a screen reader says", () => {
  it("names a day whole", () => {
    expect(dayName(monday, "es")).toBe("lunes, 22 de diciembre");
    expect(dayName(monday, "en")).toBe("Monday, December 22");
  });

  it("names an event with its title, its day and its hours", () => {
    const ev = event("Dentista", timed(600, 675));
    expect(eventName(ev, "es", true)).toBe("Dentista, lunes, 22 de diciembre, de 10:00 a 11:15");
    expect(eventName(ev, "en", false)).toBe(
      "Dentista, Monday, December 22, 10\u00a0AM to 11:15\u00a0AM",
    );
  });

  it("says «Sin título» for one without a title, and stays in its day when it ends at midnight", () => {
    const ev = event("", timed(1380, 0, monday + 1));
    expect(eventName(ev, "es", true)).toBe("Sin título, lunes, 22 de diciembre, de 23:00 a 00:00");
    expect(eventName(ev, "en", true)).toBe("Untitled, Monday, December 22, 23:00 to 00:00");
  });

  it("says both days of one that crosses midnight or lasts several", () => {
    expect(eventName(event("Guardia", timed(1380, 60, monday + 1)), "es", true)).toBe(
      "Guardia, del lunes, 22 de diciembre, 23:00, al martes, 23 de diciembre, 01:00",
    );
    const days = (endDay: number): When => ({ kind: "allday", startDay: monday, endDay });
    expect(eventName(event("Viaje", days(monday)), "es", true)).toBe(
      "Viaje, lunes, 22 de diciembre, todo el día",
    );
    expect(eventName(event("Viaje", days(monday + 1)), "en", true)).toBe(
      "Viaje, Monday, December 22 to Tuesday, December 23, all day",
    );
  });
});
