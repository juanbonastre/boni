// The tasks that are in no calendar, in «Hoy» and in what was left undone (tasksOutside.ts, D-167): of any collection with a
// day and a done box, whatever its name, and none of them in the calendar.
import type { Roles } from "@boni/entities";
import { openUserStore } from "@boni/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { undoHand } from "./audit.ts";
import {
  addCalendar,
  calendarDefs,
  removeCalendar,
  StoreCalendar,
  saveCalendarDefs,
} from "./calendarStore.ts";
import { changeLeft } from "./leftUndone.ts";
import { calendarDef, seed, type TypeSpec } from "./seed.test-util.ts";
import { leftOf, todayOf } from "./today.ts";

const TZ = "Europe/Madrid";
/** 08:00 in Madrid on Thursday 22 October 2026. */
const NOW = Date.UTC(2026, 9, 22, 6);
const BY = { actor: "user", device: "movil" } as const;

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

const note = (v: Record<string, string | boolean>) =>
  `---\n${Object.entries(v)
    .map(([k, x]) => `${k}: ${typeof x === "string" ? JSON.stringify(x) : x}`)
    .join("\n")}\n---\n`;

/** Invented: what to water, which is no calendar, beside an agenda that is one. */
const PLANTAS: TypeSpec = {
  key: "plantas",
  name: "Plantas",
  folder: "plantas/",
  fields: { cuando: "date", hora: "time", regada: "checkbox" },
};
const PLANTAS_ROLES: Roles = { date: "f_cuando", time: "f_hora", done: "f_regada" };
const AGENDA: TypeSpec = {
  key: "agenda",
  name: "Agenda",
  folder: "agenda/",
  calendar: calendarDef("agenda", "Agenda", "agenda"),
};

function open(
  notes: Record<string, string>,
  roles: Record<string, Roles> = { t_plantas: PLANTAS_ROLES },
  specs: TypeSpec[] = [PLANTAS, AGENDA],
) {
  const store = openUserStore(":memory:");
  seed(store, specs, notes);
  for (const [type, r] of Object.entries(roles))
    store.applySchema({ op: "set_roles", type, roles: r }, BY);
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  const at = { tz: TZ, now: NOW, device: "movil" };
  return {
    store,
    cal,
    today: (calendar: StoreCalendar | null = cal) => todayOf(store, calendar, at),
    change: (body: unknown) => changeLeft(store, cal, body, at),
    undo: (r: object) => undoHand(store, "movil", { seqs: "undo" in r ? r.undo : [] }),
    titles: async () => {
      const r = await todayOf(store, cal, at);
      return [r.items.map((x) => x.title), r.left.items.map((x) => x.title)];
    },
    inCalendar: async () => (await cal.snapshot()).rows.length,
  };
}
const idOf = (o: ReturnType<typeof open>, type: string, n = 0) =>
  o.store.entities(type)[n]?.id ?? "";

const NOTES = {
  "plantas/a.md": note({ title: "Helecho", cuando: "2026-10-22", regada: false }),
  // Nobody touched its box: all is something to do there (D-140).
  "plantas/b.md": note({ title: "Ficus", cuando: "2026-10-22", hora: "18:30" }),
  "plantas/c.md": note({ title: "Cactus", cuando: "2026-10-20", regada: false }),
  "plantas/d.md": note({ title: "Regada ayer", cuando: "2026-10-21", regada: true }),
  "plantas/e.md": note({ title: "Mañana", cuando: "2026-10-23", regada: false }),
  "plantas/f.md": note({ title: "Sin día", regada: false }),
};

