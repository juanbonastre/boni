// The notice of each day of what was left undone (leftNotice.ts, task 331): when it goes, how often and what it says.
import { fromLocal, isoToDay } from "@boni/calendar";
import { openUserStore, setLanguage } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { StoreCalendar } from "./calendarStore.ts";
import { LeftNotices, leftNoticeView, leftText, setLeftNotice } from "./leftNotice.ts";
import { changeLeft } from "./leftUndone.ts";
import { calendarDef, seed } from "./seed.test-util.ts";
import { leftOf, todayOf } from "./today.ts";

const TZ = "Europe/Madrid";
const MIN = 60_000;
/** That minute of that day in Madrid. */
const at = (day: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return fromLocal(isoToDay(day) as number, h * 60 + m, TZ);
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

/** An account with these tasks (title, day), its clock, and one device that hears it or not. */
function account(tasks: [string, string][], start: number) {
  const store = openUserStore(":memory:");
  const folder = "agenda/tareas/";
  seed(
    store,
    [
      {
        key: "tareas",
        name: "Tareas",
        folder,
        calendar: calendarDef("tareas", "Tareas", "agenda/tareas"),
      },
    ],
    Object.fromEntries(
      tasks.map(([title, date], i) => [
        `${folder}${i}.md`,
        `---\ntitle: ${JSON.stringify(title)}\ndate: "${date}"\ncompleted: false\n---\n`,
      ]),
    ),
  );
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  const o = {
    now: start,
    /** Whether there is a computer connected, and whether what is sent is taken. */
    here: true,
    takes: true,
    told: [] as { at: number; text: string }[],
    tries: 0,
    /** How often the list was read for it. */
    looks: 0,
  };
  const make = () =>
    new LeftNotices({
      host: {
        hasStore: () => true,
        store: () => store,
        listening: () => o.here,
        phones: null,
        leftUndone: () => {
          o.looks++;
          return leftOf(store, cal, { tz: TZ, now: o.now });
        },
        notifyOne: async (_a, text) => {
          o.tries++;
          if (o.takes) o.told.push({ at: o.now, text });
          return o.takes;
        },
      },
      accounts: () => [1],
      tz: TZ,
      now: () => o.now,
    });
  let notices = make();
  return {
    o,
    store,
    set: (hour: string, on = true) => setLeftNotice(store, { on, at: hour }, o.now),
    view: () => leftNoticeView(store, o.now, TZ),
    /** The server started again: what it had in memory is gone. */
    restart: () => {
      notices = make();
    },
    tickAt: async (now: number) => {
      o.now = now;
      await notices.tick();
    },
    /** Minute by minute (every five), as the server's clock goes. */
    until: async (end: number) => {
      for (; o.now < end; o.now += 5 * MIN) await notices.tick();
    },
    today: () => todayOf(store, cal, { tz: TZ, now: o.now, device: "movil" }),
    /** Ticks it in «Hoy», as his hand does. */
    tick: async (title: string) => {
      const left = await leftOf(store, cal, { tz: TZ, now: o.now });
      const x = left.items.find((i) => i.title === title);
      const ask = { id: x?.id, day: x?.day, time: x?.time, to: "done" };
      const r = await changeLeft(store, cal, ask, { tz: TZ, now: o.now, device: "movil" });
      expect(r).toHaveProperty("undo");
    },
  };
}
type Told = { at: number; text: string }[];
const days = (told: Told) =>
  told.map((x) =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: TZ,
      dateStyle: "short",
      timeStyle: "short",
    }).format(x.at),
  );

const TWO: [string, string][] = [
  ["Pedir cita inventada", "2026-10-19"],
  ["Llamar al taller", "2026-10-20"],
];

