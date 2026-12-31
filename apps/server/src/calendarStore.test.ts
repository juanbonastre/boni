import { leaf, rec } from "@boni/agent";
import {
  type Column,
  daysFromCivil,
  fromLocal,
  type PropValue,
  type Row,
  type RowChange,
} from "@boni/calendar";
import { type FieldDef, label, type SchemaOp, type TypeDef } from "@boni/entities";
import { exportZip, importExport, readZip } from "@boni/export";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runAction } from "./actions.ts";
import { type CalendarEdit, editCalendar } from "./calendarEdit.ts";
import {
  addCalendar,
  BY_ROLES,
  byRoles,
  calendarCandidates,
  calendarDefs,
  StoreCalendar,
  saveCalendarDefs,
  setSplit,
  storedCalendarDefs,
  taskDoneField,
  windowsOf,
  zoneField,
} from "./calendarStore.ts";
import { acceptEdits } from "./proposalEdits.ts";
import { calendarDef, seed, type TypeSpec } from "./seed.test-util.ts";
import { applySplit, splitPlan, undoSplit } from "./split.ts";
import { typesShown } from "./typeList.ts";

/** Invented notes (never real ones): one calendar and its definition, as `_system/colecciones/` had it. */
const RAW = {
  id: "docencia",
  name: "Docencia",
  folder: "agenda/docencia",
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
const CLASS = "agenda/docencia/2026-10-22 Clase de ejemplo.md";
const NOTES: Record<string, string> = {
  [CLASS]:
    '---\ntitle: "Clase de ejemplo"\ndate: "2026-10-22"\nstartTime: "10:00"\nendTime: "11:30"\ncompleted: false\nproject: "[[curso-ejemplo]]"\n---\nPreparar el tema 3.\n',
  "agenda/docencia/2026-10-23 Tutoría.md":
    '---\ntitle: "Tutoría"\ndate: "2026-10-23"\ncompleted: false\n---\n',
  "proyectos/curso-ejemplo.md": "---\ntype: project\nstatus: activo\n---\n",
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});
/** Each calendar gives its new rows its area (`newNote.properties`). */
const areaOf = (area: string) => ({
  name: "{title}",
  body: "",
  properties: { area: `[[${area}]]` },
});
/** With `planes`: a second calendar, to move events between them. */
const PLANES = { ...RAW, id: "planes", name: "Planes", folder: "agenda/planes" };
const PROJECT = { project: { type: "relation" as const, to: "proyecto" } };
function env(two = false): { store: UserStore; cal: StoreCalendar } {
  const types: TypeSpec[] = [
    { key: "proyecto", name: "Proyecto", folder: "proyectos/" },
    ...(two
      ? [
          { key: "area", name: "Área", folder: "areas/" },
          {
            key: "docencia",
            name: "Docencia",
            folder: "agenda/docencia/",
            fields: PROJECT,
            calendar: { ...RAW, newNote: areaOf("docencia") },
          },
          {
            key: "planes",
            name: "Planes",
            folder: "agenda/planes/",
            calendar: { ...PLANES, newNote: areaOf("planes") },
          },
        ]
      : [
          {
            key: "docencia",
            name: "Docencia",
            folder: "agenda/docencia/",
            fields: PROJECT,
            calendar: RAW,
          },
        ]),
  ];
  const notes: Record<string, string> = two
    ? {
        ...NOTES,
        "agenda/planes/2026-10-25 Cena.md": '---\ntitle: "Cena"\ndate: "2026-10-25"\n---\n',
        "areas/docencia.md": "---\ntype: area\n---\n# Docencia\n",
        "areas/planes.md": "---\ntype: area\n---\n# Planes\n",
      }
    : NOTES;
  const store = openUserStore(":memory:");
  seeded.set(store, seed(store, types, notes));
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  return { store, cal };
}
const rowOf = async (cal: StoreCalendar, id: string) =>
  (await cal.snapshot()).rows.find((r) => r.id === id) as Row;
/** The record an invented note became (rows are known by the record's id). */
const seeded = new WeakMap<UserStore, Map<string, string>>();
const idAt = (store: UserStore, path: string) => seeded.get(store)?.get(path) as string;

/** An agenda split by its area (a relation) or its kind (a list), as the owner's is: invented areas and entries. */
function agendaEnv(): {
  store: UserStore;
  cal: StoreCalendar;
  area: string;
  tipo: string;
  type: string;
} {
  const store = openUserStore(":memory:");
  const types: TypeSpec[] = [
    { key: "area", name: "Área", folder: "areas/" },
    {
      key: "agenda",
      name: "Agenda",
      folder: "agenda/",
      fields: {
        area: { type: "relation", to: "area" },
        tipo: { type: "select", options: ["clase", "reunión"] },
      },
      calendar: { ...RAW, id: "agenda", name: "Agenda", folder: "agenda" },
    },
  ];
  seed(store, types, {
    "areas/docencia.md": "---\ntype: area\n---\n# Docencia\n",
    "areas/gestiones.md": "---\ntype: area\n---\n# Gestiones\n",
    "agenda/2026-10-22 Clase.md":
      '---\ntitle: "Clase"\ndate: "2026-10-22"\narea: "[[docencia]]"\ntipo: clase\n---\n',
    "agenda/2026-10-23 Reunión.md":
      '---\ntitle: "Reunión"\ndate: "2026-10-23"\narea: "[[gestiones]]"\ntipo: reunión\n---\n',
    "agenda/2026-10-24 Suelto.md": '---\ntitle: "Suelto"\ndate: "2026-10-24"\n---\n',
  });
  const type = Object.values(store.schema().types).find((t) => t.key === "agenda")?.id as string;
  const fields = store.schema().types[type]?.fields ?? [];
  const area = fields.find((f) => f.name === "area")?.id as string;
  const tipo = fields.find((f) => f.name === "tipo")?.id as string;
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  return { store, cal, area, tipo, type };
}

/** A proposal to make a record, waiting in the inbox. */
function propose(store: UserStore, id: string, type: string, values: Record<string, string>) {
  const run = `r-${id}`;
  store.journal.startRun({
    id: run,
    turn: null,
    origin: "background",
    device: null,
    started: 1,
  });
  store.journal.addProposal({
    id,
    run,
    tool: "entities.create",
    args: { values: {}, origins: [] },
    view: {
      tool: "entities.create",
      title: "Crear",
      rows: [
        { arg: "type", role: "type", value: type, detail: type },
        ...Object.entries(values).map(([k, value]) => ({ arg: `values.${k}`, value })),
      ],
    },
    sources: ["mail:ejemplo@example.edu"],
    created: 2,
  });
}

describe("the calendar asks often and reads little (A-15, task 35)", () => {
  it("reads a split definition's records once per change of the store, not on every poll or request", async () => {
    const { store, cal, area, type } = agendaEnv();
    expect(await cal.setSplit("agenda", area)).toBe("ok");
    const list = vi.spyOn(store, "list");
    const poll = () => (cal as unknown as { poll(): void }).poll();
    calendarDefs(store);
    const before = list.mock.calls.length;
    // Every second and on every request of the apps: from memory.
    for (let i = 0; i < 5; i++) {
      poll();
      calendarDefs(store);
      await cal.snapshot();
      cal.changes(0);
    }
    expect(list.mock.calls.length).toBe(before);
    // A change (a colour kept in the definition): read again, once.
    const docencia = calendarDefs(store).find((p) => p.def.name === "Docencia")?.def.id as string;
    expect(await cal.setColor(docencia, "#123456")).toBe(true);
    const after = list.mock.calls.length;
    expect(after).toBeGreaterThan(before);
    for (let i = 0; i < 5; i++) poll();
    expect(list.mock.calls.length).toBe(after);
    expect(calendarDefs(store).find((p) => p.def.id === docencia)?.def.color).toBe("#123456");
    // A write elsewhere in Boni (a note of another collection) leaves them as they were; one to the Agenda reads them.
    const u = label("user", "personal", []);
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: "t_otra",
          key: "otra",
          name: "Otra",
          fields: [{ id: "f_t", key: "t", name: "Título", type: "text", label: u }],
          titleField: "f_t",
          sensitivity: "personal",
          schemaVersion: 1,
          label: u,
        },
      },
      { actor: "user" },
    );
    calendarDefs(store);
    const schemaRead = list.mock.calls.length;
    store.create("t_otra", { f_t: { value: "Algo", label: u } }, { actor: "user" });
    poll();
    calendarDefs(store);
    expect(list.mock.calls.length).toBe(schemaRead);
    // An edit of the Agenda that keeps every record's split value among the others' (a title, a time) leaves them
    // too (task 43: each one read the 2,805 records again, half a second on the NAS); a value new to the branch, or
    // the last record of one gone, reads them again, and so does a change in the areas (a name).
    const byTitle = (t: string) =>
      store.list(type).find((x) => x.entity.values[titleField] === t)?.entity.id as string;
    const titleField = store.schema().types[type]?.titleField as string;
    const clase = byTitle("Clase");
    const suelto = byTitle("Suelto");
    const docenciaId = store.list(
      store.schema().types[type]?.fields.find((f) => f.id === area)?.relation?.target as string,
    )[0]?.entity.id as string;
    const reads = () => list.mock.calls.length;
    const at = reads();
    store.update(clase, { [titleField]: { value: "Clase cambiada", label: u } }, { actor: "user" });
    poll();
    calendarDefs(store);
    expect(reads()).toBe(at);
    expect(calendarDefs(store).map((p) => p.def.name)).toContain("Sin area");
    store.update(suelto, { [area]: { value: docenciaId, label: u } }, { actor: "user" });
    expect(calendarDefs(store).map((p) => p.def.name)).not.toContain("Sin area");
    expect(reads()).toBeGreaterThan(at);
    // A value nobody else has, of a record whose own others keep: its calendar comes back.
    store.update(suelto, { [area]: { value: null, label: u } }, { actor: "user" });
    expect(calendarDefs(store).map((p) => p.def.name)).toContain("Sin area");
    const again = reads();
    store.update(
      docenciaId,
      {
        [store.schema().types[store.get(docenciaId)?.entity.type as string]?.titleField as string]:
          { value: "Docencia y más", label: u },
      },
      { actor: "user" },
    );
    expect(calendarDefs(store).map((p) => p.def.name)).toContain("Docencia y más");
    expect(reads()).toBeGreaterThan(again);
    list.mockRestore();
  });
});