describe("D-167 · «Hoy» has the tasks of today and the overdue ones that are in no calendar", () => {
  it("of any collection with a day and a box, whatever its name, with or without a calendar in the account; the calendar has none of them", async () => {
    const o = open(NOTES);
    const r = await o.today();
    expect(r.items).toEqual([
      expect.objectContaining({ title: "Helecho", collection: "Plantas", type: "t_plantas" }),
      expect.objectContaining({ title: "Ficus", start: "18:30", task: true, done: false }),
    ]);
    expect(r.items.map((x) => x.doneField)).toEqual(["f_regada", "f_regada"]);
    expect(r.left).toMatchObject({
      total: 1,
      items: [{ title: "Cactus", day: "2026-10-20", moves: true, doneField: "f_regada" }],
    });
    // The same with no calendar at all, and in the notice of each day.
    expect(await o.today(null)).toEqual(r);
    expect(await leftOf(o.store, null, { tz: TZ, now: NOW })).toEqual(r.left);
    expect(await o.inCalendar()).toBe(0);
    // Added to the calendar, each is there once.
    expect(addCalendar(o.store, "t_plantas")).not.toBeNull();
    expect((await o.today()).items.map((x) => x.title)).toEqual(["Helecho", "Ficus"]);
    expect((await o.today()).left.total).toBe(1);
    expect(await o.inCalendar()).toBe(6);
  });

  it("no event, and nothing of a collection without a box or a day of its own", async () => {
    const visit = { cuando: "2026-10-22", hora: "10:00", fin: "11:00" };
    const visitas: TypeSpec = {
      key: "visitas",
      name: "Visitas",
      folder: "visitas/",
      fields: { cuando: "date", hora: "time", fin: "time", hecha: "checkbox" },
    };
    const notes = {
      "visitas/a.md": note({ title: "Cita", ...visit }),
      "visitas/b.md": note({ title: "Llevar los papeles", ...visit, hecha: false }),
      "plantas/a.md": NOTES["plantas/a.md"],
    };
    // It keeps events too: only one whose box holds a value is a task (D-140).
    const dated: Roles = { date: "f_cuando", time: "f_hora", endTime: "f_fin" };
    const both = { t_visitas: { ...dated, done: "f_hecha" } };
    expect(await open(notes, both, [visitas, PLANTAS]).titles()).toEqual([
      ["Llevar los papeles"],
      [],
    ]);
    for (const roles of [dated, { done: "f_hecha" }])
      expect(await open(notes, { t_visitas: roles }, [visitas, PLANTAS]).titles()).toEqual([
        [],
        [],
      ]);
  });

  it("what changes shows at once: a day, a name, one deleted and back, a box or a day taken away", async () => {
    const o = open(NOTES);
    const [helecho, ficus] = [idOf(o, "t_plantas", 0), idOf(o, "t_plantas", 1)];
    const write = (id: string, field: string, value: string) => {
      const l = o.store.get(id)?.labels.title ?? Object.values(o.store.get(id)?.labels ?? {})[0];
      o.store.update(id, { [field]: { value, label: l as never } }, BY);
    };
    expect(await o.titles()).toEqual([["Helecho", "Ficus"], ["Cactus"]]);
    write(helecho, "f_cuando", "2026-10-19");
    expect(await o.titles()).toEqual([["Ficus"], ["Cactus", "Helecho"]]);
    o.store.remove(ficus, BY);
    expect(await o.titles()).toEqual([[], ["Cactus", "Helecho"]]);
    o.store.restore(ficus, BY);
    expect(await o.titles()).toEqual([["Ficus"], ["Cactus", "Helecho"]]);
    o.store.applySchema({ op: "set_roles", type: "t_plantas", roles: { done: null } }, BY);
    expect(await o.titles()).toEqual([[], []]);
  });

  it("A-15 · a change elsewhere, or in one of them, does not read them all again", async () => {
    const o = open({ ...NOTES, "agenda/a.md": note({ title: "Cita", date: "2026-10-22" }) });
    await o.today();
    const all = vi.spyOn(o.store, "entities");
    o.store.remove(idOf(o, "t_agenda"), BY);
    o.store.remove(idOf(o, "t_plantas"), BY);
    all.mockClear();
    expect(await o.titles()).toEqual([["Ficus"], ["Cactus"]]);
    expect(all).not.toHaveBeenCalled();
  });

  it("one that a calendar leaves out, by the field it goes by, is here", async () => {
    const calendar = calendarDef("agenda", "Agenda", "agenda");
    const agenda = { ...AGENDA, fields: { area: "text" as const } };
    const o = open(
      {
        "agenda/a.md": note({
          title: "De casa",
          date: "2026-10-22",
          completed: false,
          area: "casa",
        }),
        "agenda/b.md": note({
          title: "Del huerto",
          date: "2026-10-22",
          completed: false,
          area: "huerto",
        }),
      },
      { t_agenda: { date: "f_date", done: "f_completed" } },
      [agenda],
    );
    const where = { field: "f_area", value: "casa" };
    saveCalendarDefs(o.store, [{ type: "t_agenda", raw: calendar, where }]);
    expect(await o.inCalendar()).toBe(1);
    expect((await o.titles())[0]?.sort()).toEqual(["De casa", "Del huerto"]);
  });

  it("with more than fit, says how many there are in all", async () => {
    const many = Array.from({ length: 80 }, (_, n) => [
      `plantas/n${n}.md`,
      note({ title: `Planta ${n}`, cuando: n % 2 ? "2026-10-22" : "2026-10-20", regada: false }),
    ]);
    const r = await open(Object.fromEntries(many)).today();
    expect([r.items.length, r.total]).toEqual([30, 40]);
    expect([r.left.items.length, r.left.total]).toEqual([30, 40]);
  });
});

