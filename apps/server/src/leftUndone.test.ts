// What was left undone in «Hoy» (leftUndone.ts, task 323): which tasks are listed, and what a tick and «Pasar a hoy» write.
import { occurrenceDays, rowToEvent } from "@boni/calendar";
import { cpu, TIMED, under } from "@boni/pace";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { undoHand } from "./audit.ts";
import { StoreCalendar } from "./calendarStore.ts";
import { changeLeft, modelOf } from "./leftUndone.ts";
import { seed } from "./seed.test-util.ts";
import { todayOf } from "./today.ts";

const TZ = "Europe/Madrid";
/** 08:00 in Madrid on Thursday 22 October 2026. */
const NOW = Date.UTC(2026, 9, 22, 6);

/** Invented tasks: a calendar with a box, its day (and the last one), its hours and a series kept one record each. */
const TAREAS = {
  id: "tareas",
  name: "Tareas",
  folder: "tareas/",
  account: "Agenda",
  color: "#60a5fa",
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "endDate", name: "Hasta", type: "date" },
    { id: "startTime", name: "Hora de inicio", type: "time" },
    { id: "endTime", name: "Hora de fin", type: "time" },
    { id: "completed", name: "Hecha", type: "checkbox" },
    { id: "serie", name: "Serie", type: "text" },
    { id: "repite", name: "Repite", type: "text" },
  ],
  mapping: {
    title: "title",
    when: {
      kind: "split",
      date: "date",
      endDate: "endDate",
      startTime: "startTime",
      endTime: "endTime",
    },
    task: { column: "completed" },
    series: { id: "serie", rule: "repite" },
  },
};
/** The other kind: a series kept in one record, with the days taken out of it. */
const HABITOS = {
  ...TAREAS,
  id: "habitos",
  name: "Hábitos",
  folder: "habitos/",
  columns: [
    ...TAREAS.columns.filter((c) => c.id !== "serie"),
    { id: "sin", name: "Días sin", type: "dates" },
  ],
  mapping: {
    title: "title",
    when: { kind: "split", date: "date", startTime: "startTime", endTime: "endTime" },
    task: { column: "completed" },
    recurrence: "repite",
    exdates: "sin",
  },
};

const note = (v: Record<string, string | boolean>) =>
  `---\n${Object.entries(v)
    .map(([k, x]) => `${k}: ${typeof x === "string" ? JSON.stringify(x) : x}`)
    .join("\n")}\n---\n`;
const task = (title: string, date: string, more: Record<string, string | boolean> = {}) =>
  note({ title, date, completed: false, ...more });

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function open(notes: Record<string, string>, habitos: Record<string, unknown> = HABITOS) {
  const store = openUserStore(":memory:");
  seed(
    store,
    [
      { key: "tareas", name: "Tareas", folder: "tareas/", calendar: TAREAS },
      { key: "habitos", name: "Hábitos", folder: "habitos/", calendar: habitos },
    ],
    notes,
  );
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  const at = { tz: TZ, now: NOW, device: "movil" };
  return {
    store,
    cal,
    today: (more: Partial<typeof at> = {}) => todayOf(store, cal, { ...at, ...more }),
    change: (body: unknown, more: object = {}) => changeLeft(store, cal, body, { ...at, ...more }),
    undo: (seqs: number[]) => undoHand(store, "movil", { seqs }),
  };
}
type Opened = ReturnType<typeof open>;
const said = async (o: Opened) =>
  (await o.today()).left.items.map((x) => [x.title, x.day, x.start]);