describe("a definition split by a field (D-24)", () => {
  it("one calendar per value, «Sin …» while some record holds nothing, colours kept by value; whole again", async () => {
    const { store, cal, area, tipo } = agendaEnv();
    const whole = calendarDefs(store);
    expect(whole.map((p) => p.def.id)).toEqual(["agenda"]);
    expect(whole[0]?.def.split).toMatchObject({ field: null });
    expect(whole[0]?.def.split?.choices.map((c) => c.name).sort()).toEqual(["area", "tipo"]);
    expect(setSplit(store, "agenda", "f_nope")).toBe("bad-field");
    expect(setSplit(store, "nope", area)).toBe("no-such-calendar");
    expect(await cal.setSplit("agenda", area)).toBe("ok");
    const byArea = calendarDefs(store);
    // The areas come in the store's order (not fixed between runs): by name, never by position.
    const byName = (name: string) => byArea.find((p) => p.def.name === name);
    expect(byArea.map((p) => p.def.name).sort()).toEqual(["Docencia", "Gestiones", "Sin area"]);
    expect(byArea.at(-1)?.def.name).toBe("Sin area");
    expect(byArea.map((p) => p.group?.id)).toEqual(["agenda", "agenda", "agenda"]);
    expect(byArea.map((p) => p.where?.orEmpty ?? false)).toEqual([false, false, true]);
    expect(new Set(byArea.map((p) => p.def.color)).size).toBe(3);
    // Each calendar carries the node above it and its own split (none yet; the field above is no choice).
    expect(byName("Docencia")?.group).toMatchObject({ id: "agenda", field: area });
    expect(byName("Docencia")?.path?.map((n) => n.name)).toEqual(["Agenda"]);
    expect(byName("Docencia")?.def.split).toMatchObject({ field: null });
    expect(byName("Docencia")?.def.split?.choices.map((c) => c.name)).toEqual(["tipo"]);
    // The kept definition is one; what the apps read is three.
    expect(storedCalendarDefs(store)).toHaveLength(1);
    // Each calendar shows its own entries; the one without an area goes to «Sin area».
    const snap = await cal.snapshot();
    const rowsOf = (id: string) =>
      snap.rows.filter((r) => r.collectionId === id).map((r) => r.values.title);
    const [docencia, gestiones, sin] = ["Docencia", "Gestiones", "Sin area"].map(
      (n) => byName(n)?.def.id,
    );
    expect(rowsOf(docencia as string)).toEqual(["Clase"]);
    expect(rowsOf(gestiones as string)).toEqual(["Reunión"]);
    expect(rowsOf(sin as string)).toEqual(["Suelto"]);
    expect(snap.views.find((v) => v.id === docencia)?.group).toMatchObject({
      id: "agenda",
      name: "Agenda",
      fieldName: "area",
    });
    // A colour kept for a value, by the member's id.
    expect(await cal.setColor(docencia as string, "#123456")).toBe(true);
    expect(calendarDefs(store).find((p) => p.def.id === docencia)?.def.color).toBe("#123456");
    const docenciaValue = byName("Docencia")?.where?.value ?? "";
    expect(storedCalendarDefs(store)[0]?.raw.colors).toEqual({ [docenciaValue]: "#123456" });
    // By a list instead: its options, in order, and the record without one under «Sin tipo».
    expect(await cal.setSplit("agenda", tipo)).toBe("ok");
    expect(calendarDefs(store).map((p) => p.def.name)).toEqual(["clase", "reunión", "Sin tipo"]);
    // Whole again: one calendar, every entry in it; the colours kept wait in the definition.
    expect(await cal.setSplit("agenda", null)).toBe("ok");
    expect(calendarDefs(store).map((p) => p.def.id)).toEqual(["agenda"]);
    expect((await cal.snapshot()).rows.filter((r) => r.collectionId === "agenda")).toHaveLength(3);
    // Taking the split definition away takes every calendar it made.
    expect(await cal.setSplit("agenda", area)).toBe("ok");
    expect(await cal.removeCalendar("agenda")).toBe(true);
    expect(calendarDefs(store)).toEqual([]);
  });

  it("a proposal with no value has its «Sin …» while it waits, and so shows in the calendar (task 218)", async () => {
    const { store, cal, area, type } = agendaEnv();
    const suelto = store.list(type).find((x) => JSON.stringify(x.entity).includes("Suelto"));
    store.remove(suelto?.entity.id as string, { actor: "user" });
    expect(await cal.setSplit("agenda", area)).toBe("ok");
    const names = () => calendarDefs(store).map((p) => p.def.name);
    expect(names()).not.toContain("Sin area");
    propose(store, "p1", "agenda", { title: "Tutoría propuesta", date: "2026-10-28" });
    expect(names()).toContain("Sin area");
    const sin = calendarDefs(store).find((p) => p.def.name === "Sin area")?.def.id;
    expect(await rowOf(cal, "ghost:p1")).toMatchObject({ collectionId: sin });
    // Decided, it goes with what it was for.
    store.journal.setProposal("p1", "rejected", 5);
    expect(names()).not.toContain("Sin area");
  });

  it("a link its collection gives new rows is the list's option of that name, never a new one (task 218)", async () => {
    const store = openUserStore(":memory:");
    const calendar = {
      ...RAW,
      id: "agenda",
      name: "Agenda",
      folder: "agenda",
      newNote: { name: "{title}", properties: { area: "[[agenda]]" } },
    };
    const fields = { area: { type: "select" as const, options: ["Docencia", "Gestiones"] } };
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", fields, calendar }], {
      "agenda/a.md": '---\ntitle: "Clase"\ndate: "2026-10-22"\narea: Docencia\n---\n',
    });
    const type = Object.values(store.schema().types).find((t) => t.key === "agenda");
    const area = type?.fields.find((f) => f.name === "area")?.id as string;
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    expect(await cal.setSplit("agenda", area)).toBe("ok");
    const names = () => calendarDefs(store).map((p) => p.def.name);
    const docencia = calendarDefs(store).find((p) => p.def.name === "Docencia")?.def.id as string;
    const row = {
      id: "2026-10-24 Nuevo",
      collectionId: docencia,
      body: "",
      created: 1,
      updated: 1,
    };
    const { version } = await cal.snapshot();
    const values = { title: "Nuevo", date: "2026-10-24" };
    const r = await cal.apply(version, [{ op: "upsert", row: { ...row, values } }], "a", "a");
    expect(r.ok).toBe(true);
    expect(names()).toEqual(["Docencia", "Gestiones"]);
    // One an older server left in the list names no calendar while nothing holds it.
    const label1 = label("user", "personal", []);
    const old = [{ id: "o_link", name: "[[agenda]]", label: label1 }];
    const now = store.schema().types[type?.id as string]?.fields.find((f) => f.id === area);
    store.applySchema(
      {
        op: "set_options",
        type: type?.id as string,
        field: area,
        options: [...(now?.options ?? []), ...old],
      },
      { actor: "user" },
    );
    expect(names()).toEqual(["Docencia", "Gestiones"]);
  });

  it("a value split again: its own values below it, colours by the path, whole again from any node", async () => {
    const { store, cal, area, tipo } = agendaEnv();
    expect(await cal.setSplit("agenda", area)).toBe("ok");
    const docencia = calendarDefs(store).find((p) => p.def.name === "Docencia");
    const docenciaId = docencia?.def.id as string;
    expect(setSplit(store, docenciaId, area)).toBe("bad-field");
    expect(await cal.setSplit(docenciaId, tipo)).toBe("ok");
    const read = calendarDefs(store);
    // Under Docencia, the kinds found among its records (Clase: clase); Gestiones and «Sin area» stay whole.
    expect(read.map((p) => p.def.name).sort()).toEqual(["Gestiones", "Sin area", "clase"]);
    const clase = read.find((p) => p.def.name === "clase");
    expect(clase?.def.id).toBe(`${docenciaId}--o-clase`);
    expect(clase?.path?.map((n) => n.name)).toEqual(["Agenda", "Docencia"]);
    expect(clase?.group).toMatchObject({ id: docenciaId, field: tipo });
    expect(clase?.where).toMatchObject({ field: area, also: [{ field: tipo }] });
    expect(clase?.def.split?.choices).toEqual([]);
    const snap = await cal.snapshot();
    expect(
      snap.rows.filter((r) => r.collectionId === clase?.def.id).map((r) => r.values.title),
    ).toEqual(["Clase"]);
    expect(snap.views.find((v) => v.id === clase?.def.id)?.path?.length).toBe(2);
    // Its colour is kept by the values' path.
    expect(await cal.setColor(clase?.def.id as string, "#abcdef")).toBe(true);
    const colors = storedCalendarDefs(store)[0]?.raw.colors as Record<string, string>;
    expect(Object.keys(colors)[0]).toMatch(/\/o_clase$/);
    // (By id: the relation's targets come in no fixed order, so the calendars by area do not either.)
    expect(calendarDefs(store).find((p) => p.def.id === clase?.def.id)?.def.color).toBe("#abcdef");
    // The node whole again by the group row's id (Docencia's), then the definition whole.
    expect(await cal.setSplit(docenciaId, null)).toBe("ok");
    expect(
      calendarDefs(store)
        .map((p) => p.def.name)
        .sort(),
    ).toEqual(["Docencia", "Gestiones", "Sin area"]);
    expect(await cal.setSplit("agenda", null)).toBe("ok");
    expect(calendarDefs(store).map((p) => p.def.id)).toEqual(["agenda"]);
  });

  it("«split»: calendars picked by hand over one field become one definition split by it, colours kept; undone whole", () => {
    const { store, area, type } = agendaEnv();
    // The areas by their title: the store's order is not fixed between runs.
    const areaTitle = store.schema().types.t_area?.titleField ?? "";
    const areaOf = (title: string) =>
      store.list("t_area").find((e) => e.entity.values[areaTitle] === title)?.entity.id as string;
    const member = (id: string, name: string, value: string, color: string) => ({
      type,
      raw: {
        ...RAW,
        id,
        name,
        folder: `agenda/${id}`,
        color,
        newNote: { name: "{title}", properties: { area: `[[${id}]]` } },
      },
      where: { field: area, value },
    });
    saveCalendarDefs(store, [
      member("docencia", "Docencia", areaOf("Docencia"), "#60a5fa"),
      member("gestiones", "Gestiones", areaOf("Gestiones"), "#4ade80"),
    ]);
    expect(
      calendarDefs(store)
        .map((p) => p.def.name)
        .sort(),
    ).toEqual(["Docencia", "Gestiones"]);
    expect(calendarCandidates(store)).toEqual([]);
    const plan = splitPlan(store);
    expect(plan).toMatchObject([
      {
        name: "Agenda",
        id: "agenda",
        fieldName: "area",
        members: [{ name: "Docencia" }, { name: "Gestiones" }],
      },
    ]);
    expect(applySplit(store, plan)).toBe(1);
    const kept = storedCalendarDefs(store);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      type,
      split: { field: area },
      raw: { id: "agenda", name: "Agenda" },
    });
    const keptRaw = (kept[0]?.raw ?? {}) as { newNote?: unknown };
    expect(keptRaw.newNote).toEqual({ name: "{title}" });
    // The same calendars as before, with their colours, plus «Sin area» for the entry that had none.
    const after = calendarDefs(store);
    expect(Object.fromEntries(after.map((p) => [p.def.name, p.def.color]))).toEqual({
      Docencia: "#60a5fa",
      Gestiones: "#4ade80",
      "Sin area": expect.any(String),
    });
    expect(splitPlan(store)).toEqual([]);
    expect(undoSplit(store)).toBe(2);
    expect(
      calendarDefs(store)
        .map((p) => p.def.id)
        .sort(),
    ).toEqual(["docencia", "gestiones"]);
    expect(undoSplit(store)).toBeNull();
  });
});

describe("the calendars Boni Calendar may add (D-23)", () => {
  it("a dated collection without a calendar is a candidate; added, it shows its rows; taken away, they stay", async () => {
    const { store, cal } = env();
    // «Viajes»: a date field playing `date`; «Proyecto» has no day; «Docencia» is a calendar already.
    seed(store, [{ key: "viaje", name: "Viajes", folder: "viajes/", fields: { salida: "date" } }], {
      "viajes/roma.md": '---\nsalida: "2026-11-20"\n---\n# Roma\n',
    });
    const viajes = Object.values(store.schema().types).find((t) => t.key === "viaje");
    const salida = viajes?.fields.find((f) => f.name === "salida");
    expect(calendarCandidates(store)).toEqual([]);
    store.applySchema(
      { op: "set_roles", type: viajes?.id as string, roles: { date: salida?.id as string } },
      { actor: "import" },
    );
    expect(calendarCandidates(store)).toMatchObject([
      { type: viajes?.id, name: "Viajes", count: 1 },
    ]);
    expect(addCalendar(store, "t_proyecto")).toBeNull();
    const added = await cal.addCalendar(viajes?.id as string);
    expect(added).toEqual({ id: "viajes" });
    expect(calendarCandidates(store)).toEqual([]);
    const def = calendarDefs(store).find((p) => p.def.id === "viajes")?.def;
    expect(def).toMatchObject({
      name: "Viajes",
      account: "Agenda",
      mapping: { title: expect.any(String), when: { kind: "split", date: "salida" } },
    });
    expect(def?.color).not.toBe(RAW.color);
    const snap = await cal.snapshot();
    expect(snap.views.some((v) => v.id === "viajes")).toBe(true);
    expect(
      snap.rows.filter((r) => r.collectionId === "viajes").map((r) => r.values.salida),
    ).toEqual(["2026-11-20"]);
    // A second one of the same name gets its own id; nothing is added twice.
    expect(addCalendar(store, viajes?.id as string)).toBeNull();
    expect(await cal.removeCalendar("viajes")).toBe(true);
    expect(await cal.removeCalendar("viajes")).toBe(false);
    expect(calendarCandidates(store)).toMatchObject([{ name: "Viajes" }]);
    expect(store.count(viajes?.id as string)).toBe(1);
    expect((await cal.snapshot()).views.some((v) => v.id === "viajes")).toBe(false);
  });

  it("one taken away comes back as it was: its colour, its name and its split (task 218)", async () => {
    const { store, cal, area, type } = agendaEnv();
    expect(await cal.setColor("agenda", "#123456")).toBe(true);
    expect(await cal.setSplit("agenda", area)).toBe("ok");
    const was = storedCalendarDefs(store);
    expect(await cal.removeCalendar("agenda")).toBe(true);
    expect(await cal.addCalendar(type)).toEqual({ id: "agenda" });
    expect(storedCalendarDefs(store)).toEqual(was);
    expect(await cal.addCalendar(type)).toBeNull();
    // In an account that goes by roles, one whose collection has no day would not show: it stays out.
    expect(await cal.removeCalendar("agenda")).toBe(true);
    store.setSetting(BY_ROLES, "1");
    expect(await cal.addCalendar(type)).toBeNull();
  });

  it("a collection with a date that is not its day yet is told apart, never offered (task 218)", async () => {
    const { store, cal } = env();
    const spec = { folder: "x/", fields: { entrega: "date" as const } };
    seed(store, [{ key: "tarea", name: "Tareas", ...spec }], {});
    const { candidates, undated } = await cal.candidates();
    expect(candidates).toEqual([]);
    expect(undated).toMatchObject([{ name: "Tareas", days: [{ name: "entrega" }] }]);
  });
});

