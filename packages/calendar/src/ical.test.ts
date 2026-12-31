import { describe, expect, it } from "vitest";
import { parseIcal } from "./ical.ts";
import { expandAll } from "./recurrence.ts";
import { daysFromCivil, fromLocal, toLocal } from "./time.ts";

const TZ = "Europe/Madrid";
const day = (y: number, m: number, d: number) => daysFromCivil(y, m, d);

/** An invented feed shaped like Google Calendar's export. */
const FEED = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
  "VERSION:2.0",
  "X-WR-CALNAME:Calendario de ejemplo",
  "X-WR-TIMEZONE:Europe/Madrid",
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Madrid",
  "BEGIN:DAYLIGHT",
  "DTSTART:19700329T020000",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
  // an all-day holiday
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261012",
  "DTEND;VALUE=DATE:20261013",
  "UID:fiesta-1@example.com",
  "SUMMARY:Fiesta de ejemplo",
  "END:VEVENT",
  // a weekly class with an exception, a changed occurrence and a cancelled one
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Madrid:20261005T093000",
  "DTEND;TZID=Europe/Madrid:20261005T113000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T225959Z",
  "EXDATE;TZID=Europe/Madrid:20261007T093000",
  "UID:clase-1@example.com",
  "SUMMARY:Clase de ejemplo\\, grupo A",
  "LOCATION:Aula 1",
  "DESCRIPTION:Primera línea\\nSegunda línea",
  "BEGIN:VALARM",
  "ACTION:DISPLAY",
  "DESCRIPTION:Recordatorio",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Madrid:20261014T120000",
  "DTEND;TZID=Europe/Madrid:20261014T140000",
  "RECURRENCE-ID;TZID=Europe/Madrid:20261014T093000",
  "UID:clase-1@example.com",
  "SUMMARY:Clase de ejemplo (cambiada)",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Madrid:20261019T093000",
  "DTEND;TZID=Europe/Madrid:20261019T113000",
  "RECURRENCE-ID;TZID=Europe/Madrid:20261019T093000",
  "UID:clase-1@example.com",
  "STATUS:CANCELLED",
  "SUMMARY:Clase de ejemplo",
  "END:VEVENT",
  // UTC times and a folded line
  "BEGIN:VEVENT",
  "DTSTART:20261020T160000Z",
  "DURATION:PT45M",
  "UID:reunion-1@example.com",
  "SUMMARY:Reunión con un título muy largo que Google parte en dos líneas al exportarlo al",
  "  formato iCal",
  "END:VEVENT",
  // cancelled on its own, and a rule we cannot repeat
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261101",
  "UID:cancelada@example.com",
  "STATUS:CANCELLED",
  "SUMMARY:Cancelada",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Madrid:20261013T180000",
  "DTEND;TZID=Europe/Madrid:20261013T190000",
  "RRULE:FREQ=MONTHLY;BYDAY=TU,WE",
  "UID:mensual@example.com",
  "SUMMARY:Martes y miércoles",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("parseIcal", () => {
  const r = parseIcal(FEED, { calendarId: "ejemplo", defaultTz: "UTC" });
  const byTitle = (t: string) => r.events.find((e) => e.title === t);

  it("reads the calendar's name and every event, skipping cancelled ones", () => {
    expect(r.name).toBe("Calendario de ejemplo");
    expect(r.events.map((e) => e.title).sort()).toEqual([
      "Clase de ejemplo (cambiada)",
      "Clase de ejemplo, grupo A",
      "Fiesta de ejemplo",
      "Martes y miércoles",
      "Reunión con un título muy largo que Google parte en dos líneas al exportarlo al formato iCal",
    ]);
    expect(r.events.every((e) => e.calendarId === "ejemplo" && !e.isTask)).toBe(true);
    expect(byTitle("Fiesta de ejemplo")?.id).toBe("ext:ejemplo:fiesta-1@example.com");
  });

  it("keeps all-day events as civil days (DTEND is exclusive)", () => {
    expect(byTitle("Fiesta de ejemplo")?.when).toEqual({
      kind: "allday",
      startDay: day(2026, 10, 12),
      endDay: day(2026, 10, 12),
    });
  });

  it("reads local times in their zone, text escapes and nested alarms", () => {
    const c = byTitle("Clase de ejemplo, grupo A");
    expect(c?.when).toEqual({
      kind: "timed",
      start: fromLocal(day(2026, 10, 5), 9 * 60 + 30, TZ),
      end: fromLocal(day(2026, 10, 5), 11 * 60 + 30, TZ),
      tz: TZ,
    });
    expect(c?.location).toBe("Aula 1");
    expect(c?.description).toBe("Primera línea\nSegunda línea");
  });

  it("repeats a series, without its exceptions, changed and cancelled occurrences", () => {
    const c = byTitle("Clase de ejemplo, grupo A");
    expect(c?.recurrence).toEqual({
      freq: "weekly",
      interval: 1,
      byWeekday: [1, 3],
      until: day(2026, 12, 31),
    });
    expect([...(c?.exdates ?? [])].sort()).toEqual(
      [day(2026, 10, 7), day(2026, 10, 14), day(2026, 10, 19)].sort(),
    );
    const days = expandAll(r.events, day(2026, 10, 5), day(2026, 10, 21))
      .filter((e) => e.seriesId === c?.id)
      .map((e) => toLocal((e.when as { start: number }).start, TZ).day);
    expect(days).toEqual([day(2026, 10, 5), day(2026, 10, 12), day(2026, 10, 21)]);
    const moved = byTitle("Clase de ejemplo (cambiada)");
    expect(moved?.id).toBe(`ext:ejemplo:clase-1@example.com:${day(2026, 10, 14)}`);
    expect(moved?.recurrence).toBeUndefined();
  });

  it("reads UTC times and durations, shown in the calendar's zone", () => {
    const m = r.events.find((e) => e.id === "ext:ejemplo:reunion-1@example.com");
    expect(m?.when).toEqual({
      kind: "timed",
      start: Date.UTC(2026, 9, 20, 16, 0),
      end: Date.UTC(2026, 9, 20, 16, 45),
      tz: TZ,
    });
  });

  it("shows a rule it cannot repeat once, and says so", () => {
    expect(r.unsupported).toBe(1);
    expect(byTitle("Martes y miércoles")?.recurrence).toBeUndefined();
  });

  it("gives the same ids on every read, and survives an empty or broken feed", () => {
    const again = parseIcal(FEED, { calendarId: "ejemplo", defaultTz: "UTC" });
    expect(again.events.map((e) => e.id)).toEqual(r.events.map((e) => e.id));
    expect(parseIcal("", { calendarId: "x", defaultTz: TZ })).toEqual({
      name: null,
      events: [],
      unsupported: 0,
    });
    expect(
      parseIcal("<html>not a calendar</html>", { calendarId: "x", defaultTz: TZ }).events,
    ).toEqual([]);
  });
});