const first = async (o: Opened, to: "done" | "today") => {
  const x = (await o.today()).left.items[0];
  return o.change({ id: x?.id, day: x?.day, time: x?.time, to });
};
/** Every day each task of that title is on in the calendar, done ones with a tick, a rule's days up to the 25th. */
async function daysOf(o: Opened, title: string) {
  const snap = await o.cal.snapshot();
  const model = modelOf(snap, TZ);
  const iso = (d: number) => new Date(d * 86_400_000).toISOString().slice(5, 10);
  return snap.rows
    .flatMap((r) => {
      const ev = rowToEvent(model, r);
      if (!ev || ev.title !== title || ev.when.kind !== "allday") return [];
      const { startDay } = ev.when;
      const days = ev.recurrence
        ? occurrenceDays(ev, startDay, Date.UTC(2026, 9, 25) / 86_400_000)
        : [startDay];
      return days.map((d) => iso(d) + (ev.done ? " ✓" : ""));
    })
    .sort();
}

describe("«Sin hacer de días anteriores»", () => {
  it("is the tasks whose day passed with the box unticked, the latest first: no event, none done, none without a day", async () => {
    const o = open({
      "tareas/a.md": task("Pagar el seguro", "2026-10-19"),
      "tareas/b.md": task("Llamar al taller", "2026-10-21", { startTime: "09:00" }),
      "tareas/c.md": task("Regar", "2026-10-21", { startTime: "18:30" }),
      "tareas/d.md": note({ title: "Concierto", date: "2026-10-20" }),
      "tareas/e.md": task("Entregada", "2026-10-20", { completed: true }),
      "tareas/f.md": note({ title: "Sin día", completed: false }),
      "tareas/g.md": task("La de hoy", "2026-10-22"),
      "tareas/h.md": task("Mañana", "2026-10-23"),
      "tareas/i.md": task("Viaje largo", "2026-10-18", { endDate: "2026-10-22" }),
      "tareas/j.md": task("Obra corta", "2026-10-15", { endDate: "2026-10-18" }),
    });
    expect(await said(o)).toEqual([
      ["Regar", "2026-10-21", "18:30"],
      ["Llamar al taller", "2026-10-21", "09:00"],
      ["Pagar el seguro", "2026-10-19", null],
      ["Obra corta", "2026-10-18", null],
    ]);
    const { items, left } = await o.today();
    expect(items.map((x) => x.title).sort()).toEqual(["La de hoy", "Viaje largo"]);
    expect(left).toMatchObject({
      total: 4,
      items: [{ collection: "Tareas", moves: true }, {}, {}, {}],
    });
  });

  it("passes the day where the device is, and says how many there are when it leaves some out", async () => {
    const o = open({ "tareas/a.md": task("Cenar", "2026-10-22", { startTime: "23:00" }) });
    expect(await said(o)).toEqual([]);
    // Half past midnight in Madrid; in New York it is still the 22nd, and it was at 17:00.
    const late = { now: Date.UTC(2026, 9, 22, 22, 30) };
    expect((await o.today(late)).left.items).toMatchObject([{ day: "2026-10-22", start: "23:00" }]);
    expect((await o.today({ ...late, tz: "America/New_York" })).left.items).toEqual([]);
    const many = open(
      Object.fromEntries(
        Array.from({ length: 42 }, (_, i) => [`tareas/n${i}.md`, task(`Cosa ${i}`, "2026-10-01")]),
      ),
    );
    const { left } = await many.today();
    expect([left.items.length, left.total]).toEqual([30, 42]);
  });

  it("a tick and «Pasar a hoy» are each one change with its «Deshacer»; the hour, the days it lasts and the rest stay", async () => {
    const o = open({
      "tareas/a.md": task("Llamar", "2026-10-21", { startTime: "09:00", endTime: "09:30" }),
      "tareas/b.md": task("Obra", "2026-10-15", { endDate: "2026-10-18" }),
    });
    const row = (title: string) =>
      o.cal.snapshot().then((s) => s.rows.find((r) => r.values.title === title)?.values);
    const was = await row("Llamar");
    const moved = await first(o, "today");
    expect(moved).toMatchObject({ undo: [expect.any(Number)] });
    expect(await row("Llamar")).toEqual({ ...was, date: "2026-10-22" });
    const { items, left } = await o.today();
    expect(items.map((x) => [x.title, x.start])).toEqual([["Llamar", "09:00"]]);
    expect(left.items.map((x) => x.title)).toEqual(["Obra"]);
    expect("undo" in moved && o.undo(moved.undo)).toBe(1);
    expect(await row("Llamar")).toEqual(was);
    const done = await first(o, "done");
    expect(await row("Llamar")).toEqual({ ...was, completed: true });
    // The one of several days starts today and lasts what it did.
    await first(o, "today");
    expect(await row("Obra")).toMatchObject({ date: "2026-10-22", endDate: "2026-10-25" });
    expect(await said(o)).toEqual([]);
    expect("undo" in done && o.undo(done.undo)).toBe(1);
    expect(await said(o)).toEqual([["Llamar", "2026-10-21", "09:00"]]);
  });

  it("one that is not as he saw it is not touched: done, moved or deleted elsewhere, or asked wrong", async () => {
    const o = open({
      "tareas/a.md": task("Llamar", "2026-10-21"),
      "tareas/b.md": task("Comprar", "2026-10-20"),
    });
    const [a, b] = (await o.today()).left.items;
    const ask = (x: typeof a, to = "today") => ({ id: x?.id, day: x?.day, time: null, to });
    await o.change(ask(a));
    const version = o.store.version();
    expect(await o.change(ask(a))).toEqual({ error: "changed" });
    o.store.remove(b?.id ?? "", { actor: "user", device: "otro" });
    expect(await o.change(ask(b, "done"))).toEqual({ error: "changed" });
    expect(await o.change({ ...ask(b), time: "2026-10-20" })).toEqual({ error: "changed" });
    for (const bad of [
      null,
      {},
      ask(b, "borrar"),
      { ...ask(b), day: "ayer" },
      { ...ask(b), time: 3 },
    ])
      expect(await o.change(bad)).toEqual({ error: "bad-request" });
    expect(o.store.version()).toBe(version + 1);
  });

  it("one at the time of an outside event is ticked and never moved: that calendar says when it is", async () => {
    const o = open({ "tareas/a.md": task("Clase", "2026-10-21") });
    const x = (await o.today()).left.items[0];
    const linked = (own: { id: string }[]) =>
      own.map((e) => ({ ...e, linked: { id: "ext:campus:1" } })) as never;
    expect(
      (await todayOf(o.store, o.cal, { tz: TZ, now: NOW, device: "movil", linked })).left.items,
    ).toMatchObject([{ title: "Clase", moves: false }]);
    const ask = { id: x?.id, day: x?.day, time: null };
    expect(await o.change({ ...ask, to: "today" }, { linked })).toEqual({ error: "changed" });
    expect(await o.change({ ...ask, to: "done" }, { linked })).toHaveProperty("undo");
  });
});