describe("the calendar over Boni's collections", () => {
  it("serves the rows as the apps know them: the record's id, values by property", async () => {
    const { store, cal } = env();
    expect(calendarDefs(store).map((p) => p.def.id)).toEqual(["docencia"]);
    const snap = await cal.snapshot();
    expect(snap.collections.map((c) => c.id)).toEqual(["docencia"]);
    expect(snap.views[0]).toMatchObject({ id: "docencia", color: "#60a5fa" });
    const row = await rowOf(cal, idAt(store, CLASS));
    expect(row).toMatchObject({
      collectionId: "docencia",
      values: {
        title: "Clase de ejemplo",
        date: "2026-10-22",
        startTime: "10:00",
        endTime: "11:30",
        completed: false,
        project: "curso-ejemplo",
      },
      body: "Preparar el tema 3.\n",
    });
  });

  it("writes what a device changed, only that, with the owner's label; new and removed rows too", async () => {
    const { store, cal } = env();
    const snap = await cal.snapshot();
    const row = await rowOf(cal, idAt(store, CLASS));
    const moved: Row = { ...row, values: { ...row.values, startTime: "12:00", completed: true } };
    const r = await cal.apply(snap.version, [{ op: "upsert", row: moved }], "token-a", "portatil");
    expect(r.ok).toBe(true);
    const e = store.get(idAt(store, CLASS));
    expect(e?.entity.values).toMatchObject({ f_starttime: "12:00", f_completed: true });
    expect(e?.labels.f_starttime).toMatchObject({ integrity: "user" });
    expect(e?.labels.f_title?.integrity).toBe("imported"); // untouched
    expect(e?.entity.values.f_project).toBeTruthy(); // the relation kept as it was

    const fresh: Row = {
      id: "ev-nuevo",
      collectionId: "docencia",
      values: { title: "Reunión inventada", date: "2026-10-24", startTime: "09:00", avisos: "1h" },
      created: 0,
      updated: 0,
    };
    const made = await cal.apply(
      r.ok ? r.version : 0,
      [{ op: "upsert", row: fresh }],
      "token-a",
      "portatil",
    );
    // Its id is the record's (no path is made up for it).
    const id = made.ok ? (made.aliases["ev-nuevo"] as string) : "";
    const entityAt = (x: string) => store.get(x);
    expect(entityAt(id)?.entity.values.f_title).toBe("Reunión inventada");
    expect(store.schema().types.t_docencia?.fields.some((f) => f.name === "avisos")).toBe(true);
    expect((await rowOf(cal, id)).values.avisos).toBe("1h");

    const gone = await cal.apply(
      made.ok ? made.version : 0,
      [{ op: "remove", collectionId: "docencia", id }],
      "token-a",
      "portatil",
    );
    expect(gone.ok).toBe(true);
    expect(entityAt(id)?.entity.deleted).toBeDefined();
    expect((await cal.snapshot()).rows.some((x) => x.id === id)).toBe(false);
  });

  describe("a change made on an older version (task 245)", () => {
    /** The same store, read by a server that starts again. */
    const again = (store: UserStore, cal: StoreCalendar) => {
      cal.close();
      const next = new StoreCalendar(store, { write: true, pollMs: 60_000 });
      cleanups.unshift(() => next.close());
      return next;
    };
    const at = async (cal: StoreCalendar, id: string, startTime: string): Promise<RowChange> => {
      const row = await rowOf(cal, id);
      return { op: "upsert", row: { ...row, values: { ...row.values, startTime } } };
    };

    it("two windows of one session are two: the one behind does not write over the other", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const [one, two] = [await at(cal, id, "12:00"), await at(cal, id, "13:00")];
      const [a, b, old] = [windowsOf("t", ["a"]), windowsOf("t", ["b"]), windowsOf("t", undefined)];
      expect(await cal.apply(version, [one], a)).toMatchObject({ ok: true });
      expect(await cal.apply(version, [two], b)).toEqual({ ok: false, conflict: [id] });
      // Its own next one goes, though its stream has not brought its first; so does what one window left in the
      // queue and another sends.
      expect(await cal.apply(version, [two], a)).toMatchObject({ ok: true });
      expect(await cal.apply(version, [one], [...a, ...b])).toMatchObject({ ok: true });
      expect(await cal.apply(version, [two], b)).toMatchObject({ ok: true });
      // Apps from before say no window: as they were, one for the session, and another one than any window.
      expect(await cal.apply(version, [one], old)).toEqual({ ok: false, conflict: [id] });
      expect(windowsOf("t", [])).toEqual(old);
      expect(windowsOf("t", ["", 3, "x y"])).toEqual(old);
      expect(windowsOf("u", ["a"])).not.toEqual(a);
      expect(a.join()).not.toContain("t:");
    });

    it("a change made on top of another window's is no conflict with it, and that window does not write over it later (task 246)", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const [left, on] = [await at(cal, id, "12:00"), await at(cal, id, "13:00")];
      const [a, b] = [windowsOf("t", ["a"]), windowsOf("t", ["b"])];
      expect(await cal.apply(version, [left], a)).toMatchObject({ ok: true });
      expect(await cal.apply(version, [on], b)).toEqual({ ok: false, conflict: [id] });
      expect(await cal.apply(version, [on], b, "navegador", a)).toMatchObject({ ok: true });
      expect(await cal.apply(version, [left], a)).toEqual({ ok: false, conflict: [id] });
    });

    it("what waited while the server started again is not written over what changed before it did", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const other = idAt(store, "agenda/docencia/2026-10-23 Tutoría.md");
      const { version } = await cal.snapshot();
      const [mine, theirs] = [await at(cal, id, "12:00"), await at(cal, id, "13:00")];
      const free = await at(cal, other, "17:00");
      await cal.apply(version, [theirs], windowsOf("t", ["b"]));
      const next = again(store, cal);
      expect((await next.snapshot()).version).toBeGreaterThan(version);
      const me = windowsOf("t", ["a"]);
      expect(await next.apply(version, [mine], me)).toEqual({ ok: false, conflict: [id] });
      // Only that one: a row nobody touched takes its change, twice over, and once more after another start.
      expect(await next.apply(version, [free], me)).toMatchObject({ ok: true });
      expect(await next.apply(version, [free], me)).toMatchObject({ ok: true });
      const third = again(store, next);
      expect(await third.apply(version, [await at(third, other, "18:00")], me)).toMatchObject({
        ok: true,
      });
      expect(await third.apply(version, [mine], me)).toEqual({ ok: false, conflict: [id] });
      expect(await third.apply(version, [theirs], windowsOf("t", ["b"]))).toMatchObject({
        ok: true,
      });
    });

    it("a change this window had seen before the server started again is no conflict, nor one in the trash", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      await cal.apply(version, [await at(cal, id, "13:00")], windowsOf("t", ["b"]));
      // Boni writes too, several times before the calendar looks, and a proposal's row takes a version of its own.
      for (const title of ["Uno", "Dos", "Tres"])
        store.update(
          id,
          { f_title: { value: title, label: label("user", "personal", []) } },
          { actor: "user", device: "boni" },
        );
      const seen = (await cal.snapshot()).version;
      const mine = await at(cal, id, "12:00");
      const next = again(store, cal);
      const me = windowsOf("t", ["a"]);
      expect(await next.apply(seen, [mine], me)).toMatchObject({ ok: true });
      const removed = again(store, next);
      const now = (await removed.snapshot()).version;
      const late = await at(removed, id, "19:00");
      store.remove(id, { actor: "user", device: "boni" });
      const last = again(store, removed);
      expect(await last.apply(now, [late], me)).toEqual({ ok: false, conflict: [id] });
      // A version nobody knows of (before task 245, or too long ago): taken, as it always was.
      expect(await last.apply(5, [late], me)).toMatchObject({ ok: true });
    });
  });

  describe("a change made beside another's in the same event (docs/datos.md, D3)", () => {
    const L = label("user", "personal", []);
    const robot = { actor: "agent" as const, run: "r_ejemplo" };
    const edit = (row: Row, values: Row["values"], body?: string): RowChange[] => [
      {
        op: "upsert",
        row: { ...row, values: { ...row.values, ...values }, ...(body ? { body } : {}) },
      },
    ];
    const me = windowsOf("t", ["a"]);
    const offered = (store: UserStore) =>
      store.journal.proposals("pending").map((p) => (p.view as { rows: unknown[] }).rows);

    it("DT-15 · the hour moved without a connection while an automation changed the title, or another window marked it done: all stay, also after the server started again", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      store.update(id, { f_title: { value: "Del robot", label: L } }, robot);
      store.update(
        id,
        { f_completed: { value: true, label: L } },
        { actor: "user", device: "movil" },
      );
      expect(await cal.apply(version, edit(mine, { startTime: "12:00" }), me)).toMatchObject({
        ok: true,
      });
      const all = { title: "Del robot", completed: true, startTime: "12:00" };
      expect((await rowOf(cal, id)).values).toMatchObject(all);
      // Its next change, made before the stream brought it the others': they are not written over.
      const next = edit(mine, { startTime: "12:30" });
      expect(await cal.apply(version, next, me)).toMatchObject({ ok: true });
      expect((await rowOf(cal, id)).values).toMatchObject({ ...all, startTime: "12:30" });
      const seen = (await cal.snapshot()).version;
      const row = await rowOf(cal, id);
      store.update(id, { f_title: { value: "Otra vez", label: L } }, robot);
      cal.close();
      const later = new StoreCalendar(store, { write: true, pollMs: 60_000 });
      cleanups.unshift(() => later.close());
      expect(await later.apply(seen, edit(row, { completed: false }), me)).toMatchObject({
        ok: true,
      });
      expect((await rowOf(later, id)).values).toMatchObject({
        title: "Otra vez",
        completed: false,
      });
      expect(offered(store)).toEqual([]);
    });

    it("DT-16 · the same property: the person's stays and the automation's waits in the Bandeja; another window's is a conflict", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      store.update(id, { f_title: { value: "Del robot", label: L } }, robot);
      expect(await cal.apply(version, edit(mine, { title: "Mía" }), me)).toMatchObject({
        ok: true,
      });
      expect((await rowOf(cal, id)).values.title).toBe("Mía");
      expect(offered(store)).toHaveLength(1);
      expect(JSON.stringify(offered(store))).toContain("Del robot");
      const other = windowsOf("t", ["b"]);
      expect(await cal.apply(version, edit(mine, { title: "Suya" }), other)).toEqual({
        ok: false,
        conflict: [id],
      });
      // Refused whole: nothing of what went with it is written.
      const both = edit(mine, { title: "Suya", completed: true });
      expect(await cal.apply(version, both, other)).toMatchObject({ ok: false });
      expect((await rowOf(cal, id)).values.completed).toBe(false);
    });

    it("DT-16 · a note three write: another window's words under an automation's are a conflict, and what it adds between two saves of one window stays", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const save = (value: string) => store.update(id, { $body: { value, label: L } }, robot);
      const text = (one: string, end = "") => `${one}\n\nDos.\n\nTres.${end}`;
      save(text("Uno."));
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      expect(await cal.apply(version, edit(mine, {}, text("Uno mío.")), me)).toMatchObject({
        ok: true,
      });
      save(text("Uno mío.", " Del robot."));
      expect(await cal.apply(version, edit(mine, {}, text("Uno mío, y más.")), me)).toMatchObject({
        ok: true,
      });
      expect(store.get(id)?.entity.body).toBe(text("Uno mío, y más.", " Del robot."));
      const other = windowsOf("t", ["b"]);
      expect(await cal.apply(version, edit(mine, {}, text("Uno suyo.")), other)).toEqual({
        ok: false,
        conflict: [id],
      });
      save(text("Uno mío, y más.", " Otra vez del robot."));
      expect(await cal.apply(version, edit(mine, {}, text("Uno suyo.")), other)).toEqual({
        ok: false,
        conflict: [id],
      });
      expect(offered(store)).toEqual([]);
    });

    it("DT-16 · a window that takes back its own change, an automation having written there too, gets what it asks", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      const send = async (values: Row["values"]) =>
        expect(await cal.apply(version, edit(mine, values), me)).toMatchObject({ ok: true });
      await send({ title: "Mía" });
      store.update(id, { f_title: { value: "Del robot", label: L } }, robot);
      await send({});
      expect((await rowOf(cal, id)).values.title).toBe(mine.values.title);
      expect(JSON.stringify(offered(store))).toContain("Del robot");
    });

    it("DT-15 · a window that changes an event twice before it reads what its first change was joined with takes nothing back of the others'", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      store.update(id, { f_title: { value: "Del robot", label: L } }, robot);
      // Its stream brings the robot's version while its first change waits, still shown whole over the row: the next
      // one is made on that copy, and the apps of before say the new version of it.
      const brought = (await cal.snapshot()).version;
      expect(brought).toBeGreaterThan(version);
      const first = edit(mine, { startTime: "12:00" });
      expect(await cal.apply(version, first, me)).toMatchObject({ ok: true });
      const next = edit(mine, { startTime: "12:30" });
      expect(await cal.apply(brought, next, me)).toMatchObject({ ok: true });
      const all = { title: "Del robot", startTime: "12:30" };
      expect((await rowOf(cal, id)).values).toMatchObject(all);
      // Once it has read it, what it says of the title is its own word.
      const read = await cal.snapshot();
      const last = edit(await rowOf(cal, id), { title: mine.values.title as string });
      expect(await cal.apply(read.version, last, me)).toMatchObject({ ok: true });
      expect((await rowOf(cal, id)).values.title).toBe(mine.values.title);
      expect(offered(store)).toEqual([]);
    });

    it("DT-15 · a window goes back on its own change after the server started again, and on one that another had made alike", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      const own = edit(mine, { title: "Mía" });
      expect(await cal.apply(version, own, me)).toMatchObject({ ok: true });
      cal.close();
      const later = new StoreCalendar(store, { write: true, pollMs: 60_000 });
      cleanups.unshift(() => later.close());
      store.update(id, { f_completed: { value: true, label: L } }, robot);
      expect(await later.apply(version, edit(mine, {}), me)).toMatchObject({ ok: true });
      expect((await rowOf(later, id)).values).toMatchObject({
        title: mine.values.title,
        completed: true,
      });
      const at = (await later.snapshot()).version;
      const row = await rowOf(later, id);
      store.update(id, { f_title: { value: "Igual", label: L } }, robot);
      for (const title of ["Igual", row.values.title as string])
        expect(await later.apply(at, edit(row, { title }), me)).toMatchObject({ ok: true });
      expect((await rowOf(later, id)).values.title).toBe(row.values.title);
    });

    it("DT-15 · another device's change joins also when the server started again since and no window had written yet", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      store.update(
        id,
        { f_completed: { value: true, label: L } },
        { actor: "user", device: "movil" },
      );
      cal.close();
      const later = new StoreCalendar(store, { write: true, pollMs: 60_000 });
      cleanups.unshift(() => later.close());
      const next = edit(mine, { startTime: "12:00" });
      expect(await later.apply(version, next, me)).toMatchObject({ ok: true });
      expect((await rowOf(later, id)).values).toMatchObject({
        completed: true,
        startTime: "12:00",
      });
    });

    it("DT-15 · whose hand wrote before this was kept is not known: a conflict, never left out in silence", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      await cal.apply(version, edit(mine, { title: "Mía" }), me);
      cal.close();
      store.setSetting("calendar/joins", "");
      const later = new StoreCalendar(store, { write: true, pollMs: 60_000 });
      cleanups.unshift(() => later.close());
      store.update(id, { f_completed: { value: true, label: L } }, robot);
      expect(await later.apply(version, edit(mine, {}), me)).toEqual({ ok: false, conflict: [id] });
    });

    it("DT-15 · a note that went in beside another's words is not said again by this window's next changes, until it reads it", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const save = (value: string) => store.update(id, { $body: { value, label: L } }, robot);
      save("Uno.\n\nDos.\n\nTres.");
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      const note = "Uno.\n\nMía.\n\nDos.\n\nTres.";
      save("Uno.\n\nDos.\n\nTres. Del robot.");
      expect(await cal.apply(version, edit(mine, {}, note), me)).toMatchObject({ ok: true });
      // Right beside this window's words: were they said again, they would touch, and the robot's would give way.
      const both = "Uno. Del robot.\n\nMía.\n\nDos.\n\nTres. Del robot.";
      save(both);
      const next = edit(mine, { title: "Otra" }, note);
      expect(await cal.apply(version, next, me)).toMatchObject({ ok: true });
      expect(store.get(id)?.entity.body).toBe(both);
      expect(offered(store)).toEqual([]);
      // Read, taking the robot's words out is this window's own change.
      const read = (await cal.snapshot()).version;
      const row = await rowOf(cal, id);
      store.update(id, { f_completed: { value: true, label: L } }, robot);
      expect(await cal.apply(read, edit(row, {}, note), me)).toMatchObject({ ok: true });
      expect(store.get(id)?.entity.body).toBe(note);
    });

    it("DT-16 · what an automation wrote over this window's value is not taken back by its next change of another property", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      await cal.apply(version, edit(mine, { title: "Mía" }), me);
      store.update(id, { f_title: { value: "Del robot", label: L } }, robot);
      const next = edit(mine, { title: "Mía", startTime: "12:00" });
      expect(await cal.apply(version, next, me)).toMatchObject({ ok: true });
      expect((await rowOf(cal, id)).values).toMatchObject({
        title: "Del robot",
        startTime: "12:00",
      });
      expect(offered(store)).toEqual([]);
    });

    it("DT-15 · the day by one and the hour by the other are when it is, one thing: a conflict, never half of each", async () => {
      const { store, cal } = env();
      const id = idAt(store, CLASS);
      const { version } = await cal.snapshot();
      const mine = await rowOf(cal, id);
      store.update(id, { f_date: { value: "2026-12-01", label: L } }, robot);
      expect(await cal.apply(version, edit(mine, { startTime: "12:00" }), me)).toEqual({
        ok: false,
        conflict: [id],
      });
    });
  });

  it("an event moved to another calendar is the same record in that collection, with its id and history (D-12)", async () => {
    const { store, cal } = env(true);
    const snap = await cal.snapshot();
    const entityId = idAt(store, CLASS);
    const row = await rowOf(cal, entityId);
    const r = await cal.apply(
      snap.version,
      [{ op: "upsert", row: { ...row, collectionId: "planes" } }],
      "token-a",
      "portatil",
    );
    // The same row, by the same id, in the other calendar.
    expect(r).toMatchObject({ ok: true, aliases: {} });
    const rows = (await cal.snapshot()).rows.filter((x) => x.values.title === "Clase de ejemplo");
    expect(rows.map((x) => [x.id, x.collectionId])).toEqual([[entityId, "planes"]]);
    expect(rows[0]).toMatchObject({
      values: { date: "2026-10-22", startTime: "10:00" },
      body: "Preparar el tema 3.\n",
    });
    expect(store.list("t_docencia").map((e) => e.entity.values.f_title)).toEqual(["Tutoría"]);
    // The same record: its id, nothing in the trash.
    expect(store.get(entityId)?.entity).toMatchObject({ type: "t_planes" });
    expect(store.get(entityId)?.entity.deleted).toBeUndefined();
    // Its project stays; its area becomes the new calendar's.
    const areaId = (p: string) => idAt(store, `areas/${p}.md`);
    const e = store.list("t_planes").find((x) => x.entity.values.f_title === "Clase de ejemplo");
    expect(e?.entity.values.f_project).toBeTruthy();
    expect(e?.entity.values.f_area).toBe(areaId("planes"));
    // A new row gets its calendar's area.
    const fresh: Row = {
      id: "ev-nuevo",
      collectionId: "docencia",
      values: { title: "Reunión inventada", date: "2026-10-24" },
      created: 0,
      updated: 0,
    };
    const made = await cal.apply(
      r.ok ? r.version : 0,
      [{ op: "upsert", row: fresh }],
      "token-a",
      "portatil",
    );
    const id = made.ok ? (made.aliases["ev-nuevo"] as string) : "";
    expect(store.get(id)?.entity).toMatchObject({
      type: "t_docencia",
      values: { f_area: areaId("docencia") },
    });
  });

  it("a move as the calendar app sends it (out of the old calendar, then into the new one) is one move: the record stays, in the new collection (task 57)", async () => {
    const { store, cal } = env(true);
    const snap = await cal.snapshot();
    const entityId = idAt(store, CLASS);
    const row = await rowOf(cal, entityId);
    const r = await cal.apply(
      snap.version,
      [
        { op: "remove", collectionId: "docencia", id: entityId },
        { op: "upsert", row: { ...row, collectionId: "planes" } },
      ],
      "token-a",
      "portatil",
    );
    expect(r).toMatchObject({ ok: true, aliases: {} });
    const rows = (await cal.snapshot()).rows.filter((x) => x.values.title === "Clase de ejemplo");
    expect(rows.map((x) => [x.id, x.collectionId])).toEqual([[entityId, "planes"]]);
    expect(store.get(entityId)?.entity.deleted).toBeUndefined();
  });

  it("a row made, titled and moved before the server answered (one request) is one record, in the calendar it went to (task 57)", async () => {
    const { cal } = env(true);
    const snap = await cal.snapshot();
    const fresh: Row = {
      id: "ev-nuevo",
      collectionId: "docencia",
      values: { date: "2026-10-24", startTime: "10:00", endTime: "11:00" },
      created: 0,
      updated: 0,
    };
    const titled = { ...fresh, values: { ...fresh.values, title: "Reunión movida" } };
    const r = await cal.apply(
      snap.version,
      [
        { op: "upsert", row: fresh },
        { op: "upsert", row: titled },
        { op: "remove", collectionId: "docencia", id: "ev-nuevo" },
        { op: "upsert", row: { ...titled, collectionId: "planes" } },
      ],
      "token-a",
      "portatil",
    );
    expect(r.ok).toBe(true);
    const rows = (await cal.snapshot()).rows.filter((x) => x.values.title === "Reunión movida");
    expect(rows.map((x) => x.collectionId)).toEqual(["planes"]);
    expect(r.ok && r.aliases["ev-nuevo"]).toBe(rows[0]?.id);
  });

  it("a device's draft sent again before the server's copy came back keeps what the server added (the area)", async () => {
    const { store, cal } = env(true);
    const snap = await cal.snapshot();
    const draft: Row = {
      id: "ev-borrador",
      collectionId: "docencia",
      values: { title: "Borrador", date: "2026-10-26", startTime: "09:00" },
      created: 0,
      updated: 0,
    };
    const made = await cal.apply(snap.version, [{ op: "upsert", row: draft }], "t", "portatil");
    const id = made.ok ? (made.aliases["ev-borrador"] as string) : "";
    const area = () => store.get(id)?.entity.values.f_area;
    expect(area()).toBeTruthy();
    // The same draft, a moment later, without the area the server gave it.
    const again = await cal.apply(
      made.ok ? made.version : 0,
      [{ op: "upsert", row: { ...draft, id, values: { ...draft.values, startTime: "10:00" } } }],
      "t",
      "portatil",
    );
    expect(again.ok).toBe(true);
    expect((await rowOf(cal, id)).values.startTime).toBe("10:00");
    expect(area()).toBeTruthy();
  });

  it("sends only what changed since a version; a change by someone else after it is a conflict", async () => {
    const { store, cal } = env();
    const v0 = (await cal.snapshot()).version;
    // Boni's own page changes the class (another writer of the same store).
    const e = store.get(idAt(store, CLASS));
    store.update(
      e?.entity.id as string,
      { f_title: { value: "Clase cambiada en Boni", label: e?.labels.f_title as never } },
      { actor: "user", device: "movil" },
    );
    const c = cal.changes(v0);
    expect(c.full).toBeUndefined();
    expect(c.upserts.map((r) => [r.id, r.values.title])).toEqual([
      [e?.entity.id, "Clase cambiada en Boni"],
    ]);
    const row = await rowOf(cal, e?.entity.id as string);
    const stale = await cal.apply(
      v0,
      [{ op: "upsert", row: { ...row, values: { ...row.values, title: "Otra" } } }],
      "token-a",
      "portatil",
    );
    expect(stale).toEqual({ ok: false, conflict: [e?.entity.id] });
    // Its own change is not a conflict for a session, and is one for another with the same name (task 244).
    const at = (await cal.snapshot()).version;
    const write = (title: string, session: string) =>
      cal.apply(
        at,
        [{ op: "upsert", row: { ...row, values: { ...row.values, title } } }],
        session,
        "movil",
      );
    expect((await write("Otra", "token-b")).ok).toBe(true);
    expect((await write("Otra más", "token-b")).ok).toBe(true);
    expect((await write("Otra vez", "token-c")).ok).toBe(false);
  });

  it("draws a pending proposal as a read-only row, never written, gone once decided", async () => {
    const { store, cal } = env();
    const v0 = (await cal.snapshot()).version;
    propose(store, "p1", "docencia", { title: "Revisar actas inventadas", date: "2026-10-29" });
    const c = cal.changes(v0);
    expect(c.upserts.map((r) => [r.id, r.collectionId, r.values.title, r.values.date])).toEqual([
      ["ghost:p1", "docencia", "Revisar actas inventadas", "2026-10-29"],
    ]);
    const before = store.list("t_docencia").length;
    const ghost = await rowOf(cal, "ghost:p1");
    // A device cannot change or remove it: it is decided in Boni.
    const v1 = (await cal.snapshot()).version;
    const r = await cal.apply(
      v1,
      [
        { op: "upsert", row: { ...ghost, values: { ...ghost.values, title: "Otra" } } },
        { op: "remove", collectionId: "docencia", id: "ghost:p1" },
      ],
      "token-a",
      "portatil",
    );
    expect(r.ok).toBe(true);
    expect(store.list("t_docencia")).toHaveLength(before);
    expect((await rowOf(cal, "ghost:p1")).values.title).toBe("Revisar actas inventadas");
    store.journal.setProposal("p1", "rejected", 5);
    const v2 = (await cal.snapshot()).version;
    expect((await cal.snapshot()).rows.some((x) => x.id === "ghost:p1")).toBe(false);
    expect(cal.changes(v1).removes).toEqual(["ghost:p1"]);
    expect(v2).toBeGreaterThan(v1);
  });

  it("«Ya lo hice»: the task is made already done, in its calendar's task column", async () => {
    const { store } = env();
    expect(taskDoneField(store, "t_docencia")?.name).toBe("Hecha");
    const l = label("external", "personal", [{ kind: "mail", id: "x" }]);
    store.journal.startRun({
      id: "r1",
      turn: null,
      origin: "background",
      device: null,
      started: 1,
    });
    store.journal.addProposal({
      id: "p1",
      run: "r1",
      tool: "entities.create",
      args: {
        values: {
          type: leaf("docencia", l),
          values: rec(
            { title: leaf("Revisar actas inventadas", l), date: leaf("2026-10-29", l) },
            l,
          ),
        },
        origins: [],
      },
      view: { tool: "entities.create", title: "Crear", rows: [] },
      sources: ["mail:ejemplo@example.edu"],
      created: 2,
    });
    const p = store.journal.proposal("p1") as NonNullable<
      ReturnType<typeof store.journal.proposal>
    >;
    const done = taskDoneField(store, "t_docencia")?.key as string;
    expect(acceptEdits(store, p, { done: true })).toEqual({ values: { [done]: true } });
    expect(acceptEdits(store, p, { done: "sí" })).toEqual({});
  });

  it("keeps reminders in the definition, in Boni", async () => {
    const { store, cal } = env();
    expect(
      await cal.setReminders("docencia", {
        reminders: { timed: "10m", allDay: "0d@09:00" },
        eventColumn: true,
      }),
    ).toBe("ok");
    const def = calendarDefs(store)[0]?.def;
    expect(def?.mapping.reminders).toBe("avisos");
    expect(def?.reminders?.timed).toEqual([{ kind: "before", minutes: 10 }]);
    expect((await cal.snapshot()).views[0]?.reminders).toBeDefined();
    expect(await cal.setReminders("nada", { reminders: {} })).toBe("conflict");
  });

  it("keeps the column that links a record to an external calendar's event in the definition, once (task 50)", async () => {
    const { store, cal } = env();
    expect(await cal.ensureLinkColumn("docencia")).toBe("evento-externo");
    const def = calendarDefs(store)[0]?.def;
    expect(def?.mapping.external).toBe("evento-externo");
    expect(def?.columns.some((c) => c.id === "evento-externo" && c.type === "text")).toBe(true);
    // Asked again: the same column, nothing added twice.
    expect(await cal.ensureLinkColumn("docencia")).toBe("evento-externo");
    expect(
      calendarDefs(store)[0]?.def.columns.filter((c) => c.id === "evento-externo"),
    ).toHaveLength(1);
    expect((await cal.snapshot()).views[0]?.mapping.external).toBe("evento-externo");
    expect(await cal.ensureLinkColumn("nada")).toBeNull();
  });

  it("D-141 · keeps the column an event says its zone in, once, and so does a calendar made again (task 388)", async () => {
    const { store, cal } = env();
    expect(await cal.ensureZoneColumn("docencia")).toBe("zona-horaria");
    expect(await cal.ensureZoneColumn("docencia")).toBe("zona-horaria");
    const { def } = calendarDefs(store)[0] ?? {};
    expect(def?.columns.filter((c) => c.name === "Zona horaria")).toEqual([
      { id: "zona-horaria", name: "Zona horaria", type: "text" },
    ]);
    expect(def?.mapping.when).toEqual({ ...RAW.mapping.when, timezone: "zona-horaria" });
    expect(await cal.ensureZoneColumn("nada")).toBeNull();
    // An event of that calendar says its zone in a field of its collection, which goes in the account's copy.
    const { rows, version } = await cal.snapshot();
    const row = rows.find((r) => r.values.title === "Clase de ejemplo") as Row;
    const zoned = { ...row, values: { ...row.values, "zona-horaria": "America/New_York" } };
    const change = { op: "upsert" as const, row: zoned };
    expect(await cal.apply(version, [change], "a", "a")).toMatchObject({ ok: true });
    const t = store.schema().types.t_docencia as TypeDef;
    const f = t.fields.find((x) => x.name === "Zona horaria") as FieldDef;
    expect(f.type).toBe("text");
    expect(store.get(row.id)?.entity.values[f.id]).toBe("America/New_York");
    expect(typesShown(store, null).find((x) => x.id === t.id)).toMatchObject({ zoneField: f.id });
    // In the account's copy, and its calendar made again from the collection alone there: read the same.
    const day = t.fields.find((x) => x.name === "Fecha")?.id as string;
    store.applySchema({ op: "set_roles", type: t.id, roles: { date: day } }, { actor: "import" });
    const back = openUserStore(":memory:");
    try {
      importExport(readZip(exportZip(store)), back, { apply: true });
      expect(back.get(row.id)?.entity.values[f.id]).toBe("America/New_York");
      saveCalendarDefs(back, []);
      expect(addCalendar(back, t.id)).not.toBeNull();
      expect(calendarDefs(back)[0]?.def.mapping.when.timezone).toBe("zona-horaria");
    } finally {
      back.close();
    }
  });

  it("D-141 · with a number in its name, as another kind of field had it, it is found again too (task 388)", async () => {
    const { store, cal } = env();
    const type = "t_docencia";
    const field = {
      id: "f_zh",
      key: "zh",
      name: "Zona horaria",
      type: "number" as const,
      label: label("user", "personal", []),
    };
    store.applySchema({ op: "add_field", type, field }, { actor: "user" });
    await cal.ensureZoneColumn("docencia");
    const row = (await cal.snapshot()).rows.find((r) => r.values.title === "Clase de ejemplo");
    const zoned = { ...(row as Row), values: { ...row?.values, "zona-horaria": "Asia/Tokyo" } };
    const { version } = await cal.snapshot();
    await cal.apply(version, [{ op: "upsert", row: zoned }], "a", "a");
    const day = store.schema().types[type]?.fields.find((x) => x.name === "Fecha")?.id as string;
    store.applySchema({ op: "set_roles", type, roles: { date: day } }, { actor: "import" });
    saveCalendarDefs(store, []);
    addCalendar(store, type);
    const f = store.schema().types[type]?.fields.find((x) => x.name === "Zona horaria 2");
    expect(zoneField(store, type)).toBe(f?.id);
    expect(store.get(zoned.id)?.entity.values[f?.id as string]).toBe("Asia/Tokyo");
  });

  it("makes the field a record keeps that link in, in the calendar's collection, once (task 51)", async () => {
    const { store, cal } = env();
    const typeId = Object.values(store.schema().types).find((t) => t.key === "docencia")
      ?.id as string;
    const f = await cal.ensureLinkField(typeId, "portatil");
    expect(f).toMatchObject({ key: "evento-externo", name: "Evento externo", type: "text" });
    expect(calendarDefs(store)[0]?.def.mapping.external).toBe("evento-externo");
    // Asked again: the same field; a collection no calendar takes: none.
    expect((await cal.ensureLinkField(typeId, "portatil"))?.id).toBe(f?.id);
    expect(
      store.schema().types[typeId]?.fields.filter((x) => x.key === "evento-externo"),
    ).toHaveLength(1);
    expect(await cal.ensureLinkField("t_nada", "portatil")).toBeNull();
  });

  it("a calendar over a branch split by a field (D-14): its records wherever they are, new ones where they go", async () => {
    // Invented: an Agenda with Tareas and Eventos inside, and two calendars by «area» (Casa takes those without one).
    const { columns, mapping } = RAW;
    const agendaDef = { ...RAW, columns: columns.filter((c) => c.id !== "completed") };
    const store = openUserStore(":memory:");
    const ids = seed(
      store,
      [
        { key: "area", name: "Área", folder: "areas/" },
        {
          key: "agenda",
          name: "Agenda",
          folder: "agenda/",
          fields: { area: { type: "relation", to: "area" } },
          calendar: { ...agendaDef, mapping: { title: mapping.title, when: mapping.when } },
        },
        {
          key: "tarea",
          name: "Tarea",
          folder: "agenda/tareas/",
          parent: "agenda",
          fields: { Hecha: "checkbox" },
        },
        { key: "evento", name: "Evento", folder: "agenda/eventos/", parent: "agenda" },
      ],
      {
        "areas/trabajo.md": "---\ntype: area\n---\n# Trabajo\n",
        "areas/casa.md": "---\ntype: area\n---\n# Casa\n",
        "agenda/tareas/Informe.md":
          '---\ntitle: "Informe"\ndate: "2026-11-02"\nHecha: false\narea: "[[trabajo]]"\n---\n',
        "agenda/eventos/Reunión.md":
          '---\ntitle: "Reunión"\ndate: "2026-11-03"\nstartTime: "10:00"\narea: "[[trabajo]]"\n---\n',
        "agenda/eventos/Cena.md": '---\ntitle: "Cena"\ndate: "2026-11-04"\narea: "[[casa]]"\n---\n',
        "agenda/eventos/Dentista.md": '---\ntitle: "Dentista"\ndate: "2026-11-05"\n---\n',
      },
    );
    const area = (n: string) => ids.get(`areas/${n}.md`) as string;
    const make = { event: "t_evento", task: "t_tarea" };
    saveCalendarDefs(store, [
      {
        type: "t_agenda",
        raw: { ...RAW, id: "trabajo", name: "Trabajo", folder: "agenda/trabajo" },
        where: { field: "f_area", value: area("trabajo") },
        make,
      },
      {
        type: "t_agenda",
        raw: { ...RAW, id: "casa", name: "Casa", folder: "agenda/casa" },
        where: { field: "f_area", value: area("casa"), orEmpty: true },
        make,
      },
    ]);
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    const snap = await cal.snapshot();
    const where = Object.fromEntries(snap.rows.map((r) => [r.values.title, r.collectionId]));
    expect(where).toEqual({
      Informe: "trabajo",
      Reunión: "trabajo",
      Cena: "casa",
      Dentista: "casa",
    });
    expect(snap.rows.find((r) => r.values.title === "Informe")?.values.completed).toBe(false);
    expect(snap.rows.find((r) => r.values.title === "Reunión")?.values.completed).toBeUndefined();
    const entity = (title: string) =>
      store.list("t_agenda", { deep: true }).find((e) => e.entity.values.f_title === title)?.entity;

    // New: an event where events go, a task where tasks go, each with its calendar's area.
    const row = (id: string, collectionId: string, values: Row["values"]): Row => ({
      id,
      collectionId,
      values,
      created: 0,
      updated: 0,
    });
    let r = await cal.apply(
      snap.version,
      [
        { op: "upsert", row: row("ev-1", "trabajo", { title: "Claustro", date: "2026-11-06" }) },
        {
          op: "upsert",
          row: row("ev-2", "casa", { title: "Fontanero", date: "2026-11-07", completed: false }),
        },
      ],
      "token-a",
      "portatil",
    );
    expect(r.ok).toBe(true);
    expect(entity("Claustro")).toMatchObject({
      type: "t_evento",
      values: { f_area: area("trabajo") },
    });
    expect(entity("Fontanero")).toMatchObject({
      type: "t_tarea",
      values: { f_area: area("casa"), f_hecha: false },
    });

    // Marked as a task: the same record moves to Tarea; to another calendar: only its area changes.
    const reunion = (await cal.snapshot()).rows.find((x) => x.values.title === "Reunión") as Row;
    const id = entity("Reunión")?.id;
    r = await cal.apply(
      r.ok ? r.version : 0,
      [{ op: "upsert", row: { ...reunion, values: { ...reunion.values, completed: false } } }],
      "token-a",
      "portatil",
    );
    expect(entity("Reunión")).toMatchObject({ id, type: "t_tarea", values: { f_hecha: false } });
    const cena = (await cal.snapshot()).rows.find((x) => x.values.title === "Cena") as Row;
    r = await cal.apply(
      r.ok ? r.version : 0,
      [{ op: "upsert", row: { ...cena, collectionId: "trabajo" } }],
      "token-a",
      "portatil",
    );
    expect(entity("Cena")).toMatchObject({ type: "t_evento", values: { f_area: area("trabajo") } });
    expect((await cal.snapshot()).rows.find((x) => x.values.title === "Cena")?.collectionId).toBe(
      "trabajo",
    );
    // «Ya lo hice» finds the task column in the collection of tasks.
    expect(taskDoneField(store, "t_tarea")?.id).toBe("f_hecha");
    // The definitions keep where and what they make.
    expect(
      calendarDefs(store).map((p) => [p.def.id, p.where?.orEmpty ?? false, p.make?.task]),
    ).toEqual([
      ["trabajo", false, "t_tarea"],
      ["casa", true, "t_tarea"],
    ]);
  });

  it("a new row sent again before the device heard back is the same record", async () => {
    const { store, cal } = env();
    const snap = await cal.snapshot();
    // A new row sent again before the device heard back: still one record.
    const fresh: Row = {
      id: "ev-doble",
      collectionId: "docencia",
      values: { title: "Una vez", date: "2026-10-30" },
      created: 0,
      updated: 0,
    };
    const a = await cal.apply(snap.version, [{ op: "upsert", row: fresh }], "token-a", "portatil");
    const b = await cal.apply(
      a.ok ? a.version : 0,
      [{ op: "upsert", row: fresh }],
      "token-a",
      "portatil",
    );
    const made = a.ok ? a.aliases["ev-doble"] : "";
    expect(made).toMatch(/^e_/);
    expect(b).toMatchObject({ ok: true, aliases: { "ev-doble": made } });
    const kept = () => store.list("t_docencia").filter((e) => /Una vez/.test(titleOf(e)));
    const titleOf = (e: { entity: { values: Record<string, unknown> } }) =>
      String(e.entity.values.f_title);
    expect(kept()).toHaveLength(1);
    // Also when the server started again in between, and the title changed meanwhile (task 215).
    cal.close();
    const again = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => again.close());
    const row = { ...fresh, values: { ...fresh.values, title: "Una vez más" } };
    const base = (await again.snapshot()).version;
    const c = await again.apply(base, [{ op: "upsert", row }], "token-a", "portatil");
    expect(c).toMatchObject({ ok: true, aliases: { "ev-doble": made } });
    expect(kept().map(titleOf)).toEqual(["Una vez más"]);
  });
});

