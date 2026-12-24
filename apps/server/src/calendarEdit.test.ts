import type { PropValue, Row } from "@boni/calendar";
import type { FieldDef } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { type CalendarEdit, editCalendar, readCalendarEdit } from "./calendarEdit.ts";
import {
  calendarDefs,
  StoreCalendar,
  saveCalendarDefs,
  storedCalendarDefs,
} from "./calendarStore.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

/**
 * What «Propiedades del calendario» changes of a definition (calendarEdit.ts, task 210), on invented calendars shaped
 * as the owner's (one split over a mother whose daughter has a field of her own, options whose id is not their label):
 * read as a device reads them (a snapshot) and as Boni does (the fields and their values).
 */
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});
const TYPE = "t_docencia";
const PRACTICE = "t_practicas";

function env() {
  const store = openUserStore(":memory:");
  const made = calendarDef("docencia", "Docencia", "agenda/docencia");
  // «Nivel», as an older definition has it: each option's id is the word its records keep, not its label.
  const nivel = {
    id: "nivel",
    name: "nivel",
    type: "select",
    options: [
      { id: "alto", label: "Alto", color: "#22aa55" },
      { id: "bajo", label: "Bajo", color: "#fb923c" },
    ],
  };
  const def = { ...made, columns: [...(made.columns as unknown[]), nivel] };
  const ids = seed(
    store,
    [
      { key: "area", name: "Área", folder: "areas/" },
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        fields: {
          area: { type: "relation", to: "area" },
          tipo: { type: "select", options: ["clase", "reunión"] },
          creditos: "number",
          nivel: { type: "select", options: ["alto", "bajo"] },
        },
        calendar: def,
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
    ],
    {
      "areas/docencia.md": "---\ntype: area\n---\n# Docencia\n",
      "areas/planes.md": "---\ntype: area\n---\n# Planes\n",
      "agenda/docencia/a.md":
        '---\ntitle: "Clase de ejemplo"\ndate: "2026-10-22"\narea: "[[docencia]]"\ntipo: clase\nnivel: alto\n---\n',
      "agenda/practicas/c.md":
        '---\ntitle: "Práctica"\ndate: "2026-10-24"\ntipo: clase\nGrupos: 3\nAula: "B-1"\n---\n',
    },
  );
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  const id = ids.get("agenda/docencia/a.md") as string;
  const practice = ids.get("agenda/practicas/c.md") as string;
  const edit = (e: CalendarEdit, calendar = "docencia") => {
    const r = editCalendar(store, calendar, e);
    cal.changed();
    return r;
  };
  const row = async (of = id) => (await cal.snapshot()).rows.find((r) => r.id === of) as Row;
  /** A value written from a device, as the app sends it: the whole row, by the columns it knows. */
  const write = async (values: Record<string, PropValue>, r?: Row) => {
    const snap = await cal.snapshot();
    const was = r ?? (await row());
    const change = { op: "upsert" as const, row: { ...was, values: { ...was.values, ...values } } };
    expect(await cal.apply(snap.version, [change], "token", "portatil")).toMatchObject({
      ok: true,
    });
  };
  const columns = async (calendar = "docencia") =>
    (await cal.snapshot()).collections.find((c) => c.id === calendar)?.columns ?? [];
  const column = async (cid: string) => (await columns()).find((c) => c.id === cid);
  /** The calendar as the owner's: one per value of «tipo», over the whole branch (the daughter's records too). */
  const split = () => cal.setSplit("docencia", fieldNamed(store, "tipo")?.id as string);
  /** A record as Boni shows it: each field's name, with its value (an option by its word). */
  const inBoni = (of = id) => {
    const e = store.get(of)?.entity;
    const word = (f: FieldDef, v: unknown) => f.options?.find((o) => o.id === v)?.name ?? v;
    return (store.schema().types[e?.type ?? ""]?.fields ?? []).flatMap((f) => {
      const v = e?.values[f.id];
      return v === undefined || v === null ? [] : [[f.name, word(f, v)] as const];
    });
  };
  return { store, cal, id, practice, edit, row, write, columns, column, split, inBoni };
}
const fieldsNamed = (store: UserStore, name: string, type = TYPE) =>
  (store.schema().types[type]?.fields ?? []).filter((f) => f.name === name && !f.archived);
