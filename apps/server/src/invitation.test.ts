import { formatRule, isoToDay } from "@boni/calendar";
import { describe, expect, it } from "vitest";
import {
  calledOffIn,
  feedHas,
  invitationLine,
  invitationOf,
  ruleIn,
  spansOf,
} from "./invitation.ts";

/** Invented invitations only, shaped like the ones calendars send. */
const google = (o: { method?: string; start?: string; end?: string; uid?: string } = {}) =>
  [
    "BEGIN:VCALENDAR",
    "PRODID:-//Example//Calendar//ES",
    "VERSION:2.0",
    `METHOD:${o.method ?? "REQUEST"}`,
    "BEGIN:VTIMEZONE",
    "TZID:Europe/Madrid",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    `DTSTART;TZID=Europe/Madrid:${o.start ?? "20261111T170000"}`,
    `DTEND;TZID=Europe/Madrid:${o.end ?? "20261111T180000"}`,
    "DTSTAMP:20261103T100000Z",
    "ORGANIZER;CN=Secretaría Ejemplo:mailto:secretaria.ejemplo@universidad.example",
    `UID:${o.uid ?? "0123abcd@example.com"}`,
    "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;CN=elena.ejemplo@example.com:mailto:elena.ejemp",
    " lo@example.com",
    "DESCRIPTION:Entrevista de reconocimiento de créditos.\\n\\nUnirse a la reunión Zoom\\nhttps://example.zoom.us/j/9",
    " 8765432100?pwd=abc\\n\\nID de reunión: 987 6543 2100",
    "LOCATION:Sala 2.3\\, Edificio Ejemplo",
    "SEQUENCE:0",
    "STATUS:CONFIRMED",
    "SUMMARY:Reconocimiento experiencia profesional_Ejemplo",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

describe("a calendar invitation read by code (task 45)", () => {
  it("gives the event's day and hours in the user's timezone, its place, its video-call link and its UID", () => {
    const i = invitationOf(google(), "Europe/Madrid");
    expect(i).toMatchObject({
      uid: "0123abcd@example.com",
      title: "Reconocimiento experiencia profesional_Ejemplo",
      method: "REQUEST",
      day: "2026-11-11",
      start: "17:00",
      end: "18:00",
      tz: "Europe/Madrid",
      location: "Sala 2.3, Edificio Ejemplo",
      // The folded line is joined before the link is read.
      link: "https://example.zoom.us/j/98765432100?pwd=abc",
    });
    expect(invitationLine(i as NonNullable<typeof i>)).toBe(
      "Invitación: Reconocimiento experiencia profesional_Ejemplo · 2026-11-11 17:00–18:00 · Sala 2.3, Edificio Ejemplo",
    );
  });

  it("converts UTC times to the user's timezone, and an all-day or multi-day event has no hours to keep", () => {
    const utc = google({ start: "20261111T160000Z", end: "20261111T170000Z" }).replace(
      /;TZID=Europe\/Madrid/g,
      "",
    );
    expect(invitationOf(utc, "Europe/Madrid")).toMatchObject({ start: "17:00", end: "18:00" });
    expect(invitationOf(utc, "America/Mexico_City")).toMatchObject({
      day: "2026-11-11",
      start: "10:00",
      end: "11:00",
    });
    const allDay = google().replace(
      /DTSTART;TZID=Europe\/Madrid:\d+T\d+\r\nDTEND;TZID=Europe\/Madrid:\d+T\d+/,
      "DTSTART;VALUE=DATE:20261111\r\nDTEND;VALUE=DATE:20261112",
    );
    expect(invitationOf(allDay, "Europe/Madrid")).toMatchObject({
      day: "2026-11-11",
      start: null,
      end: null,
    });
    const overnight = google({ start: "20261111T233000", end: "20261112T003000" });
    expect(invitationOf(overnight, "Europe/Madrid")).toMatchObject({ start: "23:30", end: null });
  });

  it("says the method, and is null without an event or with a broken file", () => {
    expect(invitationOf(google({ method: "CANCEL" }), "Europe/Madrid")?.method).toBe("CANCEL");
    expect(invitationOf("BEGIN:VCALENDAR\r\nEND:VCALENDAR", "Europe/Madrid")).toBeNull();
    expect(invitationOf("not a calendar at all", "Europe/Madrid")).toBeNull();
    expect(
      invitationOf("BEGIN:VEVENT\r\nDTSTART:garbage\r\nEND:VEVENT", "Europe/Madrid"),
    ).toBeNull();
  });

  it("reads its own identifier, not an alarm's, and says which event a cancellation calls off (task 278)", () => {
    const alarm = google().replace(
      /(UID:0123abcd@example\.com)/,
      "BEGIN:VALARM\r\nUID:alarma@example.com\r\nEND:VALARM\r\n$1",
    );
    expect(invitationOf(alarm, "Europe/Madrid")?.uid).toBe("0123abcd@example.com");
    const off = (text: string) => calledOffIn(text, "Europe/Madrid");
    expect(off(google())).toBeNull();
    expect(off(google({ method: "CANCEL" }))?.uid).toBe("0123abcd@example.com");
    expect(off(google().replace("STATUS:CONFIRMED", "STATUS:CANCELLED"))).toMatchObject({
      uid: "0123abcd@example.com",
      occurrence: null,
      version: 0,
    });
    // One day of a series called off, or changed, says which.
    const day = "RECURRENCE-ID;TZID=Europe/Madrid:20261111T170000\r\nSEQUENCE:3";
    expect(off(google({ method: "CANCEL" }).replace("SEQUENCE:0", () => day))).toMatchObject({
      occurrence: "2026-11-11",
      version: 3,
    });
    const one = invitationOf(
      google().replace("SEQUENCE:0", () => day),
      "Europe/Madrid",
    );
    expect([one?.uid, one?.occurrence]).toEqual(["0123abcd@example.com", "2026-11-11"]);
  });

  it("is at its hour when Outlook names the zone its own way (task 278)", () => {
    const outlook = google().replaceAll("Europe/Madrid", "Pacific Standard Time");
    expect(invitationOf(outlook, "Europe/Madrid")).toMatchObject({
      day: "2026-11-12",
      start: "02:00",
      end: "03:00",
    });
  });

  it("finds the event in a calendar's feed by its UID, folded lines included, never by a prefix", () => {
    const feed = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:0123abcd@example",
      " .com",
      "SUMMARY:Otra cosa",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(feedHas(feed, "0123abcd@example.com")).toBe(true);
    expect(feedHas(feed, "0123abcd")).toBe(false);
    expect(feedHas(feed, "")).toBe(false);
    expect(feedHas("", "0123abcd@example.com")).toBe(false);
  });
});

describe("an invitation of more than one day (task 288, D-102)", () => {
  const tz = "Europe/Madrid";
  const repeating = (...lines: string[]) =>
    google().replace("SEQUENCE:0", () => lines.join("\r\n"));
  const days = (text: string, from: string, to: string, zone = tz) => {
    const r = invitationOf(text, zone)?.repeats;
    const day = (iso: string) => isoToDay(iso) as number;
    return r ? spansOf(r, zone, day(from), day(to)).map((s) => `${s.day} ${s.start}`) : null;
  };

  it("says the day it ends when it is another, past midnight or of whole days", () => {
    const night = invitationOf(google({ start: "20261113T220000", end: "20261114T013000" }), tz);
    expect(night).toMatchObject({ day: "2026-11-13", start: "22:00", end: null });
    expect(night?.until).toBe("2026-11-14 01:30");
    expect(invitationLine(night as NonNullable<typeof night>)).toContain(
      "2026-11-13 22:00 – 2026-11-14 01:30",
    );
    const whole = google()
      .replace("DTSTART;TZID=Europe/Madrid:20261111T170000", "DTSTART;VALUE=DATE:20261111")
      .replace("DTEND;TZID=Europe/Madrid:20261111T180000", "DTEND;VALUE=DATE:20261114");
    expect(invitationOf(whole, tz)).toMatchObject({
      day: "2026-11-11",
      start: null,
      until: "2026-11-13",
    });
    expect(invitationOf(google(), tz)).toMatchObject({ until: null, repeats: null });
  });

  it("says each day it repeats: the ones taken out, the ones given apart, and the clock changes with the user's", () => {
    const out = repeating("RRULE:FREQ=WEEKLY;COUNT=4", "EXDATE;TZID=Europe/Madrid:20261118T170000");
    expect(days(out, "2026-11-01", "2027-11-01")).toEqual([
      "2026-11-11 17:00",
      "2026-11-25 17:00",
      "2026-12-02 17:00",
    ]);
    expect(invitationLine(invitationOf(out, tz) as never)).toContain("se repite");
    const apart = repeating("RDATE;TZID=Europe/Madrid:20261113T170000,20261116T170000");
    expect(days(apart, "2026-11-01", "2026-12-01")).toEqual([
      "2026-11-11 17:00",
      "2026-11-13 17:00",
      "2026-11-16 17:00",
    ]);
    // Late on Wednesday in New York is Thursday here: the rule's day of the week too.
    const far = repeating("RRULE:FREQ=WEEKLY;BYDAY=WE;COUNT=3").replaceAll(
      "Europe/Madrid:20261111T1",
      "America/New_York:20261111T2",
    );
    const r = invitationOf(far.replace("T270000", "T210000").replace("T280000", "T220000"), tz);
    expect(r).toMatchObject({ day: "2026-11-12", start: "03:00" });
    const rule = (x: ReturnType<typeof invitationOf>) =>
      formatRule(ruleIn(x?.repeats as never, tz) as never);
    expect(rule(r)).toMatch(/BYDAY=TH.*2026-11-26/);
    // A number of times ends on its last one, also when the first day is not one of the rule's; one too far, never.
    const times = (x: string) => rule(invitationOf(repeating(`RRULE:${x}`), tz));
    expect(times("FREQ=WEEKLY;BYDAY=MO;COUNT=3")).toMatch(/UNTIL=2026-11-(23|30)/);
    expect(times("FREQ=YEARLY;COUNT=90")).toBe("FREQ=YEARLY");
  });

  it("names the first day still to come when the mail came later, and says when it cannot follow the rule", () => {
    const weekly = repeating("RRULE:FREQ=WEEKLY");
    expect(invitationOf(weekly, tz, Date.UTC(2026, 10, 20, 9))?.day).toBe("2026-11-25");
    const lost = invitationOf(repeating("RRULE:FREQ=HOURLY;INTERVAL=5"), tz);
    expect(lost?.repeats).toMatchObject({ rule: null, lost: true });
    expect(lost?.day).toBe("2026-11-11");
  });
});