describe("a calendar reads its collection's roles (docs/clases.md §6, D-20)", () => {
  it("a calendar's day, times and task box come from its collection's roles; its definition until they are set", async () => {
    const store = openUserStore(":memory:");
    cleanups.push(() => store.close());
    seed(
      store,
      [
        { key: "proyecto", name: "Proyecto", folder: "proyectos/" },
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          fields: { ...PROJECT, dia: "date", lista: "checkbox" },
          calendar: RAW,
        },
      ],
      NOTES,
    );
    const open = () => new StoreCalendar(store, { write: true, pollMs: 60_000 });
    // No roles yet: the definition's mapping, as before.
    let cal = open();
    let snap = await cal.snapshot();
    expect(snap.views[0]?.mapping.when).toEqual({
      kind: "split",
      date: "date",
      startTime: "startTime",
      endTime: "endTime",
    });
    expect(snap.views[0]?.mapping.task).toEqual({ column: "completed" });
    cal.close();
    // The roles name other fields, two with no column in the definition: the calendar follows the roles, those
    // fields travel by their name, and the end time (no role) is no longer the calendar's.
    store.applySchema(
      {
        op: "set_roles",
        type: "t_docencia",
        roles: { date: "f_dia", time: "f_starttime", done: "f_lista" },
      },
      { actor: "user" },
    );
    cal = open();
    cleanups.push(() => cal.close());
    snap = await cal.snapshot();
    expect(snap.views[0]?.mapping.when).toEqual({
      kind: "split",
      date: "dia",
      startTime: "startTime",
    });
    // No end: all of it is something to do (D-140).
    expect(snap.views[0]?.mapping.task).toEqual({ column: "lista", all: true });
    expect(snap.collections[0]?.columns.filter((c) => c.id === "dia" || c.id === "lista")).toEqual([
      { id: "dia", name: "dia", type: "date", field: true },
      { id: "lista", name: "lista", type: "checkbox", field: true },
    ]);
    expect(taskDoneField(store, "t_docencia")?.id).toBe("f_lista");
    // A row written with them lands in those fields, and comes back by their names.
    const fresh: Row = {
      id: "ev-nuevo",
      collectionId: "docencia",
      values: { title: "Clase inventada", dia: "2026-11-06", startTime: "09:00", lista: true },
      created: 0,
      updated: 0,
    };
    const made = await cal.apply(
      snap.version,
      [{ op: "upsert", row: fresh }],
      "token-a",
      "portatil",
    );
    const id = made.ok ? (made.aliases["ev-nuevo"] as string) : "";
    expect(store.get(id)?.entity.values).toMatchObject({
      f_dia: "2026-11-06",
      f_starttime: "09:00",
      f_lista: true,
    });
    expect((await rowOf(cal, id)).values).toMatchObject({ dia: "2026-11-06", lista: true });
  });

  it("by roles alone once the account has any (D-64): its day taken away hides the calendar, kept; its box, the tasks", async () => {
    const store = openUserStore(":memory:");
    cleanups.push(() => store.close());
    seed(
      store,
      [
        { key: "proyecto", name: "Proyecto", folder: "proyectos/", fields: { inicio: "date" } },
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          fields: { ...PROJECT, dia: "date", lista: "checkbox" },
          calendar: RAW,
        },
      ],
      NOTES,
    );
    // Never restructured: the definition says the day and the box.
    expect(byRoles(store)).toBe(false);
    expect(calendarDefs(store).map((p) => p.type)).toEqual(["t_docencia"]);
    expect(taskDoneField(store, "t_docencia")?.key).toBe("completed");
    const was = calendarDefs(store)[0]?.def;
    // Another collection gets a role (the account goes by roles now): this one, with none, shows no calendar and
    // keeps no tasks, though its definition stays as it was.
    store.applySchema(
      { op: "set_roles", type: "t_proyecto", roles: { date: "f_inicio" } },
      { actor: "user" },
    );
    expect(byRoles(store)).toBe(true);
    expect(calendarDefs(store)).toEqual([]);
    expect(taskDoneField(store, "t_docencia")).toBeNull();
    // Its day and its box given: the calendar is back as it was, its box the role's.
    store.applySchema(
      { op: "set_roles", type: "t_docencia", roles: { date: "f_dia", done: "f_lista" } },
      { actor: "user" },
    );
    const back = calendarDefs(store)[0]?.def;
    expect(back?.id).toBe(was?.id);
    expect(back?.color).toBe(was?.color);
    expect(back?.mapping.task).toEqual({ column: "lista", all: true });
    expect(taskDoneField(store, "t_docencia")?.id).toBe("f_lista");
    // Only the box taken away: a calendar still, with no tasks (not the definition's column).
    store.applySchema(
      { op: "set_roles", type: "t_docencia", roles: { done: null } },
      { actor: "user" },
    );
    expect(calendarDefs(store)[0]?.def.mapping.task).toBeUndefined();
    expect(taskDoneField(store, "t_docencia")).toBeNull();
  });

  it("the account's first role, given from a page, makes its calendars' definitions roles first: none hides (D-64)", async () => {
    const store = openUserStore(":memory:");
    cleanups.push(() => store.close());
    seed(
      store,
      [
        { key: "proyecto", name: "Proyecto", folder: "proyectos/", fields: { inicio: "date" } },
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          fields: { ...PROJECT, dia: "date", lista: "checkbox" },
          calendar: RAW,
        },
      ],
      NOTES,
    );
    const was = calendarDefs(store)[0]?.def;
    const hand = { store, trust: "personal" as const, device: "portatil-ejemplo" };
    expect(
      await runAction("schema.set_roles", { type: "proyecto", roles: { inicio: null } }, hand),
    ).toEqual({ error: "bad-role" });
    expect(byRoles(store)).toBe(false);
    expect(
      await runAction("schema.set_roles", { type: "proyecto", roles: { date: "inicio" } }, hand),
    ).toMatchObject({ out: { roles: ["date"] } });
    expect(byRoles(store)).toBe(true);
    // Docencia's calendar is still there as it was, its day and box now its collection's roles.
    expect(calendarDefs(store).map((p) => p.def.id)).toEqual([was?.id]);
    expect(store.schema().types.t_docencia?.roles?.date).toBeDefined();
    expect(taskDoneField(store, "t_docencia")?.key).toBe("completed");
  });
});