const fieldNamed = (store: UserStore, name: string) => fieldsNamed(store, name)[0];
/** All a definition's edit could change: the definitions and the collections. */
const all = (store: UserStore) => JSON.stringify([storedCalendarDefs(store), store.schema()]);
const SALA: CalendarEdit = { set: [{ id: "p-sala", name: "Sala", type: "text" }] };

describe("a calendar's name and properties, kept in its definition (task 210)", () => {
  it("the name and a property with no field yet are the calendar's: added, renamed, retyped, with options, taken out", async () => {
    const { store, cal, edit, column } = env();
    expect(edit({ name: " Mis clases " })).toBe("ok");
    expect((await cal.snapshot()).collections.find((c) => c.id === "docencia")?.name).toBe(
      "Mis clases",
    );
    const id = "p-mxqx0v40t9";
    expect(edit({ set: [{ id, name: "Hueco", type: "text" }] })).toBe("ok");
    expect(await column(id)).toEqual({ id, name: "Hueco", type: "text" });
    expect(edit({ set: [{ id, name: "Sala" }] })).toBe("ok");
    const options = [{ label: "Grande", color: "#22aa55" }, { label: "Aula magna" }];
    expect(edit({ set: [{ id, type: "select", options }] })).toBe("ok");
    // An option is known by its word: what a record keeps, and never the id a device made for it.
    expect((await column(id))?.options).toEqual([
      { id: "Grande", label: "Grande", color: "#22aa55" },
      { id: "Aula magna", label: "Aula magna", color: "#94a3b8" },
    ]);
    expect(edit({ set: [{ id, type: "number" }] })).toBe("ok");
    expect(await column(id)).toEqual({ id, name: "Sala", type: "number" });
    expect(edit({ remove: [id] })).toBe("ok");
    expect(await column(id)).toBeUndefined();
    expect(fieldNamed(store, "Sala")).toBeUndefined();
  });

  it("what is refused says why and changes nothing", () => {
    const { store, edit } = env();
    edit(SALA);
    const was = all(store);
    const refused: [CalendarEdit, string][] = [
      [{ name: "  " }, "bad-name"],
      // What the calendar reads: its title, day, task box, times.
      [{ remove: ["title"] }, "in-use"],
      [{ remove: ["date"] }, "in-use"],
      [{ set: [{ id: "completed", type: "text" }] }, "in-use"],
      [{ set: [{ id: "startTime", type: "number" }] }, "in-use"],
      [{ external: "location" }, "in-use"],
      [{ external: "nada" }, "no-such-property"],
      [{ remove: ["nada"] }, "no-such-property"],
      [{ set: [{ id: "p-otra", name: "sala", type: "text" }] }, "name-taken"],
      // A field the screen has no type for (a relation), and an id that is a field's name.
      [{ set: [{ id: "p-otra", name: "Area", type: "text" }] }, "name-taken"],
      // A daughter's this calendar does not read: her mother could never have one of that name.
      [{ set: [{ id: "p-otra", name: "grupos", type: "text" }] }, "name-taken"],
      [{ set: [{ id: "tipo", name: "Otra", type: "text" }] }, "bad-edit"],
      [{ set: [{ id: "p-sala", name: "" }] }, "bad-name"],
      [
        { set: [{ id: "p-sala", type: "select", options: [{ label: "A" }, { label: "a" }] }] },
        "name-taken",
      ],
      // Whole or not at all: the first half is fine, the second is not.
      [{ name: "Otro", remove: ["p-sala", "title"] }, "in-use"],
    ];
    for (const [e, why] of refused) expect([e, edit(e)]).toEqual([e, why]);
    expect(edit({ name: "Otro" }, "nada")).toBe("no-such-calendar");
    expect(all(store)).toBe(was);
    for (const bad of [null, [], {}, { set: [{ name: "x" }] }, { remove: "title" }, { name: 3 }])
      expect(readCalendarEdit(bad)).toBeNull();
    expect(readCalendarEdit({ set: [{ id: "x", name: "X", type: "relation" }] })).toBeNull();
  });

  it("a name keeps 80 characters; an edit takes 100 properties and a property 200 options, and one more is refused whole", async () => {
    const { cal, edit, column } = env();
    const long = "x".repeat(81);
    const options = [{ label: long }];
    expect(edit({ name: long, set: [{ id: "p-a", name: long, type: "select", options }] })).toBe(
      "ok",
    );
    const name = (await cal.snapshot()).collections.find((c) => c.id === "docencia")?.name;
    expect(name).toBe(long.slice(1));
    expect(await column("p-a")).toMatchObject({
      name: long.slice(1),
      options: [{ label: long.slice(1) }],
    });
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `o${i}` }));
    const props = (n: number) =>
      many(n).map((o, i) => ({ id: `p-${i}`, name: o.label, type: "text" }));
    const list = (n: number) => ({ set: [{ id: "p-a", options: many(n) }] });
    expect(readCalendarEdit(list(200))?.set?.[0]?.options).toHaveLength(200);
    expect(readCalendarEdit(list(201))).toBeNull();
    expect(readCalendarEdit({ set: props(100) })?.set).toHaveLength(100);
    expect(readCalendarEdit({ set: props(101) })).toBeNull();
  });

  it("a property with a field in the collection is Boni's: renamed, retyped or its options edited here is refused, taken out is not", async () => {
    const { store, id, edit, write, column, inBoni } = env();
    edit(SALA);
    expect((await column("p-sala"))?.field).toBeUndefined();
    await write({ "p-sala": "B-12" });
    // Its first value made its field, called as the property: from now on it is changed there.
    expect(fieldNamed(store, "Sala")).toMatchObject({ key: "sala", type: "text" });
    expect((await column("p-sala"))?.field).toBe(true);
    const was = all(store);
    for (const cid of ["p-sala", "nivel"])
      for (const change of [
        { name: "Otra" },
        { type: "text" as const },
        { options: [{ label: "Urgente" }] },
      ])
        expect(edit({ set: [{ id: cid, ...change }] })).toBe("of-collection");
    expect(all(store)).toBe(was);
    // The option of an older property chosen after: the word it has, and no new one.
    await write({ nivel: "bajo" });
    expect(inBoni()).toContainEqual(["nivel", "bajo"]);
    expect(fieldNamed(store, "nivel")?.options?.map((o) => o.name)).toEqual(["alto", "bajo"]);

    expect(edit({ remove: ["p-sala", "nivel"] })).toBe("ok");
    expect(inBoni(id)).toEqual(
      expect.arrayContaining([
        ["Sala", "B-12"],
        ["nivel", "bajo"],
      ]),
    );
    // Never kept with the definition.
    expect(JSON.stringify(storedCalendarDefs(store))).not.toContain('"field":true');
  });

  it("added by the name of a field, a property shows that field with its type, its options and its values, as Boni changes them", async () => {
    const { store, edit, row, write, column } = env();
    const was = store.schema().types[TYPE]?.fields.length;
    const older = await row();
    edit({ set: [{ id: "p-tipo", name: "Sin título", type: "text" }] });
    expect(edit({ set: [{ id: "p-tipo", name: "Tipo" }] })).toBe("ok");
    const words = async () => (await column("p-tipo"))?.options?.map((o) => [o.id, o.label]);
    expect(await column("p-tipo")).toMatchObject({ name: "tipo", type: "select", field: true });
    expect(await words()).toEqual([
      ["clase", "clase"],
      ["reunión", "reunión"],
    ]);
    expect((await row()).values["p-tipo"]).toBe("clase");
    // A row written before the property showed the field names it as it did then: the same field, never one more.
    expect(older.values.tipo).toBe("clase");
    await write({}, older);
    await write({ tipo: "reunión" }, older);
    expect((await row()).values["p-tipo"]).toBe("reunión");
    await write({ "p-tipo": "clase" });
    edit({ set: [{ id: "p-cr", name: "creditos", type: "text" }] });
    expect(await column("p-cr")).toMatchObject({ type: "number", field: true });
    // An option renamed in Boni: the calendar says it, and choosing it does not bring the old word back.
    const tipo = fieldNamed(store, "tipo") as FieldDef;
    const options = (tipo.options ?? []).map((o) =>
      o.name === "clase" ? { ...o, name: "lección" } : o,
    );
    store.applySchema(
      { op: "set_options", type: TYPE, field: tipo.id, options },
      { actor: "user" },
    );
    expect((await words())?.[0]).toEqual(["lección", "lección"]);
    await write({ "p-tipo": "reunión" });
    await write({ "p-tipo": "lección" });
    expect(fieldNamed(store, "tipo")?.options?.map((o) => o.name)).toEqual(["lección", "reunión"]);
    expect(store.schema().types[TYPE]?.fields.length).toBe(was);
  });

  it("the field of a daughter counts: shown with her type, refused here, and never taken by a new one of the mother", async () => {
    const { store, id, practice, edit, row, write, columns, split, inBoni } = env();
    await split();
    const node = calendarDefs(store).find((p) => p.type === TYPE)?.def.id as string;
    const nodeColumn = async (cid: string) => (await columns(node)).find((c) => c.id === cid);
    // «Grupos» is only the daughter's, a number; «Aula», only hers too, a list.
    expect(edit({ set: [{ id: "p-grupos", name: "grupos", type: "text" }] })).toBe("ok");
    expect(edit({ set: [{ id: "p-aula", name: "Aula", type: "text" }] })).toBe("ok");
    expect(await nodeColumn("p-grupos")).toMatchObject({
      name: "Grupos",
      type: "number",
      field: true,
    });
    expect((await nodeColumn("p-aula"))?.options?.map((o) => o.id)).toEqual(["B-1", "B-2"]);
    expect((await row(practice)).values).toMatchObject({ "p-grupos": 3, "p-aula": "B-1" });
    const was = all(store);
    expect(edit({ set: [{ id: "p-grupos", name: "Turnos" }] })).toBe("of-collection");
    expect(edit({ set: [{ id: "p-grupos", type: "text" }] })).toBe("of-collection");
    expect(all(store)).toBe(was);

    // A value in a record of the mother, who has no such field: left out, as a new one would take hers, and the rest of
    // the write is kept.
    await write({ "p-aula": "B-2", creditos: 9 });
    expect((await row()).values).toMatchObject({ creditos: 9 });
    expect((await row()).values["p-aula"]).toBeUndefined();
    expect(fieldsNamed(store, "Aula")).toEqual([]);
    expect((await row(practice)).values).toMatchObject({ "p-grupos": 3, "p-aula": "B-1" });
    // One of the calendar's own: no field takes the id or the key of a daughter's (renamed in Boni, hers keeps both).
    const own = fieldsNamed(store, "Aula", PRACTICE)[0] as FieldDef;
    const renamed = { op: "rename_field", type: PRACTICE, field: own.id, key: own.key } as const;
    store.applySchema({ ...renamed, name: "Laboratorio", label: own.label }, { actor: "user" });
    // The property follows it (task 215), so the old name is free for one of the calendar's.
    expect(await nodeColumn("p-aula")).toMatchObject({ name: "Laboratorio", field: true });
    expect(edit({ set: [{ id: "p-otra", name: "Aula", type: "text" }] })).toBe("ok");
    await write({ "p-otra": "B-2" });
    expect(inBoni(id)).toContainEqual(["Aula", "B-2"]);
    expect(store.schema().types[PRACTICE]?.fields.find((f) => f.id === own.id)).toEqual({
      ...own,
      name: "Laboratorio",
    });
    expect(inBoni(practice)).toContainEqual(["Laboratorio", "B-1"]);
    // And what is written in hers goes to it.
    await write({ "p-grupos": 9 }, await row(practice));
    expect((await row(practice)).values["p-grupos"]).toBe(9);
    expect(inBoni(practice).filter(([n]) => n === "Grupos")).toEqual([["Grupos", 9]]);
  });

  it("two calendars over one collection: a property of one changes nothing of the other", async () => {
    const { store, cal, id, edit, write, columns, inBoni } = env();
    const [one, ...rest] = storedCalendarDefs(store).filter((s) => s.type === TYPE);
    const others = storedCalendarDefs(store).filter((s) => s.type !== TYPE);
    const tipo = fieldNamed(store, "tipo") as FieldDef;
    const of = (name: string) => ({
      field: tipo.id,
      value: tipo.options?.find((o) => o.name === name)?.id as string,
    });
    expect(rest).toEqual([]);
    const raw = { ...one?.raw, id: "reuniones", name: "Reuniones" };
    const two = {
      ...raw,
      columns: [
        ...((one?.raw.columns ?? []) as unknown[]),
        { id: "x", name: "Hueco", type: "text" },
      ],
    };
    saveCalendarDefs(store, [
      { type: TYPE, raw: one?.raw ?? {}, where: of("clase") },
      { type: TYPE, raw: two, where: of("reunión") },
      ...others,
    ]);
    cal.changed();
    edit(SALA);
    const was = await columns("reuniones");
    expect(edit({ set: [{ id: "p-sala", name: "Hueco" }] })).toBe("ok");
    expect(await columns("reuniones")).toEqual(was);
    await write({ "p-sala": "B-12" });
    expect(inBoni(id)).toContainEqual(["Hueco", "B-12"]);
    // Now it is the collection's, in both.
    for (const [calendar, cid] of [
      ["docencia", "p-sala"],
      ["reuniones", "x"],
    ] as const)
      expect(edit({ set: [{ id: cid, name: "Otro" }] }, calendar)).toBe("of-collection");
  });

  it("taken out, its field and its values stay, and a late value goes there or nowhere, never to a second field", async () => {
    const { store, id, cal, edit, row, write, inBoni } = env();
    edit({ set: [{ id: "p-horas", name: "Horas", type: "number" }] });
    edit(SALA);
    await write({ "p-horas": 3 });
    const before = await row();
    expect(edit({ remove: ["p-horas", "p-sala"] })).toBe("ok");
    const fields = store.schema().types[TYPE]?.fields.map((f) => f.name);
    // Events another device made before hearing of it.
    const late = async (rid: string, values: Record<string, PropValue>) => {
      const snap = await cal.snapshot();
      const made = { ...before, id: rid, values: { ...before.values, title: rid, ...values } };
      expect(
        await cal.apply(snap.version, [{ op: "upsert", row: made }], "otro", "movil"),
      ).toMatchObject({ ok: true });
      const e = store.list(TYPE).find((x) => x.entity.values.f_title === rid);
      return inBoni(e?.entity.id);
    };
    expect(await late("Uno", { "p-horas": 5 })).toContainEqual(["Horas", 5]);
    expect((await late("Dos", { "p-horas": "cinco" })).map(([n]) => n)).not.toContain("Horas");
    // «Sala» never had a value: no field, and none is made now.
    await late("Tres", { "p-sala": "B-1" });
    await late("Cuatro", { "p-sala": "B-2" });
    expect(store.schema().types[TYPE]?.fields.map((f) => f.name)).toEqual(fields);
    expect(inBoni(id)).toContainEqual(["Horas", 3]);
    // Added again by its name, its values are back.
    edit({ set: [{ id: "p-otra", name: "horas", type: "text" }] });
    expect((await row()).values["p-otra"]).toBe(3);
  });

  it("a choice is kept by its word; an option's id nobody knows leaves that property as it was", async () => {
    const { store, id, edit, write, row, inBoni } = env();
    const options = [{ label: "Grande", color: "#22aa55" }, { label: "Pequeña" }];
    edit({ set: [{ id: "p-sala", name: "Sala", type: "multiselect", options }] });
    await write({ "p-sala": ["Pequeña", "Grande"] });
    const sala = fieldNamed(store, "Sala");
    expect(sala?.type).toBe("multiselect");
    expect(sala?.options?.map((o) => [o.name, o.color])).toEqual([
      ["Grande", "#22aa55"],
      ["Pequeña", "#94a3b8"],
    ]);
    const was = [store.schema(), inBoni(id).filter(([n]) => n !== "Lugar")];
    // The ids a device gives its options until the server has them.
    await write({ "p-sala": ["Grande", "o-mxzz9"], nivel: "o-mxzz8", location: "Aula 3" });
    expect([store.schema(), inBoni(id).filter(([n]) => n !== "Lugar")]).toEqual(was);
    expect((await row()).values).toMatchObject({ location: "Aula 3", nivel: "alto" });
    // One a definition does say: its label.
    const defs = storedCalendarDefs(store).map((s) =>
      s.raw.id === "docencia"
        ? {
            ...s,
            raw: {
              ...s.raw,
              columns: (s.raw.columns as { id: string }[]).map((c) =>
                c.id === "nivel" ? { ...c, options: [{ id: "o-b1", label: "bajo" }] } : c,
              ),
            },
          }
        : s,
    );
    saveCalendarDefs(store, defs);
    await write({ nivel: "o-b1" });
    expect(inBoni(id)).toContainEqual(["nivel", "bajo"]);
    // In a text, what looks like one is what he wrote.
    await write({ title: "o-negativo" });
    expect((await row()).values.title).toBe("o-negativo");
  });

  it("an event moved to another calendar takes its property by its name, never by its id", async () => {
    const { store, id, edit, write, row, inBoni } = env();
    edit(SALA);
    await write({ "p-sala": "B-12" });
    await write({}, { ...(await row()), collectionId: "planes" });
    expect(inBoni(id)).toContainEqual(["Sala", "B-12"]);
    expect(store.schema().types.t_planes?.fields.filter((f) => f.name.startsWith("p-"))).toEqual(
      [],
    );
  });

  it("a property added is no conflict for what a device has waiting; one taken out or changed is, as is the same property changed since", async () => {
    const { store, cal, id, edit, row } = env();
    const late = async (base: number, was: Row, values: Record<string, PropValue>, dev: string) => {
      const change = {
        op: "upsert" as const,
        row: { ...was, values: { ...was.values, ...values } },
      };
      return cal.apply(base, [change], dev, dev);
    };
    const conflict = { ok: false, conflict: [id] };
    let base = (await cal.snapshot()).version;
    let mine = await row();
    edit({ name: "Clases", ...SALA });
    // `p-nunca`: a property that was never saved, no name for a field.
    expect(
      await late(base, mine, { location: "Aula 3", "p-nunca": "perdido" }, "movil"),
    ).toMatchObject({ ok: true });
    expect((await row()).values.location).toBe("Aula 3");
    expect(fieldNamed(store, "p-nunca")).toBeUndefined();
    expect(await late(base, mine, { location: "Otra" }, "tableta")).toEqual(conflict);

    // A column that is not what it was: the record looks the same, but what the device means by it is not.
    for (const change of [
      { set: [{ id: "p-sala", type: "select" as const, options: [{ label: "Grande" }] }] },
      { set: [{ id: "p-sala", options: [{ label: "Pequeña" }] }] },
      { remove: ["nivel"] },
    ]) {
      base = (await cal.snapshot()).version;
      mine = await row();
      expect(edit(change)).toBe("ok");
      expect(await late(base, mine, { "p-sala": "Grande" }, "movil")).toEqual(conflict);
    }
  });

  it("the column of the external link is chosen or taken away, and the calendar's day and tasks are not", async () => {
    const { store, edit } = env();
    edit({ set: [{ id: "p-enlace", name: "Enlace", type: "text" }] });
    expect(edit({ external: "p-enlace" })).toBe("ok");
    const mapping = () => calendarDefs(store).find((p) => p.def.id === "docencia")?.def.mapping;
    expect(mapping()?.external).toBe("p-enlace");
    // It is the calendar's now: not a property to take out until it is let go.
    expect(edit({ remove: ["p-enlace"] })).toBe("in-use");
    expect(edit({ external: null })).toBe("ok");
    expect(mapping()?.external).toBeUndefined();
    expect(mapping()?.when).toMatchObject({ date: "date" });
    expect(readCalendarEdit({ mapping: { title: "date" } })).toBeNull();
  });

  it("a calendar its definition splits saves its properties in the one definition", async () => {
    const { store, edit, columns, split } = env();
    expect(await split()).toBe("ok");
    const nodes = calendarDefs(store).filter((p) => p.type === TYPE);
    expect(nodes.length).toBeGreaterThan(1);
    const first = nodes[0]?.def.id as string;
    expect(edit(SALA, first)).toBe("ok");
    expect(storedCalendarDefs(store).filter((s) => s.type === TYPE)).toHaveLength(1);
    for (const n of nodes)
      expect((await columns(n.def.id)).some((c) => c.name === "Sala")).toBe(true);
    // Its name is its value's; the definition's own is changed by the definition's id.
    expect(edit({ name: "Otra" }, first)).toBe("bad-name");
    expect(edit({ name: "Cursos" })).toBe("ok");
    expect(calendarDefs(store).find((p) => p.def.id === first)?.path?.[0]?.name).toBe("Cursos");
  });
});
