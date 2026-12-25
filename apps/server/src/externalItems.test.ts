import type { CalEvent } from "@boni/calendar";
import { describe, expect, it } from "vitest";
import { dayOf, ExternalItems, itemOn } from "./externalItems.ts";
import { Feeds } from "./feeds.ts";

const FEED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:taller@example.com",
  "DTSTART;TZID=Europe/Madrid:20250915T190000",
  "DTEND;TZID=Europe/Madrid:20250915T200000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,TH",
  "SUMMARY:Taller externo",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:fiesta@example.com",
  "DTSTART;VALUE=DATE:20250918",
  "DTEND;VALUE=DATE:20250919",
  "SUMMARY:Fiesta inventada",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:noche@example.com",
  "DTSTART;TZID=Europe/Madrid:20250918T230000",
  "DTEND;TZID=Europe/Madrid:20250919T010000",
  "SUMMARY:Hasta la madrugada",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const CAMPUS = [{ id: "campus", name: "Campus", url: "https://example.com/campus.ics" }];

describe("an account's external calendars by day, for the inbox's cards (task 51)", () => {
  it("gives a day's events with their ids, once the server has the feed; an all-day one without times", async () => {
    let downloads = 0;
    const feeds = new Feeds(async () => {
      downloads++;
      return FEED;
    });
    const ext = new ExternalItems(feeds, "Europe/Madrid");
    // Not downloaded yet: nothing today, asked for in the background.
    expect(ext.items(1, CAMPUS, ["2025-09-18"])).toEqual([]);
    await new Promise((r) => setTimeout(r, 0));
    expect(downloads).toBe(1);
    const day = dayOf("2025-09-18") as number;
    expect(ext.items(1, CAMPUS, ["2025-09-18"])).toEqual([
      {
        title: "Fiesta inventada",
        start: null,
        end: null,
        external: "ext:campus:fiesta@example.com",
        calendar: "Campus",
      },
      {
        title: "Taller externo",
        start: "19:00",
        end: "20:00",
        external: `ext:campus:taller@example.com~${day}`,
        calendar: "Campus",
      },
      {
        title: "Hasta la madrugada",
        start: "23:00",
        end: "23:59",
        external: "ext:campus:noche@example.com",
        calendar: "Campus",
      },
    ]);
    // Wednesday: no occurrence; several days at once; a day that is not one.
    expect(ext.items(1, CAMPUS, ["2025-09-17"])).toEqual([]);
    expect(ext.items(1, CAMPUS, ["2025-09-15", "2025-09-18"]).map((i) => i.title)).toEqual([
      "Fiesta inventada",
      "Taller externo",
      "Taller externo",
      "Hasta la madrugada",
    ]);
    expect(ext.items(1, CAMPUS, ["ayer"])).toEqual([]);
    // A day that does not exist has nothing: the 49th of August is not 18 September, nor 31 February 3 March (task 234).
    expect(ext.items(1, CAMPUS, ["2025-08-49"])).toEqual([]);
    expect(dayOf("2026-02-31")).toBeNull();
    expect(dayOf("2028-02-29")).not.toBeNull();
    expect(ext.items(1, [], ["2025-09-18"])).toEqual([]);
    // The copy is parsed once per download, not per request.
    expect(downloads).toBe(1);
  });

  it("says whether a calendar still has an event, one day of a series included (task 278)", async () => {
    const ext = new ExternalItems(new Feeds(async () => FEED), "Europe/Madrid");
    ext.items(1, CAMPUS, ["2025-09-18"]);
    await new Promise((r) => setTimeout(r, 0));
    const day = dayOf("2025-09-18") as number;
    const has = (id: string) => ext.has(1, CAMPUS, id);
    expect(has("ext:campus:fiesta@example.com")).toBe(true);
    expect(has(`ext:campus:taller@example.com~${day}`)).toBe(true);
    expect(has(`ext:campus:taller@example.com~${day + 1}`)).toBe(false);
    expect(has("ext:campus:otra@example.com")).toBe(false);
    expect(has("ext:otro:fiesta@example.com")).toBe(false);
  });
});

it("tells an outside event's hours in the account's zone, not in the one its file says (task 239)", async () => {
  const from = FEED.replaceAll("TZID=Europe/Madrid:20250918", "TZID=America/New_York:20250918");
  const ext = new ExternalItems(new Feeds(async () => from), "Europe/Madrid");
  ext.items(1, CAMPUS, ["2025-09-19"]);
  await new Promise((r) => setTimeout(r, 0));
  // 23:00 in New York is 5:00 of the next day in Madrid.
  expect(ext.items(1, CAMPUS, ["2025-09-18"]).map((x) => x.title)).not.toContain(
    "Hasta la madrugada",
  );
  const [night] = ext.items(1, CAMPUS, ["2025-09-19"]);
  expect(night).toMatchObject({ title: "Hasta la madrugada", start: "05:00" });
});

it("an all-day one of several days is on each of them, also the last (task 254)", () => {
  const when = { kind: "allday", startDay: 100, endDay: 102 } as const;
  const trip = { id: "ext:campus:viaje", title: "Viaje inventado", when } as CalEvent;
  const on = (day: number) => itemOn(trip, day, "Europe/Madrid", "Campus") !== null;
  expect([99, 100, 101, 102, 103].map(on)).toEqual([false, true, true, true, false]);
});