/**
 * Two calendars as the owner's: a mother with a list, a number and a daughter with fields of her own. `columns`: more
 * columns of the first definition, as one kept from before task 210 has them; `give`: what it gives its new rows.
 */
function deviceEnv(columns: Record<string, unknown>[] = [], give: Record<string, PropValue> = {}) {
  const store = openUserStore(":memory:");
  const made = calendarDef("docencia", "Docencia", "agenda/docencia");
  const properties = { ...made.newNote.properties, ...give };
  const types: TypeSpec[] = [
    {
      key: "docencia",
      name: "Docencia",
      folder: "agenda/docencia/",
      fields: { tipo: { type: "select", options: ["clase", "reunión"] }, creditos: "number" },
      calendar: made,
    },
    {
      key: "practicas",
      name: "Prácticas",
      folder: "agenda/practicas/",
      parent: "docencia",
      fields: { Grupos: "number", Aula: { type: "select", options: ["B-1", "B-2"] } },
    },
    {
      key: "planes",
      name: "Planes",
      folder: "agenda/planes/",
      calendar: calendarDef("planes", "Planes", "agenda/planes"),
    },
  ];
  const ids = seed(store, types, {
    "agenda/docencia/a.md":
      '---\ntitle: "Clase de ejemplo"\ndate: "2026-10-22"\ntipo: clase\n---\n',
    "agenda/docencia/b.md": '---\ntitle: "Tutoría"\ndate: "2026-10-23"\ntipo: "reunión"\n---\n',
    "agenda/practicas/c.md":
      '---\ntitle: "Práctica"\ndate: "2026-10-24"\nGrupos: 3\nAula: "B-1"\n---\n',
    "agenda/planes/d.md": '---\ntitle: "Cena"\ndate: "2026-10-25"\n---\n',
  });
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  /** More columns in a kept definition, never through the properties screen. */
  const keep = (calendar: string, more: Record<string, unknown>[], extra = {}) => {
    const add = (raw: Record<string, unknown>) => ({
      ...raw,
      ...extra,
      columns: [...(raw.columns as unknown[]), ...more],
    });
    saveCalendarDefs(
      store,
      storedCalendarDefs(store).map((s) => (s.raw.id === calendar ? { ...s, raw: add(s.raw) } : s)),
    );
    cal.changed();
  };
  keep("docencia", columns, { newNote: { ...made.newNote, properties } });
  const fields = (type = "t_docencia") => store.schema().types[type]?.fields ?? [];
  const field = (name: string, type?: string) =>
    fields(type).find((f) => f.name === name && !f.archived) as FieldDef;
  const schema = (op: SchemaOp) => {
    store.applySchema(op, { actor: "user", device: "boni" });
    cal.changed();
  };
  return {
    store,
    cal,
    keep,
    fields,
    field,
    schema,
    a: ids.get("agenda/docencia/a.md") as string,
    b: ids.get("agenda/docencia/b.md") as string,
    c: ids.get("agenda/practicas/c.md") as string,
    d: ids.get("agenda/planes/d.md") as string,
    edit: (e: CalendarEdit) => {
      expect(editCalendar(store, "docencia", e)).toBe("ok");
      cal.changed();
    },
    /** Boni's list «tipo» with other options. */
    options: (
      change: (o: NonNullable<FieldDef["options"]>) => NonNullable<FieldDef["options"]>,
    ) => {
      const f = field("tipo");
      schema({
        op: "set_options",
        type: "t_docencia",
        field: f.id,
        options: change(f.options ?? []),
      });
    },
    words: () => field("tipo").options?.map((o) => o.name),
    version: async () => (await cal.snapshot()).version,
    row: (id: string) => rowOf(cal, id),
    /** Whole rows, as a device sends them; the ids of the ones it made. */
    send: async (rows: Row[], base?: number) => {
      const changes = rows.map((row) => ({ op: "upsert" as const, row }));
      const r = await cal.apply(base ?? (await cal.snapshot()).version, changes, "t", "movil");
      expect(r).toMatchObject({ ok: true });
      return r.ok ? r.aliases : {};
    },
    /** A record as Boni shows it: by its fields' names, an option by its word. */
    inBoni: (id: string) => {
      const e = store.get(id)?.entity;
      const word = (f: FieldDef, v: unknown) => f.options?.find((o) => o.id === v)?.name ?? v;
      return Object.fromEntries(
        fields(e?.type).flatMap((f) => {
          const v = e?.values[f.id];
          if (v === undefined || v === null) return [];
          return [[f.name, Array.isArray(v) ? v.map((x) => word(f, x)) : word(f, v)]];
        }),
      );
    },
  };
}
const having = (row: Row, values: Record<string, PropValue>): Row => ({
  ...row,
  values: { ...row.values, ...values },
});
const P_TIPO: CalendarEdit = { set: [{ id: "p-tipo", name: "tipo", type: "select" }] };

