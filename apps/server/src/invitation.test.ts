import { describe, expect, it } from "vitest";
import { calledOffIn, feedHas, invitationLine, invitationOf } from "./invitation.ts";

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