/** A daily task from the 18th to the 25th, one record each, with these done. */
const daily = (...done: number[]) =>
  Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [
      `tareas/s${i}.md`,
      task("Pastilla", `2026-10-${18 + i}`, {
        serie: "s1",
        repite: "FREQ=DAILY;UNTIL=2026-10-25",
        completed: done.includes(18 + i),
      }),
    ]),
  );
const ONE = {
  "habitos/a.md": task("Pastilla", "2026-10-18", { repite: "FREQ=DAILY;UNTIL=2026-10-25" }),
};

describe("a task that repeats", () => {
  it.each([
    ["one record each", daily(18)],
    ["in one record", ONE],
  ])(
    "%s: only its last day that passed, once; ticked, moved or deleted, the ones before are not brought up",
    async (_, notes) => {
      const o = open(notes);
      const { left } = await o.today();
      expect(left.items.map((x) => [x.title, x.day])).toEqual([["Pastilla", "2026-10-21"]]);
      const before = await daysOf(o, "Pastilla");
      const done = await first(o, "done");
      expect(await said(o)).toEqual([]);
      expect(await daysOf(o, "Pastilla")).toEqual(
        before.map((d) => (d === "10-21" ? "10-21 ✓" : d)),
      );
      expect("undo" in done && o.undo(done.undo)).toBeGreaterThan(0);
      expect(await daysOf(o, "Pastilla")).toEqual(before);
      // Put on today, beside today's own: the rest of the series is where it was.
      const moved = await first(o, "today");
      expect(await daysOf(o, "Pastilla")).toEqual(
        before.map((d) => (d === "10-21" ? "10-22" : d)).sort(),
      );
      expect(await said(o)).toEqual([]);
      await o.cal.topUpSeries();
      expect(await daysOf(o, "Pastilla")).toHaveLength(before.length);
      expect("undo" in moved && o.undo(moved.undo)).toBeGreaterThan(0);
      expect(await daysOf(o, "Pastilla")).toEqual(before);
      expect(await said(o)).toEqual([["Pastilla", "2026-10-21", null]]);
    },
  );

  it("one record each: the last one done, nothing is left; one put on another day by hand is still left", async () => {
    expect(await said(open(daily(21)))).toEqual([]);
    const weekly = (date: string) =>
      task("Informe", date, { serie: "s2", repite: "FREQ=WEEKLY;BYDAY=MO" });
    // Monday the 19th's, put on Sunday the 18th.
    const o = open({
      "tareas/1.md": weekly("2026-10-12"),
      "tareas/2.md": weekly("2026-10-18"),
      "tareas/3.md": weekly("2026-10-26"),
    });
    expect(await said(o)).toEqual([["Informe", "2026-10-18", null]]);
  });

  it("one record each: one that ends after some times stays with its last undone, and a gap before it is still a time dealt with", async () => {
    const five = (...gone: number[]) =>
      Object.fromEntries(
        [10, 11, 12, 13, 14]
          .filter((d) => !gone.includes(d))
          .map((d) => [
            `tareas/c${d}.md`,
            task("Cura", `2026-10-${d}`, { serie: "s3", repite: "FREQ=DAILY;COUNT=5" }),
          ]),
      );
    expect(await said(open(five()))).toEqual([["Cura", "2026-10-14", null]]);
    // The 14th's, put on the 25th: the 13th's is not brought up.
    const o = open({
      ...five(14),
      "tareas/c14.md": task("Cura", "2026-10-25", { serie: "s3", repite: "FREQ=DAILY;COUNT=5" }),
    });
    expect(await said(o)).toEqual([]);
  });

  it("one record each: each month on the 31st, a short month's stays until the next one", async () => {
    const o = open(
      Object.fromEntries(
        ["2026-01-31", "2026-02-28", "2026-03-31"].map((d) => [
          `tareas/${d}.md`,
          task("Recibo", d, { serie: "s4", repite: "FREQ=MONTHLY" }),
        ]),
      ),
    );
    for (const [on, day] of [
      ["2026-03-01", "2026-02-28"],
      ["2026-03-30", "2026-02-28"],
      ["2026-04-01", "2026-03-31"],
    ] as const)
      expect((await o.today({ now: Date.parse(`${on}T10:00Z`) })).left.items).toMatchObject([
        { day },
      ]);
  });

  it("D-116 · one record each: on the second and the fourth Tuesday, the last one that passed", async () => {
    const o = open(
      Object.fromEntries(
        ["2026-10-13", "2026-10-27", "2026-11-10"].map((d) => [
          `tareas/${d}.md`,
          task("Riego", d, { serie: "s5", repite: "FREQ=MONTHLY;BYDAY=2TU,4TU" }),
        ]),
      ),
    );
    for (const [on, day] of [
      ["2026-10-20", "2026-10-13"],
      ["2026-11-01", "2026-10-27"],
    ] as const)
      expect((await o.today({ now: Date.parse(`${on}T10:00Z`) })).left.items).toMatchObject([
        { day },
      ]);
  });

  it("in one record, in a calendar that keeps no days taken out: not listed, as none of its days can be ticked alone", async () => {
    const { exdates: _, ...mapping } = HABITOS.mapping;
    const o = open(ONE, { ...HABITOS, mapping });
    expect(await said(o)).toEqual([]);
    const id = (await o.today()).items[0]?.id;
    const ask = { id, day: "2026-10-21", time: "2026-10-21", to: "done" };
    expect(await o.change(ask)).toEqual({ error: "changed" });
    // Today's, for the same reason, is shown with no box (task 325).
    expect((await o.today()).items).toMatchObject([{ task: true, doneField: null }]);
  });

  it("in one record: today's is ticked alone, by the time the list says, and the others stay (task 325)", async () => {
    const o = open(ONE);
    const [x] = (await o.today()).items;
    expect(x).toMatchObject({ time: "2026-10-22", day: "2026-10-22", done: false });
    const ask = { id: x?.id, day: x?.day, time: x?.time, to: "done" };
    const before = await daysOf(o, x?.title ?? "");
    expect(await o.change(ask)).toHaveProperty("undo");
    expect(await daysOf(o, x?.title ?? "")).toEqual(
      before.map((d) => (d === "10-22" ? "10-22 ✓" : d)).sort(),
    );
    expect((await o.today()).items).toMatchObject([{ title: x?.title, done: true, time: null }]);
    // Sent twice, it is ticked once.
    expect(await o.change(ask)).toEqual({ error: "changed" });
  });

  it("each one left says the box a tick writes, for one made with no connection (task 325)", async () => {
    const o = open({ "tareas/a.md": task("Pagar el seguro", "2026-10-19") });
    const [x] = (await o.today()).left.items;
    const box = Object.values(o.store.schema().types)
      .find((t) => t.name === "Tareas")
      ?.fields.find((f) => f.name === "Hecha");
    expect(x?.doneField).toBe(box?.id);
  });

  it("in one record: a day that ended long ago or comes every few years is found too, and none before its first", async () => {
    const rule = (date: string, repite: string) => ({
      "habitos/a.md": task("Rara", date, { repite }),
    });
    expect(await said(open(rule("2020-01-10", "FREQ=DAILY;COUNT=3")))).toEqual([
      ["Rara", "2020-01-12", null],
    ]);
    expect(await said(open(rule("2016-11-01", "FREQ=YEARLY;INTERVAL=3")))).toEqual([
      ["Rara", "2025-11-01", null],
    ]);
    expect(await said(open(rule("2026-10-22", "FREQ=DAILY")))).toEqual([]);
  });
});

