import { openUserStore } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import type { Account } from "./account.ts";
import { StoreCalendar, taskDoneField } from "./calendarStore.ts";
import { ExternalItems } from "./externalItems.ts";
import { Feeds } from "./feeds.ts";
import { noticesOfAccount } from "./reminders.ts";
import { seed } from "./seed.test-util.ts";
import { todayOf } from "./today.ts";

/** Invented notes only: a calendar with something today, something tomorrow, and a task already done. */
const RAW = {
  id: "agenda",
  name: "Agenda",
  folder: "agenda/",
  account: "Agenda",
  color: "#60a5fa",
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "startTime", name: "Hora de inicio", type: "time" },
    { id: "endTime", name: "Hora de fin", type: "time" },
    { id: "completed", name: "Hecha", type: "checkbox" },
  ],
  mapping: {
    title: "title",
    when: { kind: "split", date: "date", startTime: "startTime", endTime: "endTime" },
    task: { column: "completed" },
  },
};
const NOTES: Record<string, string> = {
  "agenda/a.md":
    '---\ntitle: "Clase de ejemplo"\ndate: "2026-10-22"\nstartTime: "10:00"\nendTime: "11:30"\ncompleted: false\n---\n',
  "agenda/b.md": '---\ntitle: "Entregar las notas"\ndate: "2026-10-22"\ncompleted: true\n---\n',
  "agenda/c.md": '---\ntitle: "Día del libro inventado"\ndate: "2026-10-22"\n---\n',
  "agenda/d.md": '---\ntitle: "Tutoría"\ndate: "2026-10-23"\ncompleted: false\n---\n',
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

describe("Inicio's «Hoy»", () => {
  it("says how many there are when it leaves some out (task 245)", async () => {
    const store = openUserStore(":memory:");
    const many = Object.fromEntries(
      Array.from({ length: 42 }, (_, i) => [
        `agenda/n${i}.md`,
        `---\ntitle: "Cosa ${i}"\ndate: "2026-10-22"\ncompleted: false\n---\n`,
      ]),
    );
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar: RAW }], many);
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    const at = { tz: "Europe/Madrid", device: "movil" };
    const r = await todayOf(store, cal, { ...at, now: Date.UTC(2026, 9, 22, 6) });
    expect([r.items.length, r.total]).toEqual([30, 42]);
    const none = await todayOf(store, cal, { ...at, now: Date.UTC(2026, 9, 23, 6) });
    expect([none.items.length, none.total]).toEqual([0, 0]);
  });

  it("is what the calendars hold today, in the device's timezone: all day first, by the hour, what is done last", async () => {
    const store = openUserStore(":memory:");
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar: RAW }], NOTES);
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    // 08:00 in Madrid on the 22nd (06:00 UTC).
    const r = await todayOf(store, cal, {
      tz: "Europe/Madrid",
      now: Date.UTC(2026, 9, 22, 6),
      device: "movil",
    });
    expect(r.day).toBe("2026-10-22");
    expect(r.items.map((x) => [x.title, x.start, x.done])).toEqual([
      ["Día del libro inventado", null, false],
      ["Clase de ejemplo", "10:00", false],
      ["Entregar las notas", null, true],
    ]);
    // A task brings the box that marks it done, so a tap can tick it.
    const done = taskDoneField(store, "t_agenda");
    expect(r.items[1]).toMatchObject({ type: "t_agenda", collection: "Agenda", task: true });
    expect(r.items[1]?.doneField).toBe(done?.id);
    // Late at night in Madrid it is already the 23rd.
    const late = await todayOf(store, cal, {
      tz: "Europe/Madrid",
      now: Date.UTC(2026, 9, 22, 22, 30),
      device: "movil",
    });
    expect(late.items.map((x) => x.title)).toEqual(["Tutoría"]);
  });

  it("D-143 · of a series kept in one record says which of its days is today's, by its own clock, a task or not (task 397)", async () => {
    const store = openUserStore(":memory:");
    const text = (id: string, name: string) => ({ id, name, type: "text" });
    const calendar = {
      ...RAW,
      columns: [
        ...RAW.columns,
        text("rule", "Repetición"),
        text("zone", "Zona horaria"),
        { id: "out", name: "Días sin", type: "dates" },
      ],
      mapping: {
        ...RAW.mapping,
        when: { ...RAW.mapping.when, timezone: "zone" },
        recurrence: "rule",
        exdates: "out",
      },
    };
    const weekly = (title: string, more: string) =>
      `---\ntitle: "${title}"\nrule: "FREQ=WEEKLY"\n${more}---\n`;
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar }], {
      "agenda/yoga.md": weekly("Yoga", 'date: "2026-10-08"\nstartTime: "10:00"\n'),
      // 20:00 of the 21st in Los Angeles is 05:00 of the 22nd in Madrid.
      "agenda/lejos.md": weekly(
        "Lejos",
        'date: "2026-10-07"\nstartTime: "20:00"\nzone: "America/Los_Angeles"\n',
      ),
    });
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    const at = { tz: "Europe/Madrid", device: "movil", now: Date.UTC(2026, 9, 22, 6) };
    const { items } = await todayOf(store, cal, at);
    expect(items.map((x) => [x.title, x.start, x.task, x.time])).toEqual([
      ["Lejos", "05:00", false, "2026-10-21"],
      ["Yoga", "10:00", false, "2026-10-22"],
    ]);
  });

  it("tells each hour where the device is: what is at 10:00 in Madrid is at 9:00 in London, and at 1:30 in Los Angeles the day it falls (task 239)", async () => {
    const store = openUserStore(":memory:");
    const night = '---\ntitle: "Llamada"\ndate: "2026-10-23"\nstartTime: "10:30"\n---\n';
    const seedNotes = { ...NOTES, "agenda/e.md": night };
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar: RAW }], seedNotes);
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    expect((await cal.snapshot()).views[0]?.tz).toBe(store.zone);
    const at = (tz: string, now: number) => todayOf(store, cal, { tz, now, device: "movil" });
    const london = await at("Europe/London", Date.UTC(2026, 9, 22, 6));
    expect(london.items.find((x) => x.title === "Clase de ejemplo")?.start).toBe("09:00");
    // 23 October at 10:30 in Madrid is still that day at 1:30 in Los Angeles, and the 22nd at 22:30 in Honolulu.
    const la = await at("America/Los_Angeles", Date.UTC(2026, 9, 23, 8));
    expect(la.items.find((x) => x.title === "Llamada")?.start).toBe("01:30");
    const honolulu = await at("Pacific/Honolulu", Date.UTC(2026, 9, 23, 8));
    expect([honolulu.day, honolulu.items.find((x) => x.title === "Llamada")?.start]).toEqual([
      "2026-10-22",
      "22:30",
    ]);
  });

  it("the phone's reminders say each hour where the phone is, at the event's real moment, outside calendars too (task 239)", async () => {
    const store = openUserStore(":memory:");
    const calendar = { ...RAW, reminders: { timed: "10m" } };
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar }], NOTES);
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    // An outside event whose file says no zone: its hours are the account's.
    const feed = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:cine@example.com",
      "DTSTART:20261022T200000",
      "DTEND:20261022T220000",
      "SUMMARY:Cine de ejemplo",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const externals = [
      {
        id: "ocio",
        name: "Ocio",
        url: "https://example.com/ocio.ics",
        color: "#fff",
        reminders: { timed: "10m" },
      },
    ];
    const said = await noticesOfAccount(
      cal,
      { prefs: {}, externals } as unknown as Account,
      new Feeds(async () => feed),
      1,
      { tz: "Europe/London", hours: 24, locale: "es", h24: true, now: Date.UTC(2026, 9, 22, 5) },
    );
    const of = (title: string) => said.find((n) => n.title === title);
    expect(of("Clase de ejemplo")).toMatchObject({ at: Date.UTC(2026, 9, 22, 7, 50) });
    expect(of("Clase de ejemplo")?.body).toContain("09:00–10:30");
    expect(of("Cine de ejemplo")?.body).toContain("19:00–21:00");
  });

  it("a record linked to an outside event is at that event's time, also in the phone's reminders, and once (task 254)", async () => {
    const store = openUserStore(":memory:");
    const calendar = {
      ...RAW,
      reminders: { timed: "10m" },
      columns: [...RAW.columns, { id: "link", name: "Enlace", type: "text" }],
      mapping: { ...RAW.mapping, external: "link" },
    };
    const linked = (n: number, date: string) =>
      `---\ntitle: "Clase ${n} con nota"\ndate: "${date}"\nstartTime: "10:00"\nendTime: "11:00"\nlink: "ext:campus:c${n}"\n---\n`;
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar }], {
      "agenda/1.md": linked(1, "2026-10-22"),
      "agenda/2.md": linked(2, "2026-10-22"),
      "agenda/3.md": linked(3, "2026-10-23"),
    });
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    // The first at another hour since, the second on another day, and the third brought to this one.
    const outside = (n: number, start: string) => [
      "BEGIN:VEVENT",
      `UID:c${n}`,
      `DTSTART:202610${start}00`,
      "DURATION:PT1H",
      `SUMMARY:Clase ${n}`,
      "END:VEVENT",
    ];
    const feeds = new Feeds(async () =>
      [
        "BEGIN:VCALENDAR",
        ...outside(1, "22T1630"),
        ...outside(2, "24T1000"),
        ...outside(3, "22T1800"),
        "END:VCALENDAR",
      ].join("\r\n"),
    );
    const campus = { id: "campus", name: "Campus", url: "https://example.com/campus.ics" };
    await feeds.get(1, campus.id, campus.url);
    const outsides = new ExternalItems(feeds, "Europe/Madrid");
    const now = Date.UTC(2026, 9, 22, 6);
    const { items } = await todayOf(store, cal, {
      tz: "Europe/Madrid",
      now,
      device: "movil",
      linked: (own) => outsides.linked(1, [campus], own),
    });
    expect(items.map((x) => [x.title, x.start])).toEqual([
      ["Clase 1 con nota", "16:30"],
      ["Clase 3 con nota", "18:00"],
    ]);
    for (const reminders of [undefined, { timed: "10m" }]) {
      const account = { prefs: {}, externals: [{ ...campus, color: "#fff", reminders }] };
      const said = await noticesOfAccount(cal, account as unknown as Account, feeds, 1, {
        tz: "Europe/Madrid",
        hours: 24,
        locale: "es",
        h24: true,
        now,
      });
      expect(said.map((n) => [n.title, n.at])).toEqual([
        ["Clase 1 con nota", Date.UTC(2026, 9, 22, 14, 20)],
        ["Clase 3 con nota", Date.UTC(2026, 9, 22, 15, 50)],
      ]);
    }
  });
});
