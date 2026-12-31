import {
  type CalEvent,
  daysFromCivil,
  fromLocal,
  parseReminders,
  type ReminderDefaults,
} from "@boni/calendar";
import { describe, expect, it } from "vitest";
import { setLocale } from "./i18n.ts";
import { noticesFor } from "./notifications.ts";

const TZ = "Europe/Madrid";
const DAY = daysFromCivil(2026, 10, 19);
const at = (day: number, h: number, m = 0) => fromLocal(day, h * 60 + m, TZ);

const ev = (id: string, patch: Partial<CalEvent>): CalEvent => ({
  id,
  calendarId: "docencia",
  title: id,
  when: { kind: "timed", start: at(DAY, 10), end: at(DAY, 11), tz: TZ },
  location: "",
  description: "",
  props: {},
  isTask: false,
  done: false,
  created: 0,
  updated: 0,
  ...patch,
});

describe("noticesFor", () => {
  const d: ReminderDefaults = {
    timed: parseReminders("10m") ?? [],
    allDay: parseReminders("1d@18:00") ?? [],
  };
  it("words each reminder of the next hours: day, times and place", () => {
    setLocale("es");
    const list = noticesFor(
      [
        ev("Clase de ejemplo", { location: "Aula 1" }),
        ev("Mañana", {
          when: { kind: "timed", start: at(DAY + 1, 9), end: at(DAY + 1, 9, 30), tz: TZ },
        }),
        ev("Fiesta", { when: { kind: "allday", startDay: DAY + 1, endDay: DAY + 1 } }),
        ev("", {}), // untitled (a draft): never reminds
      ],
      () => d,
      { now: at(DAY, 8), tz: TZ, h24: true, locale: "es" },
    );
    expect(list.map((n) => [n.title, n.body, n.at])).toEqual([
      ["Clase de ejemplo", "Hoy, 10:00–11:00 · Aula 1", at(DAY, 9, 50)],
      ["Fiesta", "Mañana, todo el día", at(DAY, 18)],
      ["Mañana", "Mañana, 09:00–09:30", at(DAY + 1, 8, 50)],
    ]);
  });

  it("hands over what a host that was off did not show, while its event has not ended (task 278, D-97)", () => {
    setLocale("es");
    const list = noticesFor(
      [
        ev("Terminada", {
          when: { kind: "timed", start: at(DAY, 8), end: at(DAY, 9), tz: TZ },
        }),
        ev("En curso", {}),
        ev("Sin duración", {
          when: { kind: "timed", start: at(DAY, 10, 20), end: at(DAY, 10, 20), tz: TZ },
        }),
        ev("Fiesta", { when: { kind: "allday", startDay: DAY, endDay: DAY } }),
      ],
      () => d,
      { now: at(DAY, 10, 30), tz: TZ, h24: true, locale: "es" },
    );
    expect(list.map((n) => [n.title, n.at, n.until])).toEqual([
      ["Fiesta", at(DAY - 1, 18), at(DAY + 1, 0)],
      ["En curso", at(DAY, 9, 50), at(DAY, 11)],
      ["Sin duración", at(DAY, 10, 10), at(DAY, 10, 35)],
    ]);
  });

  it("an outside event with no title reminds too: it is no draft (task 278)", () => {
    setLocale("es");
    const list = noticesFor(
      [ev("ext:c1/sin-titulo", { title: "" }), ev("e_borrador", { title: "" })],
      () => d,
      { now: at(DAY, 8), tz: TZ, h24: true, locale: "es" },
    );
    expect(list.map((n) => [n.eventId, n.title])).toEqual([["ext:c1/sin-titulo", "Sin título"]]);
  });

  it("of several reminders of one event that are past only the last is handed over, with those to come (task 278)", () => {
    setLocale("es");
    const list = noticesFor(
      [ev("Junta", {})],
      () => ({ timed: parseReminders("0m, 10m, 1h, 1d") ?? [], allDay: [] }),
      { now: at(DAY, 9, 55), tz: TZ, h24: true, locale: "es" },
    );
    expect(list.map((n) => n.at)).toEqual([at(DAY, 9, 50), at(DAY, 10)]);
  });

  it("D-141 · one with its own zone says its hour there beside the one here", () => {
    setLocale("es");
    const list = noticesFor([ev("Vuelo", { zone: "America/New_York" })], () => d, {
      now: at(DAY, 8),
      tz: TZ,
      h24: true,
      locale: "es",
    });
    expect(list[0]?.body).toMatch(/10:00–11:00 \(04:00 en Nueva York\)/);
  });
});
