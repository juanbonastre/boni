import { describe, expect, it } from "vitest";
import { parseIcal } from "./ical.ts";
import type { CalEvent } from "./model.ts";
import { expandAll } from "./recurrence.ts";
import { daysFromCivil, toLocal } from "./time.ts";

/** Feeds as other services write them (task 278, D-95): no event missing, repeated or at the wrong hour. Invented. */
const TZ = "Europe/Madrid";
const day = daysFromCivil;
const vevent = (...lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
const feed = (...lines: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR"].join("\r\n");
const read = (...lines: string[]) =>
  parseIcal(feed(...lines), { calendarId: "campus", defaultTz: TZ });
/** Each event of a stretch of days: its title, and its day and hour in Madrid. */
const seen = (events: readonly CalEvent[], from: number, to: number) =>
  expandAll(events, from, to)
    .flatMap((e) => {
      if (e.when.kind !== "timed") return [{ at: e.when.startDay * 1440, title: e.title }];
      const l = toLocal(e.when.start, TZ);
      return l.day < from || l.day > to ? [] : [{ at: l.day * 1440 + l.minute, title: e.title }];
    })
    .sort((a, b) => a.at - b.at)
    .map(({ at, title }) => {
      const iso = new Date(at * 60_000).toISOString();
      return `${iso.slice(5, 10)} ${iso.slice(11, 16)} ${title}`;
    });
const OCTOBER = [day(2026, 10, 1), day(2026, 10, 31)] as const;

describe("the zone a feed's hours are in (task 278, D-95)", () => {
  const hour = (tzid: string, ...zone: string[]) =>
    seen(
      read(
        ...zone,
        ...vevent(
          `DTSTART;TZID=${tzid}:20261014T090000`,
          `DTEND;TZID=${tzid}:20261014T100000`,
          "UID:a@example.com",
          "SUMMARY:Reunión",
        ),
      ).events,
      ...OCTOBER,
    );

  it("Outlook's and Exchange's names are read as the zone they are", () => {
    expect(hour("Pacific Standard Time")).toEqual(["10-14 18:00 Reunión"]);
    expect(hour("GMT Standard Time")).toEqual(["10-14 10:00 Reunión"]);
    expect(hour('"Eastern Standard Time"')).toEqual(["10-14 15:00 Reunión"]);
    expect(hour("Romance Standard Time")).toEqual(["10-14 09:00 Reunión"]);
  });

  it("a name with a prefix is the zone it ends in", () => {
    expect(hour("/freeassociation.sourceforge.net/America/New_York")).toEqual([
      "10-14 15:00 Reunión",
    ]);
    expect(hour("/mozilla.org/20050126_1/America/Argentina/Buenos_Aires")).toEqual([
      "10-14 14:00 Reunión",
    ]);
  });

  const zone = (id: string, std: string, dst: string, extra: string[] = []) => [
    "BEGIN:VTIMEZONE",
    `TZID:${id}`,
    ...extra,
    "BEGIN:STANDARD",
    "DTSTART:16010101T020000",
    `TZOFFSETFROM:${dst}`,
    `TZOFFSETTO:${std}`,
    ...(std === dst ? [] : ["RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11"]),
    "END:STANDARD",
    ...(std === dst
      ? []
      : [
          "BEGIN:DAYLIGHT",
          "DTSTART:16010101T020000",
          `TZOFFSETFROM:${std}`,
          `TZOFFSETTO:${dst}`,
          "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3",
          "END:DAYLIGHT",
        ]),
    "END:VTIMEZONE",
  ];

  it("a name of its own is read by the clock the feed says it has", () => {
    expect(hour("Costa Este", ...zone("Costa Este", "-0500", "-0400"))).toEqual([
      "10-14 15:00 Reunión",
    ]);
    expect(hour("Fija", ...zone("Fija", "+0900", "+0900"))).toEqual(["10-14 02:00 Reunión"]);
    // Its winter too: the clock of the other coast changes a week after Europe's.
    const winter = read(
      ...zone("Costa Este", "-0500", "-0400"),
      ...vevent("DTSTART;TZID=Costa Este:20261028T090000", "UID:b@example.com", "SUMMARY:Otra"),
    );
    expect(seen(winter.events, ...OCTOBER)).toEqual(["10-28 14:00 Otra"]);
    expect(hour("Z1", ...zone("Z1", "+0100", "+0100", ["X-LIC-LOCATION:Africa/Lagos"]))).toEqual([
      "10-14 10:00 Reunión",
    ]);
  });

  it("a bare abbreviation is what the feed says of it, and a fixed clock the bare offset", () => {
    const summer = (id: string, ...z: string[]) =>
      seen(
        read(
          ...z,
          ...vevent(`DTSTART;TZID=${id}:20260701T100000`, "UID:e@example.com", "SUMMARY:Julio"),
        ).events,
        daysFromCivil(2026, 7, 1),
        daysFromCivil(2026, 7, 2),
      );
    expect(summer("EST", ...zone("EST", "-0500", "-0400"))).toEqual(["07-01 16:00 Julio"]);
    // Jordan's clock is +3 all year since 2022, and was not before.
    const old = read(
      ...zone("Fija", "+0300", "+0300"),
      ...vevent("DTSTART;TZID=Fija:20220110T100000", "UID:o@example.com", "SUMMARY:Antes"),
    );
    expect(old.events[0]?.when).toMatchObject({ start: Date.UTC(2022, 0, 10, 7) });
  });

  it("an unknown name with nothing said of it is in the calendar's", () => {
    expect(hour("Inventada")).toEqual(["10-14 09:00 Reunión"]);
  });

  it("a series written in UTC keeps UTC's hour when Madrid's clock changes", () => {
    const r = read(
      ...vevent(
        "DTSTART:20261016T080000Z",
        "DTEND:20261016T090000Z",
        "RRULE:FREQ=WEEKLY;COUNT=3",
        "UID:utc@example.com",
        "SUMMARY:Llamada",
      ),
    );
    expect(seen(r.events, ...OCTOBER)).toEqual([
      "10-16 10:00 Llamada",
      "10-23 10:00 Llamada",
      "10-30 09:00 Llamada",
    ]);
  });
});

describe("an identifier said more than once (task 278, D-95)", () => {
  const one = (start: string, ...more: string[]) =>
    vevent(`DTSTART;TZID=${TZ}:${start}`, "UID:a@example.com", "SUMMARY:Tutoría", ...more);

  it("the newest version is the event: moved, it is not in both places; cancelled, in none", () => {
    const old = one("20261014T090000", "SEQUENCE:0");
    const moved = one("20261015T120000", "SEQUENCE:1");
    for (const lines of [
      [...old, ...moved],
      [...moved, ...old],
    ])
      expect(seen(read(...lines).events, ...OCTOBER)).toEqual(["10-15 12:00 Tutoría"]);
    const gone = one("20261015T120000", "SEQUENCE:2", "STATUS:CANCELLED");
    expect(read(...gone, ...old, ...moved).events).toEqual([]);
  });

  it("the same event twice is one, the last written", () => {
    const a = one("20261014T090000", "LAST-MODIFIED:20261001T080000Z", "LOCATION:Aula 2");
    const b = one("20261014T090000", "LAST-MODIFIED:20260901T080000Z", "LOCATION:Aula 1");
    const { events } = read(...a, ...b);
    expect(events.map((e) => e.location)).toEqual(["Aula 2"]);
  });

  it("a service that gives every event the same one loses none, each with an id of its own", () => {
    const { events } = read(...one("20261014T090000"), ...one("20261015T090000"));
    expect(seen(events, ...OCTOBER)).toEqual(["10-14 09:00 Tutoría", "10-15 09:00 Tutoría"]);
    expect(new Set(events.map((e) => e.id)).size).toBe(2);
  });

  it("those of such a service keep their ids whatever comes first, and one changed once hides no other", () => {
    const dentist = vevent(`DTSTART;TZID=${TZ}:20261014T090000`, "UID:u", "SUMMARY:Dentista");
    const cut = vevent(
      `DTSTART;TZID=${TZ}:20261015T090000`,
      "UID:u",
      "SUMMARY:Peluquería",
      "SEQUENCE:1",
    );
    const third = vevent(`DTSTART;TZID=${TZ}:20261016T090000`, "UID:u", "SUMMARY:Taller de coches");
    const ids = (...lines: string[]) =>
      Object.fromEntries(read(...lines).events.map((e) => [e.title, e.id]));
    const all = ids(...dentist, ...cut, ...third);
    expect(Object.keys(all).sort()).toEqual(["Dentista", "Peluquería", "Taller de coches"]);
    expect(ids(...third, ...cut, ...dentist)).toEqual(all);
    expect(ids(...cut, ...third).Peluquería).toBe(all.Peluquería);
  });

  it("a changed day of a series said twice shows once, as it was last", () => {
    const series = one("20261005T090000", "RRULE:FREQ=WEEKLY;COUNT=2");
    const change = (start: string, seq: number) =>
      one(start, `RECURRENCE-ID;TZID=${TZ}:20261012T090000`, `SEQUENCE:${seq}`);
    const { events } = read(
      ...series,
      ...change("20261013T100000", 1),
      ...change("20261014T110000", 2),
    );
    expect(seen(events, ...OCTOBER)).toEqual(["10-05 09:00 Tutoría", "10-14 11:00 Tutoría"]);
  });
});

describe("a changed day of a series (task 278, D-95)", () => {
  it("is the series' own day, whatever zone the change is written in", () => {
    // Every day at half past midnight in Madrid; one moved to New York's evening, its day said in New York's clock.
    const { events } = read(
      ...vevent(
        `DTSTART;TZID=${TZ}:20261012T003000`,
        "RRULE:FREQ=DAILY;COUNT=3",
        "UID:n@example.com",
        "SUMMARY:Turno",
      ),
      ...vevent(
        "DTSTART;TZID=America/New_York:20261013T200000",
        "RECURRENCE-ID;TZID=America/New_York:20261012T183000",
        "UID:n@example.com",
        "SUMMARY:Turno cambiado",
      ),
    );
    expect(seen(events, ...OCTOBER)).toEqual([
      "10-12 00:30 Turno",
      "10-14 00:30 Turno",
      "10-14 02:00 Turno cambiado",
    ]);
  });

  it("the days a series adds one by one are there, less the ones taken out", () => {
    const { events } = read(
      ...vevent(
        `DTSTART;TZID=${TZ}:20261005T090000`,
        `DTEND;TZID=${TZ}:20261005T100000`,
        "RRULE:FREQ=WEEKLY;COUNT=2",
        `RDATE;TZID=${TZ}:20261007T090000,20261012T090000,20261020T170000`,
        `EXDATE;TZID=${TZ}:20261007T090000`,
        "UID:r@example.com",
        "SUMMARY:Taller",
      ),
      ...vevent(
        "DTSTART;VALUE=DATE:20261001",
        "RDATE;VALUE=DATE:20261009",
        "UID:f@example.com",
        "SUMMARY:Cierre",
      ),
    );
    expect(seen(events, ...OCTOBER)).toEqual([
      "10-01 00:00 Cierre",
      "10-05 09:00 Taller",
      "10-09 00:00 Cierre",
      "10-12 09:00 Taller",
      "10-20 17:00 Taller",
    ]);
  });
});