describe("a feed's rule is repeated only as it says (task 254)", () => {
  /** What a feed with these events shows from `from` on, 100 days: each one's day. */
  const read = (...events: string[][]) =>
    parseIcal(
      ["BEGIN:VCALENDAR", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"])]
        .concat("END:VCALENDAR")
        .join("\r\n"),
      { calendarId: "x", defaultTz: TZ },
    );
  const shown = (r: ReturnType<typeof read>, from: number, tz?: string) =>
    expandAll(r.events, from, from + 100).map((e) =>
      e.when.kind === "timed" ? toLocal(e.when.start, tz ?? e.when.tz).day : e.when.startDay,
    );
  const thursday = day(2026, 10, 1);
  const at = (rule: string, start = "20261001T093000") => [
    `DTSTART;TZID=${TZ}:${start}`,
    `RRULE:${rule}`,
    "UID:a@example.com",
  ];

  it.each([
    "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
    "FREQ=MONTHLY;BYDAY=TH",
    "FREQ=MONTHLY;BYDAY=2TU",
    "FREQ=MONTHLY;BYDAY=1TH;BYMONTH=10",
    "FREQ=MONTHLY;BYDAY=2TH,4TH",
    "FREQ=MONTHLY;BYMONTHDAY=2,15",
    "FREQ=MONTHLY;BYMONTHDAY=1,-2",
    "FREQ=MONTHLY;BYMONTHDAY=1,15;BYMONTH=10",
    "FREQ=MONTHLY;BYDAY=TH,1TH",
    "FREQ=MONTHLY;BYMONTHDAY=-1",
    "FREQ=YEARLY;BYMONTH=1,10",
    "FREQ=YEARLY;BYMONTH=10;BYDAY=1TH",
    "FREQ=DAILY;BYMONTH=10",
    "FREQ=DAILY;INTERVAL=2;BYDAY=TH,FR",
    "FREQ=DAILY;BYHOUR=9,17",
  ])("D-82 · %s: once and said, not on other days", (rule) => {
    const r = read(at(rule));
    expect(r.unsupported).toBe(1);
    expect(shown(r, thursday)).toEqual([thursday]);
  });

  it("follows one whose parts only say its own start again, and every weekday", () => {
    const kept = (rule: string, start?: string) => {
      const r = read(at(rule, start));
      expect(r.unsupported).toBe(0);
      return shown(r, thursday).slice(0, 3);
    };
    const months = [thursday, day(2026, 11, 1), day(2026, 12, 1)];
    expect(kept("FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=30;BYSECOND=0")).toEqual(months);
    expect(kept("FREQ=YEARLY;BYMONTH=10;BYMONTHDAY=1")).toEqual([thursday]);
    const last = [day(2026, 10, 31), day(2026, 11, 30), day(2026, 12, 31)];
    expect(kept("FREQ=MONTHLY;BYMONTHDAY=-1", "20261031T093000")).toEqual(last);
    const week = [thursday, thursday + 1, thursday + 4];
    expect(kept("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR")).toEqual(week);
  });

  it("follows «the first Thursday» and «the last Friday», however they are written, with a changed day", () => {
    const kept = (rule: string, start?: string, ...more: string[][]) => {
      const r = read(at(rule, start), ...more);
      expect(r.unsupported).toBe(0);
      return shown(r, thursday)
        .sort((a, b) => a - b)
        .slice(0, 3);
    };
    const first = [thursday, day(2026, 11, 5), day(2026, 12, 3)];
    expect(kept("FREQ=MONTHLY;BYDAY=1TH")).toEqual(first);
    expect(kept("FREQ=MONTHLY;BYDAY=TH;BYSETPOS=1;BYHOUR=9;WKST=MO")).toEqual(first);
    const last = [day(2026, 10, 30), day(2026, 11, 27), day(2026, 12, 25)];
    expect(kept("FREQ=MONTHLY;BYDAY=-1FR", "20261030T093000")).toEqual(last);
    // The month without a fifth has none, and does not count.
    const fifth = [day(2026, 10, 29), day(2026, 12, 31)];
    expect(kept("FREQ=MONTHLY;BYDAY=5TH;COUNT=2", "20261029T093000")).toEqual(fifth);
    const changed = [
      `DTSTART;TZID=${TZ}:20261106T120000`,
      `RECURRENCE-ID;TZID=${TZ}:20261105T093000`,
      "UID:a@example.com",
    ];
    expect(kept("FREQ=MONTHLY;BYDAY=1TH", undefined, changed)).toEqual([
      thursday,
      day(2026, 11, 6),
      day(2026, 12, 3),
    ]);
  });

  it("D-116 · follows several days of the month, by their weekday or their number, with a day taken out", () => {
    const days = (rule: string, start?: string, ...more: string[]) => {
      const r = read([...at(rule, start), ...more]);
      expect(r.unsupported).toBe(0);
      return [...new Set([0, 35].flatMap((n) => shown(r, thursday + n)))].slice(0, 4);
    };
    const first = [thursday, day(2026, 10, 15), day(2026, 11, 5), day(2026, 11, 19)];
    expect(days("FREQ=MONTHLY;BYDAY=1TH,3TH")).toEqual(first);
    expect(days("FREQ=MONTHLY;BYDAY=TH;BYSETPOS=1,3;WKST=SU")).toEqual(first);
    // Begun in its second one, and one of them taken out.
    const out = `EXDATE;TZID=${TZ}:20261105T093000`;
    expect(days("FREQ=MONTHLY;BYDAY=1TH,3TH", "20261015T093000", out)).toEqual([
      day(2026, 10, 15),
      day(2026, 11, 19),
      day(2026, 12, 3),
      day(2026, 12, 17),
    ]);
    expect(days("FREQ=MONTHLY;BYMONTHDAY=1,15;COUNT=3")).toEqual([
      thursday,
      day(2026, 10, 15),
      day(2026, 11, 1),
    ]);
    // The last day, also of one that begins on a 30th.
    const last = [day(2026, 11, 15), day(2026, 11, 30)];
    expect(days("FREQ=MONTHLY;BYMONTHDAY=15,-1;UNTIL=20261201T000000Z", "20261115T093000")).toEqual(
      last,
    );
    const r = read(at("FREQ=MONTHLY;BYMONTHDAY=-1", "20261130T093000"));
    expect(shown(r, day(2026, 12, 1))[0]).toBe(day(2026, 12, 31));
  });

  it("one written in UTC says its parts by UTC, on another day than the event's own", () => {
    // 23:30 on Thursday 15 January in UTC: half past midnight on Friday 16 in Madrid.
    const friday = day(2026, 1, 16);
    const kept = (rule: string) => {
      const r = read(["DTSTART:20260115T233000Z", `RRULE:${rule}`, "UID:u@example.com"]);
      expect(r.unsupported).toBe(0);
      return shown(r, friday - 1, TZ).slice(0, 3);
    };
    const months = [friday, day(2026, 2, 16), day(2026, 3, 16)];
    expect(kept("FREQ=MONTHLY;BYMONTHDAY=15")).toEqual(months);
    expect(kept("FREQ=MONTHLY;BYHOUR=23;BYMINUTE=30")).toEqual(months);
    expect(kept("FREQ=YEARLY;BYMONTH=01;BYMONTHDAY=15")).toEqual([friday]);
    expect(kept("FREQ=WEEKLY;BYDAY=TH")).toEqual([friday, friday + 7, friday + 14]);
    expect(kept("FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,TH")).toEqual([friday, friday + 3, friday + 14]);
  });

  it("a month without its day has none, and its times count the ones there are", () => {
    const r = read(at("FREQ=MONTHLY;COUNT=4", "20260131T093000"));
    const from = day(2026, 1, 31);
    expect([...shown(r, from), ...shown(r, from + 101)]).toEqual([
      from,
      day(2026, 3, 31),
      day(2026, 5, 31),
      day(2026, 7, 31),
    ]);
    const leap = read(at("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29", "20240229T093000"));
    expect(shown(leap, day(2025, 2, 1))).toEqual([]);
    expect(shown(leap, day(2028, 2, 1))).toEqual([day(2028, 2, 29)]);
  });

  it("ends at the instant it says by the event's clock, not on UTC's day", () => {
    // The last one begins at 0:30 on the 3rd in Madrid: 22:30 on the 2nd in UTC.
    const late = read(at("FREQ=DAILY;UNTIL=20261002T223000Z", "20261001T003000"));
    expect(shown(late, thursday)).toEqual([thursday, thursday + 1, thursday + 2]);
    // Ended on the 2nd at midnight in New York: already the 3rd in UTC.
    const early = read([
      "DTSTART;TZID=America/New_York:20261001T180000",
      "RRULE:FREQ=DAILY;UNTIL=20261003T035959Z",
      "UID:b@example.com",
    ]);
    expect(shown(early, thursday)).toEqual([thursday, thursday + 1]);
    // By then the day's own has not begun.
    const before = read(at("FREQ=DAILY;UNTIL=20261003T000000"));
    expect(shown(before, thursday)).toEqual([thursday, thursday + 1]);
  });

  it("one shown once whose first day was changed is not there twice", () => {
    const changed = [
      `DTSTART;TZID=${TZ}:20261001T120000`,
      `RECURRENCE-ID;TZID=${TZ}:20261001T093000`,
      "UID:a@example.com",
    ];
    const r = read(at("FREQ=MONTHLY;BYDAY=TH"), changed);
    expect(r.events).toHaveLength(1);
    expect(toLocal((r.events[0] as { when: { start: number } }).when.start, TZ).minute).toBe(720);
  });
});