describe("a value a device writes is kept, or left out alone (task 210)", () => {
  it("a calendar's default never takes the place of a value the event has by its property's id", async () => {
    // A property added in the calendar, and an older definition's column: both show the field «tipo».
    const old = { id: "clase-de", name: "tipo", type: "select", options: [] };
    for (const id of ["p-tipo", "clase-de"]) {
      const t = deviceEnv(id === "clase-de" ? [old] : [], { tipo: "clase" });
      if (id === "p-tipo") t.edit(P_TIPO);
      const b = await t.row(t.b);
      expect(b.values[id]).toBe("reunión");
      const made = await t.send([{ ...b, id: "tmp-copia" }]);
      expect(t.inBoni(made["tmp-copia"] as string)).toMatchObject({ tipo: "reunión" });
      await t.send([
        { ...having(await t.row(t.d), { [id]: "reunión" }), collectionId: "docencia" },
      ]);
      expect(t.inBoni(t.d)).toMatchObject({ Título: "Cena", tipo: "reunión" });
      // One that brings none has the default.
      const none = { title: "Nueva", date: "2026-11-02" };
      const plain = await t.send([{ ...b, id: "tmp-nueva", values: none }]);
      expect(t.inBoni(plain["tmp-nueva"] as string)).toMatchObject({ tipo: "clase" });
      expect(t.fields().filter((f) => f.name === "tipo")).toHaveLength(1);
      // Both names in one row (a draft made before the property showed the field), in any order.
      for (const values of [
        { ...none, tipo: "clase", [id]: "reunión" },
        { ...none, [id]: "reunión", tipo: "clase" },
      ]) {
        const both = await t.send([{ ...b, id: `tmp-${Object.keys(values)[2]}`, values }]);
        expect(t.inBoni(Object.values(both)[0] as string)).toMatchObject({ tipo: "reunión" });
      }
    }
  });

  it("a default by the property's id gives way to the value a moved event brings from its calendar's own column", async () => {
    const t = deviceEnv([], { "p-sala": "B-0" });
    t.edit({ set: [{ id: "p-sala", name: "Sala", type: "text" }] });
    t.keep("planes", [{ id: "sala", name: "Sala", type: "text" }]);
    await t.send([having(await t.row(t.d), { sala: "B-12" })]);
    await t.send([{ ...(await t.row(t.d)), collectionId: "docencia" }]);
    expect(t.inBoni(t.d)).toMatchObject({ Sala: "B-12" });
  });

  it("a field of the column's name in other case is the column's when it holds the same; else the column gets its own", async () => {
    const t = deviceEnv([
      { id: "p1", name: "Sala", type: "text" },
      { id: "cred", name: "Creditos", type: "text" },
    ]);
    await t.send([having(await t.row(t.a), { p1: "B-1" })]);
    const sala = t.field("Sala");
    const renamed = { op: "rename_field", type: "t_docencia", field: sala.id } as const;
    t.schema({ ...renamed, key: sala.key, name: "SALA", label: sala.label });
    // Renamed in Boni: still that column, with what it had, and what is written now goes there.
    expect((await t.row(t.a)).values.p1).toBe("B-1");
    await t.send([having(await t.row(t.b), { p1: "B-2", title: "Tutoría 2" })]);
    expect(t.inBoni(t.b)).toMatchObject({ SALA: "B-2", Título: "Tutoría 2" });
    expect(t.fields().filter((f) => /^sala$/i.test(f.name))).toHaveLength(1);
    // «creditos» is a number: a text typed in «Creditos» is kept in a field of its own.
    await t.send([having(await t.row(t.a), { cred: "Laboratorio" })]);
    expect(t.inBoni(t.a)).toMatchObject({ Creditos: "Laboratorio" });
    expect((await t.row(t.a)).values.cred).toBe("Laboratorio");
    expect(t.field("creditos").type).toBe("number");
  });

  it("a hidden field of the column's name keeps nothing from it: the column has its own, and the hidden one stays", async () => {
    const t = deviceEnv([{ id: "sala", name: "Sala", type: "text" }]);
    const hidden: FieldDef = {
      id: "f_sala",
      key: "sala",
      name: "Sala",
      type: "text",
      hidden: true,
      label: t.field("tipo").label,
    };
    t.schema({ op: "add_field", type: "t_docencia", field: hidden });
    for (const v of ["B-1", "B-2"]) await t.send([having(await t.row(t.a), { sala: v })]);
    expect((await t.row(t.a)).values.sala).toBe("B-2");
    const named = t.fields().filter((f) => f.name === "Sala");
    expect(named).toHaveLength(2);
    expect(named[0]).toEqual(hidden);
    expect(t.store.get(t.a)?.entity.values.f_sala).toBeUndefined();
  });

  it("a field only a daughter has, live or archived, is never taken: the value is left out and the rest is written", async () => {
    // By a column whose id is her field's key (before, hers became the mother's, with the mother's type), and another.
    const columns = [
      { id: "grupos", name: "Grupos", type: "text" },
      { id: "x", name: "Aula", type: "text" },
    ];
    for (const archived of [false, true]) {
      const t = deviceEnv(columns);
      if (archived)
        for (const name of ["Grupos", "Aula"]) {
          const field = t.field(name, "t_practicas").id;
          t.schema({ op: "archive_field", type: "t_practicas", field, archived: true });
        }
      const hers = t.fields("t_practicas");
      const values = t.store.get(t.c)?.entity.values;
      await t.send([having(await t.row(t.a), { grupos: "dos", x: "B-9", title: "Otra" })]);
      expect(t.inBoni(t.a)).toEqual({ Título: "Otra", Fecha: "2026-10-22", tipo: "clase" });
      expect(t.fields("t_practicas")).toEqual(hers);
      expect(t.store.get(t.c)?.entity.values).toEqual(values);
    }
  });

  it("a value its field cannot keep is left out alone, whatever else the write brings", async () => {
    const t = deviceEnv([
      { id: "lk", name: "Enlace", type: "url" },
      { id: "cr", name: "creditos", type: "text" },
    ]);
    const b = having(await t.row(t.b), { title: "Tutoría 2" });
    await t.send([
      having(await t.row(t.a), { lk: "aula.example.com/1", cr: "seis", title: "Otra" }),
      b,
    ]);
    expect(t.inBoni(t.a)).toEqual({ Título: "Otra", Fecha: "2026-10-22", tipo: "clase" });
    expect(t.inBoni(t.b)).toMatchObject({ Título: "Tutoría 2" });
    // Two new words that only differ in an accent are one option, as everywhere else (D-103).
    t.keep("docencia", [
      {
        id: "tm",
        name: "Temas",
        type: "multiselect",
        options: [{ id: "x", label: "x", color: "#60a5fa" }],
      },
    ]);
    await t.send([having(await t.row(t.b), { tm: ["Té", "Te"] })]);
    expect(t.inBoni(t.b).Temas).toEqual(["Té"]);
    // So is one Boni has already, written another way: the event keeps it, and the list gets none.
    await t.send([having(await t.row(t.b), { tipo: "REUNION" })]);
    expect(t.inBoni(t.b).tipo).toBe("reunión");
    // Moved to a calendar whose field of that name holds something else: kept by the name it came with, as before.
    t.keep("planes", [{ id: "horas", name: "Creditos", type: "text" }]);
    await t.send([having(await t.row(t.d), { horas: "dos" })]);
    await t.send([{ ...(await t.row(t.d)), collectionId: "docencia" }]);
    expect(Object.values(t.inBoni(t.d))).toContain("dos");
  });

  it("a list's options changed in Boni are no conflict for what a device has waiting, and its old words stay old", async () => {
    const t = deviceEnv();
    t.edit(P_TIPO);
    const [a, b, base] = [await t.row(t.a), await t.row(t.b), await t.version()];
    const label = t.field("tipo").label;
    t.options((o) => [...o, { id: "o_taller", name: "taller", label }]);
    const made = { ...a, id: "tmp-1", values: { title: "En el tren", date: "2026-11-01" } };
    const ids = await t.send([having(a, { title: "Sin conexión" }), made], base);
    expect(t.inBoni(t.a)).toMatchObject({ Título: "Sin conexión", tipo: "clase" });
    expect(t.inBoni(ids["tmp-1"] as string)).toMatchObject({ Título: "En el tren" });

    // Renamed: the record has it by its new name, and choosing the old word chooses the same option.
    const then = [await t.row(t.a), await t.version()] as const;
    t.options((o) => o.map((x) => (x.name === "clase" ? { ...x, name: "lección" } : x)));
    await t.send(
      [having(then[0], { title: "Otra vez" }), having(b, { "p-tipo": "clase" })],
      then[1],
    );
    expect(t.inBoni(t.a)).toMatchObject({ Título: "Otra vez", tipo: "lección" });
    expect(t.inBoni(t.b)).toMatchObject({ tipo: "lección" });
    expect(t.words()).toEqual(["lección", "reunión", "taller"]);

    // Taken out, of the records that had it too (task 219): never back by a device that had not heard, whose other
    // changes are kept.
    const later = [await t.row(t.a), await t.row(t.b), await t.version()] as const;
    t.options((o) => o.filter((x) => x.name === "reunión"));
    await t.send(
      [having(later[0], { title: "Última" }), having(later[1], { "p-tipo": "taller", title: "T" })],
      later[2],
    );
    expect(t.words()).toEqual(["reunión"]);
    expect(t.inBoni(t.a)).toMatchObject({ Título: "Última" });
    expect(t.store.get(t.a)?.entity.values[t.field("tipo").id] ?? null).toBe(null);
    expect(t.inBoni(t.b)).toMatchObject({ Título: "T" });
    expect(t.store.get(t.b)?.entity.values[t.field("tipo").id] ?? null).toBe(null);
  });

  it("an old word that names another option now is a conflict: what the device means is not what it says", async () => {
    const t = deviceEnv();
    t.edit(P_TIPO);
    const [a, base] = [await t.row(t.a), await t.version()];
    const swap: Record<string, string> = { clase: "reunión", reunión: "clase" };
    t.options((o) => o.map((x) => ({ ...x, name: swap[x.name] ?? x.name })));
    const change = { op: "upsert" as const, row: having(a, { title: "Otra" }) };
    expect(await t.cal.apply(base, [change], "t", "movil")).toEqual({ ok: false, conflict: [t.a] });
    expect(t.inBoni(t.a)).toMatchObject({ tipo: "reunión" });
  });

  it("an older definition's list: a renamed option is the same one; its own list still offers one taken out", async () => {
    const options = ["clase", "reunión"].map((id) => ({ id, label: id, color: "#60a5fa" }));
    const t = deviceEnv([{ id: "clase-de", name: "tipo", type: "select", options }]);
    const [a, base] = [await t.row(t.a), await t.version()];
    t.options((o) => o.map((x) => (x.name === "clase" ? { ...x, name: "lección" } : x)));
    await t.send([having(a, { title: "Otra" })], base);
    expect(t.inBoni(t.a)).toMatchObject({ Título: "Otra", tipo: "lección" });
    expect(t.words()).toEqual(["lección", "reunión"]);
    t.options((o) => o.filter((x) => x.name === "lección"));
    await t.send([having(await t.row(t.a), { "clase-de": "reunión" })]);
    expect(t.inBoni(t.a)).toMatchObject({ tipo: "reunión" });
  });

  it("an event a device deletes and takes back at once is no conflict; one another device deleted is", async () => {
    const t = deviceEnv();
    const row = await t.row(t.b);
    const remove = [{ op: "remove" as const, collectionId: "docencia", id: t.b }];
    // Its next write leaves before it hears of the deletion: with the version it had.
    const base = (await t.cal.snapshot()).version;
    expect(await t.cal.apply(base, remove, "token-a", "portatil")).toMatchObject({ ok: true });
    const back = [{ op: "upsert" as const, row }];
    expect(await t.cal.apply(base, back, "token-b", "movil")).toMatchObject({ ok: false });
    const r = await t.cal.apply(base, back, "token-a", "portatil");
    expect(r).toMatchObject({ ok: true });
    const titles = (await t.cal.snapshot()).rows.map((x) => x.values.title);
    expect(titles.filter((x) => x === "Tutoría")).toHaveLength(1);
  });

  it("whole days in a calendar kept in «Fecha y hora» are written from 0:00 to the 0:00 after the last, new or moved there", async () => {
    const store = openUserStore(":memory:");
    const def = calendarDef("vuelos", "Vuelos", "agenda/vuelos");
    seed(
      store,
      [
        {
          key: "vuelos",
          name: "Vuelos",
          folder: "agenda/vuelos/",
          fields: { salida: "datetime", llegada: "datetime" },
          calendar: {
            ...def,
            columns: [
              { id: "title", name: "Título", type: "text" },
              { id: "salida", name: "Salida", type: "datetime" },
              { id: "llegada", name: "Llegada", type: "datetime" },
            ],
            mapping: { title: "title", when: { kind: "range", start: "salida", end: "llegada" } },
          },
        },
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
        },
      ],
      { "agenda/docencia/a.md": '---\ntitle: "Congreso"\ndate: "2027-01-14"\n---\n' },
    );
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => {
      cal.close();
      store.close();
    });
    const snap = await cal.snapshot();
    const old = snap.rows.find((r) => r.values.title === "Congreso") as Row;
    const range = { salida: "2027-01-14", llegada: "2027-01-15" };
    const at = (id: string, title: string): RowChange => ({
      op: "upsert",
      row: { ...old, id, collectionId: "vuelos", values: { title, ...range } },
    });
    const r = await cal.apply(
      snap.version,
      [at(old.id, "Congreso"), at("tmp-1", "Nuevo")],
      "t",
      "movil",
    );
    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("left");
    const rows = (await cal.snapshot()).rows.filter((x) => x.collectionId === "vuelos");
    expect(rows.map((x) => x.values.title).sort()).toEqual(["Congreso", "Nuevo"]);
    for (const x of rows) {
      const [from, to] = [x.values.salida, x.values.llegada].map((v) => Date.parse(String(v)));
      expect(from).toBe(fromLocal(daysFromCivil(2027, 1, 14), 0, store.zone));
      expect(to).toBe(fromLocal(daysFromCivil(2027, 1, 16), 0, store.zone));
    }
  });

  it("an event moved without its note's text keeps it: a calendar does not show it", async () => {
    const t = deviceEnv();
    await t.send([{ ...(await t.row(t.a)), body: "La página de la nota." }]);
    const { body: _, ...row } = await t.row(t.a);
    await t.send([{ ...row, collectionId: "planes" }]);
    expect(await t.row(t.a)).toMatchObject({ collectionId: "planes" });
    expect(t.store.get(t.a)?.entity.body).toBe("La página de la nota.");
  });

  it("a property whose field is renamed in Boni only in its case is still changed there, not here", async () => {
    const t = deviceEnv([{ id: "p1", name: "Sala", type: "text" }]);
    await t.send([having(await t.row(t.a), { p1: "B-1" })]);
    const f = t.field("Sala");
    const renamed = { op: "rename_field", type: "t_docencia", field: f.id, key: f.key } as const;
    t.schema({ ...renamed, name: "SALA", label: f.label });
    const edit = { set: [{ id: "p1", name: "Aula" }] };
    expect(editCalendar(t.store, "docencia", edit)).toBe("of-collection");
  });

  it("a late value by a field's name goes to that field, never to what another calendar calls by that id", async () => {
    const t = deviceEnv();
    t.keep("planes", [{ id: "tipo", name: "Tipo de plan", type: "text" }]);
    t.edit(P_TIPO);
    const was = t.fields().map((f) => f.name);
    const values = { title: "Nueva", date: "2026-11-01", tipo: "clase", area: null };
    const made = await t.send([{ ...(await t.row(t.a)), id: "tmp-1", values }]);
    expect(t.inBoni(made["tmp-1"] as string)).toMatchObject({ tipo: "clase" });
    expect(
      t
        .fields()
        .map((f) => f.name)
        .filter((n) => n !== "area"),
    ).toEqual(was);
  });
});

