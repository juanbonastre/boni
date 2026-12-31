// The first rows of a saved view, for a widget (viewFirst.ts, task 336): the rows and order of the view's table, what each line says, and when nothing of it changed.

import { ensureSystemTypes } from "@boni/agent";
import { type FieldDef, label, newId } from "@boni/entities";
import { measure, TIMED, under } from "@boni/pace";
import { openUserStore, type UserStore } from "@boni/store";
import type { SavedView } from "@boni/views";
import { afterEach, describe, expect, it } from "vitest";
import { setAuditSettings } from "./audit.ts";
import { setRowUi } from "./data.ts";
import { createView, updateView } from "./ownViews.ts";
import { savedView, VIEW_ROWS, type ViewFirst, viewFirst } from "./viewFirst.ts";

const L = label("user", "personal", []);
const f = (id: string, name: string, type: FieldDef["type"], more: Partial<FieldDef> = {}) =>
  ({ id, key: id.slice(2), name, type, label: L, ...more }) as FieldDef;
const eur = (amount: number) => ({ amount, currency: "EUR" });
const NOW = Date.UTC(2026, 9, 22, 6);

const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

/** Invented payments: a name, a day, an amount, a state and whose they are; a daughter with a title of her own. */
function open() {
  let clock = NOW;
  // Each record a moment after the one before: the last changed is told from the rest.
  const store = openUserStore(":memory:", { now: () => ++clock });
  stores.push(store);
  const type = (id: string, name: string, titleField: string, fields: FieldDef[], more = {}) =>
    store.applySchema(
      {
        op: "create_type",
        type: {
          id,
          key: id.slice(2),
          name,
          titleField,
          fields,
          sensitivity: "personal",
          schemaVersion: 1,
          label: L,
          ...more,
        },
      },
      { actor: "user" },
    );
  type("t_quien", "Compañías", "f_nombre", [f("f_nombre", "Nombre", "text")]);
  type("t_pagos", "Pagos", "f_que", [
    f("f_que", "Qué", "text"),
    f("f_alta", "Alta", "date"),
    f("f_vence", "Vence", "date"),
    f("f_importe", "Importe", "money"),
    f("f_estado", "Estado", "select", {
      options: [
        { id: "o_pendiente", name: "Pendiente", label: L },
        { id: "o_pagado", name: "Pagado", label: L },
      ],
    }),
    f("f_quien", "Compañía", "relation", { relation: { target: "t_quien", many: false } }),
  ]);
  const add = (values: Record<string, unknown>, to = "t_pagos") =>
    store.create(
      to,
      Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, label: L }])),
      { actor: "user" },
    ).entity.id;
  const views = (list: SavedView[], to = "t_pagos") => {
    expect(setRowUi(store, to, { views: list })).toHaveProperty("views");
  };
  const ask = (
    id = "v_a",
    o: { today?: string; zone?: string; had?: string; type?: string } = {},
  ) =>
    viewFirst(store, o.type ?? "t_pagos", id, {
      today: o.today ?? "2026-10-22",
      zone: o.zone ?? "Europe/Madrid",
      device: "portatil",
      now: NOW,
      had: o.had,
    });
  const got = (...a: Parameters<typeof ask>) => ask(...a) as ViewFirst;
  const names = (...a: Parameters<typeof ask>) => got(...a).rows.map((r) => r.title);
  return { store, add, views, ask, got, names };
}
const table = (more: Partial<SavedView> = {}): SavedView => ({
  layout: "table",
  id: "v_a",
  name: "Lo que vence",
  ...more,
});