describe("the notice of what was left undone (task 331, A-17)", () => {
  it("is off until he turns it on; then one a day at his hour, with the list and the order of «Hoy»", async () => {
    const a = account(TWO, at("2026-10-21", "08:00"));
    expect(a.view()).toMatchObject({ on: false, at: "09:00" });
    await a.until(at("2026-10-21", "20:00"));
    expect(a.o.told).toEqual([]);
    a.set("20:30");
    expect(a.view()).toEqual({ on: true, at: "20:30", next: at("2026-10-21", "20:30"), zone: TZ });
    await a.until(at("2026-10-23", "23:55"));
    expect(days(a.o.told)).toEqual(["2026-10-21 20:30", "2026-10-22 20:30", "2026-10-23 20:30"]);
    expect(a.o.told[0]?.text).toBe(
      "Quedaron 2 tareas sin hacer: «Llamar al taller» y «Pedir cita inventada».",
    );
    expect((await a.today()).left.items.map((x) => x.title)).toEqual([
      "Llamar al taller",
      "Pedir cita inventada",
    ]);
    a.set("20:30", false);
    await a.until(at("2026-10-24", "23:55"));
    expect(a.o.told).toHaveLength(3);
  });

  it("says nothing on a day with none left, and that day is over: one that is ticked before the hour does not count", async () => {
    const a = account([["Llamar al taller", "2026-10-20"]], at("2026-10-21", "08:00"));
    a.set("09:00");
    await a.tick("Llamar al taller");
    await a.until(at("2026-10-22", "12:00"));
    expect([a.o.tries, a.o.looks]).toEqual([0, 2]);
  });

  it("an hour already past when he chooses it is tomorrow's, and changing it after today's notice gives no other today", async () => {
    const a = account(TWO, at("2026-10-21", "10:00"));
    a.set("09:00");
    expect(a.view().next).toBe(at("2026-10-22", "09:00"));
    await a.until(at("2026-10-21", "12:00"));
    expect(a.o.told).toEqual([]);
    a.set("12:30");
    expect(a.view().next).toBe(at("2026-10-21", "12:30"));
    await a.until(at("2026-10-21", "13:00"));
    a.set("18:00");
    expect(a.view().next).toBe(at("2026-10-22", "18:00"));
    a.set("18:00", false);
    a.set("18:00");
    await a.until(at("2026-10-22", "19:00"));
    expect(days(a.o.told)).toEqual(["2026-10-21 12:30", "2026-10-22 18:00"]);
  });

  it("right after midnight it is already the new day: yesterday's tasks are in it", async () => {
    const a = account([["Llamar al taller", "2026-10-21"]], at("2026-10-21", "12:00"));
    a.set("00:00");
    await a.until(at("2026-10-22", "12:00"));
    expect(days(a.o.told)).toEqual(["2026-10-22 00:00"]);
    expect(a.o.told[0]?.text).toBe("Quedó 1 tarea sin hacer: «Llamar al taller».");
  });

  // Madrid: the clocks go back on 25 October 2026 (from 3:00 to 2:00) and forward on 28 March 2027 (from 2:00 to 3:00).
  it.each([
    ["2026-10-24", "2026-10-27", "02:30"],
    ["2026-10-24", "2026-10-27", "02:00"],
    ["2026-10-24", "2026-10-27", "00:00"],
    ["2027-03-27", "2027-03-30", "02:30"],
    ["2027-03-27", "2027-03-30", "02:00"],
    ["2027-03-27", "2027-03-30", "23:55"],
  ])("the clocks change between %s and %s: still one a day at %s", async (from, to, hour) => {
    const a = account(TWO, at(from, "00:00") - 5 * MIN);
    a.set(hour);
    await a.until(at(to, "00:00") - MIN);
    expect(new Set(days(a.o.told).map((x) => x.slice(0, 10))).size).toBe(3);
    expect(a.o.told).toHaveLength(3);
  });

  it("with the server off at that hour, or nobody to hear it, it goes later that day, once and as things are by then; never the next day's morning", async () => {
    const a = account(TWO, at("2026-10-21", "08:00"));
    a.set("09:00");
    // Off from before 9:00 until 17:00.
    a.restart();
    await a.tick("Llamar al taller");
    await a.tickAt(at("2026-10-21", "17:00"));
    expect(a.o.told.map((x) => x.text)).toEqual([
      "Quedó 1 tarea sin hacer: «Pedir cita inventada».",
    ]);
    // Started again at once: not a second time.
    a.restart();
    await a.tickAt(at("2026-10-21", "17:01"));
    expect(a.o.told).toHaveLength(1);
    // The next day nobody is in at 9:00: the computer is turned on at 19:00.
    a.o.here = false;
    await a.until(at("2026-10-22", "19:00"));
    expect([a.o.told.length, a.o.tries]).toEqual([1, 1]);
    a.o.here = true;
    await a.until(at("2026-10-22", "23:00"));
    expect(days(a.o.told).at(-1)).toBe("2026-10-22 19:01");
    // Off a whole day, and back at 8:00: that day's comes at its hour.
    await a.tickAt(at("2026-10-24", "08:00"));
    expect(a.o.told).toHaveLength(2);
    await a.until(at("2026-10-24", "10:00"));
    expect(days(a.o.told).at(-1)).toBe("2026-10-24 09:00");
    // An hour near midnight: back at 0:30, it still says it, and that day's comes at its hour too.
    a.set("23:50");
    await a.tickAt(at("2026-10-26", "00:30"));
    await a.until(at("2026-10-26", "23:59"));
    expect(days(a.o.told).slice(3)).toEqual(["2026-10-26 00:30", "2026-10-26 23:50"]);
  });

  it("one that nobody took is tried again, ten minutes apart, until someone does", async () => {
    const a = account(TWO, at("2026-10-21", "08:55"));
    a.set("09:00");
    a.o.takes = false;
    await a.until(at("2026-10-21", "10:00"));
    expect(a.o.tries).toBe(6);
    a.o.takes = true;
    await a.until(at("2026-10-21", "23:00"));
    expect(days(a.o.told)).toEqual(["2026-10-21 10:00"]);
  });

  it("turned off while the list was being read, it says nothing", async () => {
    const a = account(TWO, at("2026-10-21", "08:00"));
    a.set("09:00");
    a.o.now = at("2026-10-21", "09:00");
    const going = a.tickAt(a.o.now);
    a.set("09:00", false);
    await going;
    expect(a.o.tries).toBe(0);
  });

  it("takes only a switch and an hour of the day", () => {
    const a = account([], at("2026-10-21", "08:00"));
    const bad = [null, {}, { on: "sí" }, { on: true, at: "9:00" }, { at: "24:00" }, { at: 9 }];
    for (const body of bad) expect(setLeftNotice(a.store, body, a.o.now)).toBe(false);
    expect(a.view()).toMatchObject({ on: false, at: "09:00" });
    // Each alone: another device's change of the other stays.
    expect(setLeftNotice(a.store, { at: "20:30" }, a.o.now)).toBe(true);
    expect(setLeftNotice(a.store, { on: true }, a.o.now)).toBe(true);
    expect(a.view()).toMatchObject({ on: true, at: "20:30" });
  });

  it("says three names and counts the rest, each cut and on one line, in the app's language", () => {
    const items = ["Uno", "Dos\n\tcon  salto", "x".repeat(80), "Cuatro"].map((title) => ({
      title,
    }));
    expect(leftText({ items, total: 42 }, "es")).toBe(
      `Quedaron 42 tareas sin hacer: «Uno», «Dos con salto», «${"x".repeat(59)}…» y 39 más.`,
    );
    expect(leftText({ items: [{ title: " " }], total: 1 }, "es")).toBe(
      "Quedó 1 tarea sin hacer: «Sin título».",
    );
    expect(leftText({ items: items.slice(0, 2), total: 2 }, "en")).toBe(
      "2 tasks were left undone: «Uno» and «Dos con salto».",
    );
    expect(leftText({ items: [{ title: "" }], total: 1 }, "en")).toBe(
      "1 task was left undone: «Untitled».",
    );
  });

  it("is in the language of his app", async () => {
    const a = account(TWO, at("2026-10-21", "08:00"));
    setLanguage(a.store, "en");
    a.set("09:00");
    await a.until(at("2026-10-21", "09:30"));
    expect(a.o.told[0]?.text).toBe(
      "2 tasks were left undone: «Llamar al taller» and «Pedir cita inventada».",
    );
  });
});