describe("what a device is told of its writes, and fields renamed in Boni (task 215)", () => {
  const left = async (t: ReturnType<typeof deviceEnv>, rows: Row[]) => {
    const changes = rows.map((row) => ({ op: "upsert" as const, row }));
    const r = await t.cal.apply(await t.version(), changes, "t", "movil");
    if (!r.ok) throw new Error("refused");
    return r.left;
  };

  it("each value left out is told by its row, as the device calls it, and its property; one that is kept is not", async () => {
    const t = deviceEnv([
      { id: "lk", name: "Enlace", type: "url" },
      { id: "cr", name: "creditos", type: "text" },
      { id: "x", name: "Aula", type: "text" },
    ]);
    t.edit(P_TIPO);
    const a = await t.row(t.a);
    expect(
      await left(t, [having(a, { lk: "no es un enlace", cr: "seis", x: "B-9", title: "Otra" })]),
    ).toEqual([
      { id: t.a, prop: "lk" },
      { id: t.a, prop: "cr" },
      { id: t.a, prop: "x" },
    ]);
    expect(t.inBoni(t.a)).toMatchObject({ Título: "Otra" });
    const fresh = { ...a, id: "tmp-1", values: { title: "Nueva", date: "2026-11-02", cr: "dos" } };
    expect(await left(t, [fresh])).toEqual([{ id: "tmp-1", prop: "cr" }]);
    // All kept; and nothing sent of a default the calendar gives.
    expect(
      await left(t, [having(await t.row(t.b), { cr: "6", lk: "https://example.com" })]),
    ).toBeUndefined();
    // An option taken out in Boni since: the one chosen is not written.
    const b = await t.row(t.b);
    t.options((o) => o.filter((x) => x.name !== "clase"));
    expect(await left(t, [having(b, { "p-tipo": "clase" })])).toEqual([
      { id: t.b, prop: "p-tipo" },
    ]);
  });

  it("the change of a row whose calendar is gone is told, not only skipped", async () => {
    const t = deviceEnv();
    const row = having(await t.row(t.d), { title: "Cena movida" });
    expect(await t.cal.removeCalendar("planes")).toBe(true);
    expect(await left(t, [row])).toEqual([{ id: t.d }]);
  });

  const rename = (t: ReturnType<typeof deviceEnv>, from: string, name: string) => {
    const f = t.field(from);
    t.schema({
      op: "rename_field",
      type: "t_docencia",
      field: f.id,
      key: f.key,
      name,
      label: f.label,
    });
  };
  const column = (t: ReturnType<typeof deviceEnv>, id: string) =>
    calendarDefs(t.store)
      .find((p) => p.def.id === "docencia")
      ?.def.columns.find((c) => c.id === id);

  it("a field renamed in Boni is still its property's, by its new name, and no second field is made", async () => {
    const t = deviceEnv([{ id: "sala", name: "Sala", type: "text" }], { creditos: 6 });
    await t.send([having(await t.row(t.a), { sala: "B-1" })]);
    // What a device has waiting for the renamed property is no conflict: it goes by the column.
    const [waiting, base] = [await t.row(t.b), await t.version()];
    rename(t, "Sala", "Aula magna");
    rename(t, "creditos", "ECTS");
    expect(column(t, "sala")).toMatchObject({ name: "Aula magna", field: true });
    expect((await t.row(t.a)).values.sala).toBe("B-1");
    await t.send([having(waiting, { sala: "B-2" })], base);
    expect(t.inBoni(t.b)).toMatchObject({ "Aula magna": "B-2" });
    // Again, and taken back; and a new record's default follows its field too.
    rename(t, "Aula magna", "Salón");
    rename(t, "Salón", "Sala");
    expect((await t.row(t.b)).values.sala).toBe("B-2");
    const made = await t.send([
      { ...waiting, id: "tmp-1", values: { title: "Nueva", date: "2026-11-02" } },
    ]);
    expect(t.inBoni(made["tmp-1"] as string)).toMatchObject({ ECTS: 6 });
    const names = t.fields().map((f) => f.name);
    expect(names.filter((n) => /sala|salón|aula magna|creditos|ects/i.test(n)).sort()).toEqual([
      "ECTS",
      "Sala",
    ]);
  });

  it("a new field with the old name of a renamed one is another property, also where the column's id is that name", async () => {
    // As «+ Añadir calendario» makes them: each column's id is its field's name.
    const t = deviceEnv([{ id: "Sala", name: "Sala", type: "text" }]);
    await t.send([having(await t.row(t.a), { Sala: "B-1" })]);
    rename(t, "Sala", "Aula magna");
    const old = t.field("Aula magna");
    t.schema({
      op: "add_field",
      type: "t_docencia",
      field: { ...old, id: "f_sala_2", key: "sala-2", name: "Sala" },
    });
    t.store.update(t.a, { f_sala_2: { value: "C-3", label: old.label } }, { actor: "user" });
    t.cal.changed();
    expect((await t.row(t.a)).values).toMatchObject({ Sala: "B-1", f_sala_2: "C-3" });
    await t.send([having(await t.row(t.a), { Sala: "B-2" })]);
    expect(t.inBoni(t.a)).toMatchObject({ "Aula magna": "B-2", Sala: "C-3" });
  });

  it("a field renamed as another property is called: only that one keeps its old name, and the others follow theirs", async () => {
    const t = deviceEnv([
      { id: "sala", name: "Sala", type: "text" },
      { id: "cr", name: "creditos", type: "number" },
      { id: "aula", name: "Planta", type: "text" },
    ]);
    await t.send([having(await t.row(t.a), { sala: "B-1", cr: 6 })]);
    rename(t, "creditos", "ECTS");
    rename(t, "Sala", "Planta");
    expect(["cr", "sala", "aula"].map((id) => column(t, id)?.name)).toEqual([
      "ECTS",
      "Sala",
      "Planta",
    ]);
    expect((await t.row(t.a)).values).toMatchObject({ cr: 6, aula: "B-1" });
  });

  it("a daughter's field renamed while her sister has one of the old name: the column goes on showing the sister's", async () => {
    const t = deviceEnv([{ id: "sala", name: "Sala", type: "text" }]);
    const base = t.field("creditos");
    const own = (type: string, id: string) =>
      t.schema({
        op: "add_field",
        type,
        field: { id, key: id.slice(2), name: "Sala", type: "text", label: base.label },
      });
    const mother = t.store.schema().types.t_docencia as TypeDef;
    t.schema({
      op: "create_type",
      type: {
        ...mother,
        id: "t_taller",
        key: "taller",
        name: "Taller",
        parent: "t_docencia",
        fields: [],
      },
    });
    own("t_practicas", "f_sala_p");
    own("t_taller", "f_sala_t");
    // Split, the calendar reads its whole branch.
    const defs = JSON.parse(t.store.setting("calendar/defs") as string);
    for (const d of defs) if (d.raw.id === "docencia") d.split = { field: base.id };
    const stored = () =>
      storedCalendarDefs(t.store).find((s) => s.raw.id === "docencia")?.raw.columns as Column[];
    t.store.setSetting("calendar/defs", JSON.stringify(defs));
    t.cal.changed();
    const f = t.store
      .schema()
      .types.t_practicas?.fields.find((x) => x.id === "f_sala_p") as FieldDef;
    const to = { op: "rename_field", type: "t_practicas", field: f.id, key: f.key } as const;
    t.schema({ ...to, name: "Aula", label: f.label });
    expect(stored().find((c) => c.id === "sala")?.name).toBe("Sala");
  });

  it("renamed before this was kept, it is found in the schema's log; a new property of the old name is another", async () => {
    const t = deviceEnv([{ id: "sala", name: "Sala", type: "text" }]);
    await t.send([having(await t.row(t.a), { sala: "B-1" })]);
    const f = t.field("Sala");
    t.store.applySchema(
      {
        op: "rename_field",
        type: "t_docencia",
        field: f.id,
        key: f.key,
        name: "Aula magna",
        label: f.label,
      },
      { actor: "user", device: "boni" },
    );
    // As an account from before: nothing says which field each column shows.
    t.store.setSetting("calendar/fields", null);
    expect(column(t, "sala")?.name).toBe("Aula magna");
    t.cal.changed();
    t.edit({ set: [{ id: "p-otra", name: "Sala", type: "text" }] });
    expect(column(t, "p-otra")?.name).toBe("Sala");
    expect(column(t, "sala")?.name).toBe("Aula magna");
    await t.send([having(await t.row(t.a), { "p-otra": "C-3" })]);
    expect(t.inBoni(t.a)).toMatchObject({ "Aula magna": "B-1", Sala: "C-3" });
  });
});

describe("the calendar never outlives its store (task 123)", () => {
  it("a store closed while its calendar still polls stops the poll first: its timer finds nothing closed", () => {
    vi.useFakeTimers();
    try {
      const { store, cal } = env();
      // This test closes the store itself (closing it twice throws): its cleanup closes the calendar alone.
      cleanups.pop();
      cleanups.push(() => cal.close());
      const seen: number[] = [];
      cal.subscribe((c) => seen.push(c.version));
      // Closed before its calendar, as a test's or a server's teardown in the wrong order would: «database is not
      // open» was thrown from the poll's interval (routes.test.ts, 2026-11-15).
      store.close();
      expect(() => vi.advanceTimersByTime(5 * 60_000)).not.toThrow();
      expect(vi.getTimerCount()).toBe(0);
      expect(seen).toEqual([]);
      // Closing the calendar afterwards, as its owner still does, is harmless.
      expect(() => cal.close()).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});