/** An agenda whose events repeat in one record, with the days taken out of it. */
const { columns, mapping, ...REST } = calendarDef("agenda", "Agenda", "agenda");
const { series: _, ...WITHOUT } = mapping;
const REPEATS = {
  ...REST,
  columns: [
    ...columns,
    { id: "repite", name: "Repite", type: "text" },
    { id: "sin", name: "Días sin", type: "dates" },
  ],
  mapping: { ...WITHOUT, recurrence: "repite", exdates: "sin" },
};

describe("D-167 · one of them ticked or put on today", () => {
  it("changes only that in its record, with «Deshacer»; one that changed meanwhile is not touched", async () => {
    const o = open({
      ...NOTES,
      "plantas/c.md": note({ title: "Cactus", cuando: "2026-10-20", hora: "09:00", regada: false }),
    });
    const x = (await o.today()).left.items[0];
    const values = () => o.store.get(x?.id ?? "")?.entity.values;
    const before = values();
    const ask = { id: x?.id, day: x?.day, time: null };
    const moved = await o.change({ ...ask, to: "today" });
    expect(values()).toEqual({ ...before, f_cuando: "2026-10-22" });
    expect((await o.today()).items).toContainEqual(
      expect.objectContaining({ title: "Cactus", start: "09:00" }),
    );
    expect(await o.change({ ...ask, to: "done" })).toEqual({ error: "changed" });
    expect(o.undo(moved)).toBeGreaterThan(0);
    expect(values()).toEqual(before);
    const done = await o.change({ ...ask, to: "done" });
    expect(values()).toEqual({ ...before, f_regada: true });
    expect((await o.titles())[1]).toEqual([]);
    expect(o.undo(done)).toBeGreaterThan(0);
    expect((await o.titles())[1]).toEqual(["Cactus"]);
  });

  it("of a calendar taken away, one that repeats in one record: only that day of it", async () => {
    const o = open(
      {
        "agenda/a.md": note({
          title: "Pastilla",
          date: "2026-10-18",
          completed: false,
          repite: "FREQ=DAILY;UNTIL=2026-10-25",
          notas: "Con agua",
        }),
      },
      { t_agenda: { date: "f_date", done: "f_completed" } },
      [{ ...AGENDA, calendar: REPEATS }],
    );
    const said = await o.today();
    expect(said.items).toMatchObject([{ title: "Pastilla", time: "2026-10-22" }]);
    expect(said.left.items).toMatchObject([{ day: "2026-10-21", time: "2026-10-21" }]);
    expect(removeCalendar(o.store, calendarDefs(o.store)[0]?.def.id as string)).toBe(true);
    expect(await o.inCalendar()).toBe(0);
    expect(await o.today()).toEqual(said);
    const [x] = said.left.items;
    const done = await o.change({ id: x?.id, day: x?.day, time: x?.time, to: "done" });
    expect((await o.titles())[1]).toEqual([]);
    expect(o.store.entities("t_agenda").map((e) => e.values)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ f_date: "2026-10-18", f_completed: false }),
        expect.objectContaining({ f_date: "2026-10-21", f_completed: true, f_notas: "Con agua" }),
      ]),
    );
    expect(o.undo(done)).toBeGreaterThan(0);
    expect(o.store.entities("t_agenda")).toHaveLength(1);
    expect(await o.today()).toEqual(said);
  });

  it("of a collection inside a calendar's that does not show it, one that repeats goes as that calendar says", async () => {
    const pastilla = { title: "Pastilla", date: "2026-10-18", repite: "FREQ=DAILY" };
    const specs: TypeSpec[] = [
      { ...AGENDA, calendar: REPEATS },
      { key: "tarea", name: "Tarea", folder: "agenda/tareas/", parent: "agenda", fields: {} },
    ];
    const roles = { t_agenda: { date: "f_date" }, t_tarea: { done: "f_completed" } };
    const o = open({ "agenda/tareas/a.md": note({ ...pastilla, completed: false }) }, roles, specs);
    expect(await o.inCalendar()).toBe(0);
    const { items, left } = await o.today();
    expect(items).toMatchObject([{ title: "Pastilla", time: "2026-10-22" }]);
    expect(left.items).toMatchObject([{ day: "2026-10-21", time: "2026-10-21" }]);
    const [x] = left.items;
    await o.change({ id: x?.id, day: x?.day, time: x?.time, to: "done" });
    expect(await o.titles()).toEqual([["Pastilla"], []]);
    // The one that repeats is still to do.
    expect(o.store.get(x?.id ?? "")?.entity.values.f_completed).toBe(false);
  });
});