describe("the first rows of a saved view (task 336)", () => {
  it("D-170 · one drawn with a view of his own goes with its drawing and, of each row, the columns it shows and no other", () => {
    const { store, add, views, got, ask } = open();
    ensureSystemTypes(store);
    const files = [f("f_nom", "Nombre", "text"), f("f_sha", "Archivo", "file")];
    const type = { id: "t_fotos", key: "fotos", name: "Fotos", titleField: "f_nom", fields: files };
    store.applySchema(
      { op: "create_type", type: { ...type, sensitivity: "personal", schemaVersion: 1, label: L } },
      { actor: "user" },
    );
    const foto = f("f_foto", "Foto", "relation", { relation: { target: "t_fotos", many: false } });
    store.applySchema({ op: "add_field", type: "t_pagos", field: foto }, { actor: "user" });
    const sha = "a".repeat(64);
    const luz = add({ f_nombre: "Luz del Norte" }, "t_quien");
    const f_foto = add({ f_nom: "Recibo", f_sha: sha }, "t_fotos");
    add({ f_que: "Luz", f_importe: eur(31.5), f_vence: "2026-10-25", f_quien: luz, f_foto });
    const spec = {
      version: 1 as const,
      shape: "cards" as const,
      slots: [
        { id: "foto", name: "Foto", kind: "image" as const },
        { id: "quien", name: "Quién", kind: "option" as const },
        { id: "cuanto", name: "Cuánto", kind: "number" as const },
        { id: "de", name: "De qué", kind: "option" as const },
      ],
      pieces: [
        { type: "title" as const },
        { type: "image" as const, slot: "foto" },
        { type: "value" as const, slot: "quien" },
        { type: "value" as const, slot: "de" },
        { type: "bar" as const, slot: "cuanto", of: 100 },
      ],
    };
    // One column in two slots: its image is one thing and its name another.
    const slots = { foto: "f_foto", quien: "f_quien", cuanto: "f_importe", de: "f_foto" };
    const id = newId("e");
    createView(store, { id, name: "Ficha", spec, type: "t_pagos", slots });
    setAuditSettings(store, { userReads: ["visible"] });
    // The column hidden in the table is drawn all the same: the drawing says what is seen.
    const own = table({ layout: "own", own: { view: id, slots }, hide: ["f_importe"] });
    views([own]);
    const { rows, own: how, mark } = got();
    // The line of always goes too, for an app from before that draws no view.
    expect(rows[0]).toMatchObject({ title: "Luz", says: { words: "Luz del Norte" } });
    expect(store.audit.seenBy(rows[0]?.id ?? "")[0]?.fields).toContain("f_importe");
    expect(rows[0]?.values).toEqual({
      f_que: "Luz",
      f_quien: luz,
      f_importe: eur(31.5),
      f_foto,
      f_foto_image: sha,
    });
    expect(how?.slots).toEqual({ ...slots, foto: "f_foto_image" });
    expect(how?.titles).toEqual({ [luz]: "Luz del Norte", [f_foto]: "Recibo" });
    expect(how?.spec).toEqual(spec);
    expect(how?.type.fields.map((x) => [x.id, x.type])).toEqual([
      ["f_que", "text"],
      ["f_importe", "money"],
      ["f_quien", "relation"],
      ["f_foto", "relation"],
      ["f_foto_image", "file"],
    ]);
    // The drawing changed is another answer; the drawing gone, the lines alone.
    expect(ask("v_a", { had: mark })).toMatchObject({ same: true });
    updateView(store, id, { spec: { ...spec, shape: "rows" }, base: 1 });
    expect(got("v_a", { had: mark }).own?.spec.shape).toBe("rows");
    store.remove(id, { actor: "user" });
    expect(got().own).toBeUndefined();
    expect(got().rows[0]?.values).toBeUndefined();
  });
  it("D-168 · of a list that ticks a box, the ones it opens on; its own filter goes first", () => {
    const { store, add, views, names, got } = open();
    store.applySchema(
      { op: "add_field", type: "t_pagos", field: f("f_ok", "Hecho", "checkbox") },
      { actor: "user" },
    );
    add({ f_que: "Luz", f_ok: true });
    add({ f_que: "Agua", f_ok: false });
    add({ f_que: "Gas" });
    const list = table({ layout: "list", box: "f_ok" });
    views([
      list,
      { ...list, id: "v_b", filter: [{ field: "f_ok", op: "checked" }] },
      { ...list, id: "v_c", layout: "table" },
    ]);
    expect(names()).toEqual(["Agua", "Gas"]);
    expect(got().total).toBe(2);
    expect(got("v_b").rows).toMatchObject([{ title: "Luz", done: true }]);
    expect(names("v_c")).toHaveLength(3);
  });
  it("D-168 · with no order of its own it has the list's: by title, or by day where the collection has one; and marks done by its own box alone", () => {
    const { store, add, views, names, got } = open();
    for (const [id, name] of [
      ["f_ok", "Hecho"],
      ["f_otra", "Otra"],
    ] as const)
      store.applySchema(
        { op: "add_field", type: "t_pagos", field: f(id, name, "checkbox") },
        { actor: "user" },
      );
    add({ f_que: "Agua", f_vence: "2026-10-01", f_ok: true });
    add({ f_que: "Luz", f_vence: "2030-01-02" });
    add({ f_que: "Gas", f_vence: "2030-01-01" });
    const list = table({ layout: "list", box: "f_otra", hide: ["f_otra"] });
    const none = { ...list, id: "v_b", box: false };
    views([list, none]);
    expect(names()).toEqual(["Agua", "Gas", "Luz"]);
    const roles = { date: "f_vence", done: "f_ok" };
    store.applySchema({ op: "set_roles", type: "t_pagos", roles }, { actor: "user" });
    views([{ ...list, box: true, hide: ["f_ok"] }, none]);
    expect(names()).toEqual(["Gas", "Luz"]);
    // «Ninguna»: nothing is done there, though the collection has its box.
    expect(got("v_b").rows).toHaveLength(3);
    expect(got("v_b").rows.some((r) => r.done)).toBe(false);
  });
  it("gives the rows its filter keeps, in its order, and what each line says", () => {
    const { add, views, got } = open();
    const luz = add({ f_nombre: "Luz del Norte" }, "t_quien");
    add({ f_que: "Alquiler", f_vence: "2026-11-01", f_importe: eur(700), f_estado: "o_pendiente" });
    add({ f_que: "Agua", f_vence: "2026-10-25", f_importe: eur(31.5), f_estado: "o_pagado" });
    add({
      f_que: "Luz",
      f_alta: "2024-01-01",
      f_vence: "2026-10-24",
      f_importe: { amount: 50, currency: "USD" },
      f_estado: "o_pendiente",
      f_quien: luz,
    });
    add({ f_que: "Sin día", f_estado: "o_pendiente" });
    views([
      table({
        filter: [{ field: "f_estado", op: "is", value: "o_pendiente" }],
        sort: { field: "f_vence" },
        hide: ["f_estado"],
      }),
    ]);
    const v = got();
    expect(v).toMatchObject({
      name: "Lo que vence",
      collection: "Pagos",
      total: 3,
    });
    expect(v.rows.map((r) => [r.title, r.says])).toEqual([
      // The day is the one the view goes by, not the first date the collection has;
      // a hidden column says nothing.
      [
        "Luz",
        {
          date: "2026-10-24",
          amount: { amount: 50, currency: "USD" },
          words: "Luz del Norte",
        },
      ],
      ["Alquiler", { date: "2026-11-01", amount: { amount: 700, currency: "EUR" } }],
      ["Sin día", {}],
    ]);
  });

  it("without an order, the last changed first; the groups of a grouped table, in theirs", () => {
    const { add, views, got, names } = open();
    add({ f_que: "Uno", f_estado: "o_pagado" });
    add({ f_que: "Dos", f_estado: "o_pendiente" });
    add({ f_que: "Tres" });
    add({ f_que: "Cuatro", f_estado: "o_pendiente" });
    views([
      table(),
      table({ id: "v_b", group: "f_estado" }),
      table({ id: "v_c", layout: "list", group: "f_estado" }),
    ]);
    expect(names()).toEqual(["Cuatro", "Tres", "Dos", "Uno"]);
    expect(got("v_b").by).toEqual({ name: "Estado", type: "select" });
    expect(got("v_b").rows.map((r) => [r.title, r.group?.name ?? ""])).toEqual([
      ["Cuatro", "Pendiente"],
      ["Dos", "Pendiente"],
      ["Uno", "Pagado"],
      ["Tres", ""],
    ]);
    // Only a table draws groups by it.
    expect(got("v_c").by).toBeUndefined();
    expect(names("v_c")).toEqual(["Cuatro", "Tres", "Dos", "Uno"]);
  });

  it("a board's columns one after another, the rows with no value first, as the board has them", () => {
    const { add, views, got } = open();
    add({ f_que: "Uno", f_estado: "o_pagado" });
    add({ f_que: "Dos", f_estado: "o_pendiente" });
    add({ f_que: "Tres" });
    // With no column chosen it goes by the first list it has.
    views([
      table({ layout: "board", group: "f_estado" }),
      table({ id: "v_b", layout: "board" }),
      table({ id: "v_c", layout: "board", group: "f_vence" }),
    ]);
    for (const id of ["v_a", "v_b", "v_c"]) {
      expect(got(id).by).toEqual({ name: "Estado", type: "select" });
      expect(got(id).rows.map((r) => [r.title, r.group?.name])).toEqual([
        ["Tres", undefined],
        ["Dos", "Pendiente"],
        ["Uno", "Pagado"],
      ]);
    }
  });

  it("a group of a record with no name says that it has none", () => {
    const { add, views, got } = open();
    const quien = add({}, "t_quien");
    add({ f_que: "Luz", f_quien: quien });
    views([table({ group: "f_quien" })]);
    expect(got().rows[0]?.group).toEqual({ key: quien, name: "" });
  });

  it("a rule by the day goes by the device's day", () => {
    const { add, views, names } = open();
    add({ f_que: "Hoy", f_vence: "2026-10-22" });
    add({ f_que: "Mañana", f_vence: "2026-10-23" });
    views([table({ filter: [{ field: "f_vence", op: "is", value: "today" }] })]);
    expect(names()).toEqual(["Hoy"]);
    expect(names("v_a", { today: "2026-10-23" })).toEqual(["Mañana"]);
  });

  it("gives what fits a widget and says how many there are", () => {
    const { add, views, got } = open();
    for (let i = 0; i < VIEW_ROWS + 5; i++) add({ f_que: `Pago ${i}` });
    views([table({ sort: { field: "f_que" } })]);
    const v = got();
    expect(v.rows).toHaveLength(VIEW_ROWS);
    expect(v.rows[2]?.title).toBe("Pago 2");
    expect(v.total).toBe(VIEW_ROWS + 5);
  });

  it("says `same` until something it shows changes: a row, a name it points to, the view or the day", () => {
    const { store, add, views, ask, got } = open();
    const quien = add({ f_nombre: "Luz del Norte" }, "t_quien");
    const id = add({ f_que: "Luz", f_quien: quien });
    views([table()]);
    let had = got().mark;
    const same = (o = {}) => "same" in (ask("v_a", { had, ...o }) ?? {});
    const again = () => {
      expect(same()).toBe(false);
      had = got().mark;
      expect(same()).toBe(true);
    };
    expect(same()).toBe(true);
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: "t_otra",
          key: "otra",
          name: "Otra",
          titleField: "f_x",
          fields: [f("f_x", "X", "text")],
          sensitivity: "personal",
          schemaVersion: 1,
          label: L,
        },
      },
      { actor: "user" },
    );
    add({ f_x: "Nada que ver" }, "t_otra");
    expect(same()).toBe(true);
    // A company moved to another collection keeps its link: its new name there is the row's too (task 334).
    const lejos = add({ f_nombre: "Gas del Sur" }, "t_quien");
    const gas = add({ f_que: "Gas", f_quien: lejos });
    store.retype(lejos, "t_otra", { actor: "user" });
    again();
    store.update(lejos, { f_x: { value: "Gas del Este", label: L } }, { actor: "user" });
    again();
    expect(got().rows.find((r) => r.id === gas)?.says.words).toBe("Gas del Este");
    store.update(id, { f_que: { value: "Luz de casa", label: L } }, { actor: "user" });
    again();
    store.update(quien, { f_nombre: { value: "Luz del Sur", label: L } }, { actor: "user" });
    again();
    store.remove(id, { actor: "user" });
    again();
    views([table({ name: "Otro nombre" })]);
    again();
    expect(same({ today: "2026-10-23" })).toBe(false);
    expect(same({ zone: "America/Lima" })).toBe(false);
    // What another store or an older app could send: made again, never an error.
    for (const x of ["", "nada", "9999999.x", `-1.${had.split(".")[1]}`])
      expect(ask("v_a", { had: x })).toHaveProperty("rows");
  });

  it("D-173 · says how a done one looks once its collection chooses it, and is no longer the same", () => {
    const { store, add, views, got } = open();
    const by = { actor: "user" } as const;
    store.applySchema(
      { op: "add_field", type: "t_pagos", field: f("f_visto", "Visto", "checkbox") },
      by,
    );
    store.applySchema({ op: "set_roles", type: "t_pagos", roles: { done: "f_visto" } }, by);
    views([table()]);
    add({ f_que: "Luz", f_visto: true });
    const was = got();
    expect([was.rows[0]?.done, was.look]).toEqual([true, undefined]);
    store.applySchema({ op: "set_ticks", type: "t_pagos", ticks: { look: "dim" } }, by);
    expect(got("v_a", { had: was.mark })).toMatchObject({ look: "dim" });
    // A list by another box of its own strikes through (D-168).
    store.applySchema(
      { op: "add_field", type: "t_pagos", field: f("f_otro", "Otro", "checkbox") },
      by,
    );
    views([table({ layout: "list", box: "f_otro" })]);
    expect(got().look).toBeUndefined();
  });

  it("a view or a collection that is gone gives nothing", () => {
    const { store, views, ask } = open();
    views([table()]);
    expect(savedView(store, "t_pagos", "v_a")).not.toBeNull();
    views([]);
    expect(ask()).toBeNull();
    expect(ask("v_a", { type: "t_nada" })).toBeNull();
    views([table()]);
    store.applySchema({ op: "archive_type", type: "t_pagos", archived: true }, { actor: "user" });
    expect(ask()).toBeNull();
  });

  it(
    "3,000 rows, filtered and in order, take under 120 ms, and 5 ms when nothing changed (A-15)",
    TIMED,
    async () => {
      const { store, add, views, ask, got } = open();
      store.batch(() => {
        for (let i = 0; i < 3000; i++)
          add({
            f_que: `Pago número ${i}`,
            f_vence: `2026-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
            f_importe: eur(i),
            f_estado: i % 3 ? "o_pendiente" : "o_pagado",
          });
      });
      views([
        table({
          filter: [{ field: "f_estado", op: "is", value: "o_pendiente" }],
          sort: { field: "f_vence" },
        }),
      ]);
      const whole = measure(() => ask(), { on: "cpu", runs: 5 });
      under(whole, 120, "the first rows of a view of 3,000");
      const had = got().mark;
      const same = measure(() => ask("v_a", { had }), { on: "clock", runs: 5 });
      under(same, 5, "a view that did not change");
    },
  );
});