/** 6,000 records: a year of a daily task, events, tasks done and a few left. */
function year(store: UserStore) {
  const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString().slice(0, 10);
  const notes: Record<string, string> = {};
  for (let i = 0; i < 6000; i++)
    notes[`tareas/v${i}.md`] =
      i % 3 === 0
        ? note({ title: `Reunión ${i}`, date: day(i % 700), startTime: "10:00", endTime: "11:00" })
        : i % 15 === 1
          ? task("Pastilla", day(i / 15), { serie: "s1", repite: "FREQ=DAILY" })
          : task(`Cosa ${i}`, day(i % 700), { completed: i % 7 !== 0, startTime: "09:00" });
  seed(store, [{ key: "tareas", name: "Tareas", folder: "tareas/", calendar: TAREAS }], notes);
}

it("with 6,000 records what was left adds little to «Hoy» (A-15)", {
  ...TIMED,
  timeout: 120_000,
}, async () => {
  const store = openUserStore(":memory:");
  year(store);
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  const ask = () => todayOf(store, cal, { tz: TZ, now: NOW, device: "movil" });
  expect((await ask()).left.total).toBeGreaterThan(400);
  const t0 = cpu();
  for (let i = 0; i < 5; i++) await ask();
  under((cpu() - t0) / 5, 100, "cpu");
});
