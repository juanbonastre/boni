import { randomUUID } from "node:crypto";
import type { FieldDef, TypeDef } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createByName } from "../byName.ts";
import { openDb } from "../db.ts";
import { storeBook } from "../money/book.ts";
import { toColumns } from "../money/places.ts";
import { MOVEMENT_COLUMNS, seed } from "../seed.test-util.ts";
import { captureScreen } from "./capture.ts";
import { withFirstCharts } from "./firstCharts.test-util.ts";
import { V1Service } from "./service.ts";
import { V1Store } from "./store.ts";
import { StoreMoney } from "./storeMoney.ts";

/** Problem 307 (task 236): an expense can say which project it is of, by a relation the owner gave his movements. */
const CALLER = { account: 1, device: "prueba" };
const NOTES = {
  "registros/personas/lucia-ferri.md": "---\ntype: person\n---\n\n# Lucia Ferri\n",
  "registros/finanzas/categorias/ocio.md": "---\nnombre: ocio/cine\n---\n\n# ocio/cine\n",
  "registros/proyectos/huerto.md": "---\nestado: activo\n---\n\n# Huerto comunitario\n",
  "registros/proyectos/boda.md": "---\nestado: activo\n---\n\n# Boda de Tomas\n",
  "registros/finanzas/movimientos/2026/10/m1.md":
    '---\ndate: 2026-10-05\namount: -57.5\ncategory: "[[ocio]]"\nstatus: pendiente\n---\n\n# Semillas\n',
  "registros/finanzas/movimientos/2026/10/m2.md":
    '---\ndate: 2026-10-06\namount: -300\ncategory: "[[ocio]]"\nstatus: pendiente\n---\n\n# Otra cosa\n',
};
const LABEL = { integrity: "user", confidentiality: "private", sources: [] } as never;
let store: UserStore;
let v1: V1Service;
let ids: Map<string, string>;

beforeEach(() => {
  store = openUserStore(":memory:");
  ids = seed(
    store,
    [
      { key: "persona", name: "Persona", folder: "registros/personas/", thirdParty: true },
      { key: "categoria", name: "Categorías", folder: "registros/finanzas/categorias/" },
      { key: "proyecto", name: "Proyectos", folder: "registros/proyectos/" },
      {
        key: "movimiento",
        name: "Movimiento",
        folder: "registros/finanzas/movimientos/",
        fields: {
          ...MOVEMENT_COLUMNS,
          date: "date",
          category: { type: "relation", to: "categoria" },
          people: { type: "relation", to: "persona", many: true },
          invited: { type: "relation", to: "persona", many: true },
        },
      },
      { key: "nota", name: "Nota", folder: "" },
    ],
    NOTES,
  );
  v1 = new V1Service({
    store: withFirstCharts(new V1Store(openDb(":memory:"))),
    tz: "Europe/Madrid",
    writable: true,
    now: () => Date.UTC(2026, 9, 19, 10),
    moneyOf: () => new StoreMoney(store),
    intoBoni: (_account, movement, device) =>
      createByName(
        store,
        "t_movimiento",
        { ...movement, values: toColumns(store, "t_movimiento", movement.values) },
        device,
      ),
  });
});
afterEach(() => store.close());

const giveProject = (many = false, name = "Proyecto") =>
  store.applySchema(
    {
      op: "add_field",
      type: "t_movimiento",
      field: {
        id: "f_del_proyecto",
        key: "del-proyecto",
        name,
        type: "relation",
        relation: { target: "t_proyecto", many },
        label: { integrity: "user", confidentiality: "private", sources: [] } as never,
      },
    },
    { actor: "user", device: "prueba" },
  );
const formFields = () =>
  (v1.screen(CALLER, "capture-expense").components[0] as { fields: { id: string }[] }).fields;
const capture = (values: Record<string, unknown>) =>
  v1.action(CALLER, {
    action: "expenses.capture",
    client_id: randomUUID(),
    created_at: null,
    values: {
      kind: "gasto",
      amount: 12.5,
      account: "efectivo",
      category: "ocio/cine",
      concept: "Mangueras",
      date: "2026-10-19",
      ...values,
    },
  });
const huerto = () => ids.get("registros/proyectos/huerto.md") as string;

describe("problem 307 · «Apuntar gasto» asks for the relations of the movements", () => {
  it("with none, the form is the one there was", () => {
    expect(v1.screen(CALLER, "capture-expense")).toEqual(captureScreen(null));
  });

  it("a relation to a collection is a field of the form by its name, before the date, with its records", () => {
    giveProject();
    expect(formFields().at(-2)).toMatchObject({
      id: "f_del_proyecto",
      label: "Proyecto",
      type: "choice",
      required: false,
      source: "link-f_del_proyecto",
    });
    expect(v1.options(CALLER, "link-f_del_proyecto").map((o) => o.label)).toEqual([
      "Boda de Tomas",
      "Huerto comunitario",
    ]);
    expect(v1.options(CALLER, "link-f_del_proyecto", "huerto")).toHaveLength(1);
    // The money's own relations are not asked for twice, nor read as a list of these.
    expect(() => v1.options(CALLER, "link-f_category")).toThrow();
  });

  it("a relation the form has a control of its own for is not asked for again", () => {
    giveProject(false, "account");
    expect(v1.screen(CALLER, "capture-expense")).toEqual(captureScreen(null));
  });

  it("the expense keeps its project, and a chart filtered by it counts its own spending alone", () => {
    giveProject();
    expect(capture({ f_del_proyecto: huerto() }).status).toBe("ok");
    const made = store.entities("t_movimiento").find((e) => e.values.f_del_proyecto);
    expect(made?.values.f_del_proyecto).toBe(huerto());
    expect(capture({}).status).toBe("ok");
    const spent = (filters: unknown[]) =>
      v1.compute(CALLER, {
        ...(v1.store.charts(CALLER.account)[0] as object),
        kind: "number",
        measure: "spending",
        x: null,
        split: null,
        period: { preset: "this_month" },
        filters,
      } as never).total;
    expect(spent([{ field: "related", op: "in", values: ["Huerto comunitario"] }])).toBe(12.5);
    expect(spent([])).toBe(57.5 + 300 + 12.5 + 12.5);
    // And it is offered where the chart's filter is chosen.
    expect(v1.options(CALLER, "related")).toEqual([
      { value: huerto(), label: "Huerto comunitario", hint: null },
    ]);
  });

  /** The month's spending with a filter, as a chart not saved yet. */
  const month = (field: string, values: string[], op = "in") =>
    v1.compute(CALLER, {
      ...(v1.store.charts(CALLER.account)[0] as object),
      kind: "number",
      measure: "spending",
      x: null,
      split: null,
      period: { preset: "this_month" },
      filters: [{ field, op, values }],
    } as never).total;

  it("a chart filtered by a project follows it when it is renamed or goes to the trash, and by who was there counts it (task 244)", () => {
    giveProject();
    const lucia = ids.get("registros/personas/lucia-ferri.md") as string;
    expect(capture({ f_del_proyecto: huerto(), people: [lucia] }).status).toBe("ok");
    // «Con quién» offers people by their record: the chart finds them by it.
    expect(v1.options(CALLER, "people").map((o) => o.value)).toContain(lucia);
    expect(month("people", [lucia])).toBe(12.5);
    expect(month("people", ["Lucia Ferri"])).toBe(12.5);
    expect(month("people", [lucia], "not_in")).toBe(57.5 + 300);
    // Kept by its title (an app of before), a chart keeps the project itself.
    const spec = v1.store.charts(CALLER.account)[0] as object;
    const saved = v1.createChart(CALLER, {
      ...spec,
      id: "",
      filters: [{ field: "related", op: "in", values: ["Huerto comunitario"] }],
    } as never);
    expect(saved.filters).toEqual([{ field: "related", op: "in", values: [huerto()] }]);
    const by = { actor: "user", device: "prueba" } as const;
    const title = store.schema().types.t_proyecto?.titleField as string;
    store.update(huerto(), { [title]: { value: "Huerto-vecinal", label: LABEL } }, by);
    expect(month("related", [huerto()])).toBe(12.5);
    // In the trash it keeps its name; deleted for good, no id is shown for one.
    store.remove(huerto(), by);
    expect(v1.options(CALLER, "related")).toEqual([
      { value: huerto(), label: "Huerto-vecinal", hint: null },
    ]);
    expect(month("related", [huerto()])).toBe(12.5);
    store.purge([huerto()], by);
    expect(v1.options(CALLER, "related")).toEqual([]);
  });

  it("a chart kept by a project's title from before is kept by its id at the server's next start, and follows its rename (task 245)", () => {
    giveProject();
    expect(capture({ f_del_proyecto: huerto() }).status).toBe("ok");
    const old = (id: string, value: string, op = "in") =>
      v1.store.createChart(CALLER.account, {
        ...(v1.store.charts(CALLER.account)[0] as object),
        id,
        kind: "number",
        measure: "spending",
        x: null,
        split: null,
        period: { kind: "this_month" },
        filters: [{ field: "related", op, values: [value] }],
      } as never).id;
    const [named, none] = [old("viejo", "Huerto comunitario"), old("nadie", "No existe")];
    const filterOf = (id: string) => v1.store.chart(CALLER.account, id)?.filters?.[0]?.values;
    v1.chartsById(CALLER);
    expect(filterOf(named)).toEqual([huerto()]);
    expect(filterOf(none)).toEqual(["No existe"]);
    const title = store.schema().types.t_proyecto?.titleField as string;
    store.update(
      huerto(),
      { [title]: { value: "Huerto-vecinal", label: LABEL } },
      { actor: "user", device: "prueba" },
    );
    expect(v1.chartData(CALLER, named, null).total).toBe(12.5);
    // Once in each run: nothing is looked at again.
    v1.store.updateChart(CALLER.account, named, {
      ...(v1.store.chart(CALLER.account, named) as object),
      filters: [{ field: "related", op: "in", values: ["Huerto-vecinal"] }],
    } as never);
    v1.chartsById(CALLER);
    expect(filterOf(named)).toEqual(["Huerto-vecinal"]);
  });

  it("several, when the relation takes several", () => {
    giveProject(true);
    const both = [huerto(), ids.get("registros/proyectos/boda.md") as string];
    expect(formFields().at(-2)).toMatchObject({ type: "multi_choice" });
    expect(capture({ f_del_proyecto: both }).status).toBe("ok");
    const made = store.entities("t_movimiento").find((e) => e.values.f_del_proyecto);
    expect(new Set(made?.values.f_del_proyecto as string[])).toEqual(new Set(both));
  });

  it("a project deleted meanwhile is said on its field, and nothing is saved", () => {
    giveProject();
    const id = huerto();
    store.remove(id, { actor: "user", device: "prueba" });
    const before = store.count("t_movimiento");
    expect(capture({ f_del_proyecto: id })).toMatchObject({
      status: "invalid",
      field_errors: { f_del_proyecto: "Eso ya no está en la lista" },
    });
    expect(store.count("t_movimiento")).toBe(before);
  });

  it("the project goes to the relation asked for, not to an older column that was called so before", () => {
    const meta = { actor: "user", device: "prueba" } as const;
    const label = { integrity: "user", confidentiality: "private", sources: [] } as never;
    store.applySchema(
      {
        op: "add_field",
        type: "t_movimiento",
        field: { id: "f_viejo", key: "proyecto", name: "Proyecto antiguo", type: "text", label },
      },
      meta,
    );
    giveProject();
    expect(capture({ f_del_proyecto: huerto() }).status).toBe("ok");
    const made = store.entities("t_movimiento").find((e) => e.values.f_del_proyecto);
    expect(made?.values).toMatchObject({ f_del_proyecto: huerto() });
    expect(made?.values.f_viejo ?? null).toBeNull();
  });

  it("one that waited on a device while the relation was taken away is said, not saved without its project", () => {
    const before = store.count("t_movimiento");
    expect(capture({ f_del_proyecto: huerto() })).toMatchObject({
      status: "invalid",
      field_errors: { f_del_proyecto: "Ese campo ya no está en el formulario" },
    });
    expect(capture({ f_del_proyecto: null }).status).toBe("ok");
    expect(store.count("t_movimiento")).toBe(before + 1);
  });

  it("a shortcut may carry it, and none a field the form does not have", () => {
    const sc = {
      label: "Riego",
      screen: "capture-expense",
      mode: "form",
      color: null,
      values: { f_del_proyecto: huerto() },
    } as never;
    expect(() => v1.createShortcut(CALLER, sc)).toThrow("Campos que el formulario no tiene");
    giveProject();
    expect(v1.createShortcut(CALLER, sc)).toMatchObject({ label: "Riego" });
  });
});

describe("D-86 · what the money counts does not change with a name or a deletion (task 257)", () => {
  const rename = (field: string, name: string) => {
    const f = store.schema().types.t_movimiento?.fields.find((x) => x.id === field);
    if (!f) throw new Error(`no field ${field}`);
    store.applySchema(
      { op: "rename_field", type: "t_movimiento", field, key: f.key, name, label: f.label },
      { actor: "user", device: "prueba" },
    );
  };
  const read = () => {
    const s = new StoreMoney(store);
    return { movements: s.movements(), categories: s.categories(), kinds: s.categoryKinds() };
  };

  it("with its columns renamed, its totals, its categories and «Apuntar gasto» stay as they were", () => {
    const before = read();
    expect(before.movements).toHaveLength(2);
    expect(before.categories).toEqual(["ocio/cine"]);
    rename("f_amount", "Importe");
    rename("f_date", "Fecha");
    rename("f_category", "Categoría");
    expect(read()).toEqual(before);
    expect(capture({}).status).toBe("ok");
    expect(read().movements.map((m) => m.amount)).toContain(-12.5);
  });

  it("an account the owner writes his way takes the expenses still, with no second one beside it", () => {
    expect(capture({}).status).toBe("ok");
    const account = () =>
      store.schema().types.t_movimiento?.fields.find((f) => f.id === "f_account");
    const f = account() as FieldDef;
    // Only a list has names to change.
    store.applySchema(
      {
        op: "change_field_type",
        type: "t_movimiento",
        field: f.id,
        to: "select",
        options: [{ id: "o_e", name: "Efectivo", label: f.label }],
      },
      { actor: "user", device: "prueba" },
    );
    expect(capture({ concept: "Tierra" }).status).toBe("ok");
    expect(account()?.options?.map((o) => o.name)).toEqual(["Efectivo"]);
  });

  it("a category in the trash goes on being what it was: its transfers do not become spending", () => {
    const meta = { actor: "user" as const, device: "prueba" };
    const cat = createByName(
      store,
      "t_categoria",
      { title: "hucha", values: { nombre: "hucha", tipo: "otro" } },
      "prueba",
    );
    const f = store.schema().types.t_categoria?.fields.find((x) => x.name === "tipo") as FieldDef;
    store.applySchema(
      {
        op: "change_field_type",
        type: "t_categoria",
        field: f.id,
        to: "select",
        options: [{ id: "o_otro", name: "otro", label: f.label }],
      },
      meta,
    );
    store.update(cat, { [f.id]: { value: "o_otro", label: f.label } }, meta);
    createByName(
      store,
      "t_movimiento",
      { title: "A la hucha", values: { date: "2026-10-09", amount: -500, category: cat } },
      "prueba",
    );
    const spec = { id: "c1", title: "x", kind: "number", period: { kind: "this_month" } } as never;
    // What the models may see has no stamp, and is not told what was deleted.
    const { schema, get, list, entities } = store;
    const seen = new StoreMoney({ schema, get, list, entities });
    const total = (m: StoreMoney) => v1.computeOver(m, spec).total;
    expect(total(new StoreMoney(store))).toBe(357.5);
    store.remove(cat, meta);
    expect([total(new StoreMoney(store)), total(seen)]).toEqual([357.5, 357.5]);
    expect(new StoreMoney(store).movements().at(-1)?.category).toBe("hucha");
    expect(seen.movements().at(-1)?.category).toBe("transferencia/");
    // It is not offered for a new expense.
    expect(new StoreMoney(store).categories()).toEqual(["ocio/cine"]);
  });

  it("a friend's payment of a debt now in the trash is not a refund", () => {
    const meta = { actor: "user" as const, device: "prueba" };
    const link = (type: string, target: string, name: string) =>
      store.applySchema(
        {
          op: "add_field",
          type,
          field: {
            id: `f_${name}`,
            key: name,
            name,
            type: "relation",
            relation: { target, many: false },
            label: LABEL,
          },
        },
        meta,
      );
    const nota = store.schema().types.t_nota as TypeDef;
    store.applySchema(
      { op: "create_type", type: { ...nota, id: "t_deuda", key: "deuda", name: "Deudas" } },
      meta,
    );
    store.applySchema(
      {
        op: "add_field",
        type: "t_deuda",
        field: {
          id: "f_direction",
          key: "direction",
          name: "direction",
          type: "text",
          label: LABEL,
        },
      },
      meta,
    );
    link("t_deuda", "t_movimiento", "movement");
    link("t_movimiento", "t_deuda", "settles");
    const debt = createByName(
      store,
      "t_deuda",
      { title: "Debe", values: { amount: 20, status: "pagada" } },
      "prueba",
    );
    createByName(
      store,
      "t_movimiento",
      {
        title: "Me paga",
        values: { date: "2026-10-09", amount: 20, category: "ocio/cine", settles: debt },
      },
      "prueba",
    );
    const spec = { id: "c1", title: "x", kind: "number", period: { kind: "this_month" } } as never;
    const total = () => v1.computeOver(new StoreMoney(store), spec).total;
    expect(total()).toBe(357.5);
    store.remove(debt, meta);
    expect(total()).toBe(357.5);
  });

  it("a renamed category is followed by the charts and the shortcuts that name it", () => {
    const base = v1.store.charts(CALLER.account)[0] as object;
    const chart = (op: string, value: string) =>
      v1.createChart(CALLER, {
        ...base,
        id: "",
        kind: "number",
        x: null,
        split: null,
        measure: "spending",
        period: { kind: "this_month" },
        filters: [{ field: "category", op, values: [value] }],
      } as never).id;
    const all = [chart("in", "ocio/cine"), chart("prefix", "ocio/cine"), chart("in", "nada")];
    const quick = v1.createShortcut(CALLER, {
      id: "",
      label: "Cine",
      screen: "capture-expense",
      values: { category: "ocio/cine" },
      mode: "save",
      color: null,
    });
    const totals = () => {
      v1.followCategories(CALLER);
      return all.map((id) => v1.chartData(CALLER, id, null).total);
    };
    expect(totals()).toEqual([357.5, 357.5, 0]);
    const rename = (name: string) =>
      store.update(
        ids.get("registros/finanzas/categorias/ocio.md") as string,
        { f_nombre: { value: name, label: LABEL } },
        { actor: "user", device: "prueba" },
      );
    rename("ocio/pelis");
    expect(totals()).toEqual([357.5, 357.5, 0]);
    const of = () => v1.store.shortcuts(CALLER.account).find((s) => s.id === quick.id);
    expect(of()?.values.category).toBe("ocio/pelis");
    // The rename taken back: they go back with it.
    rename("ocio/cine");
    expect(totals()).toEqual([357.5, 357.5, 0]);
    expect(of()?.values.category).toBe("ocio/cine");
  });

  it("a chart of a group follows it once every category of it is called by its new name (task 277)", () => {
    const meta = { actor: "user" as const, device: "prueba" };
    const spend = (name: string, amount: number) => {
      const id = createByName(
        store,
        "t_categoria",
        { title: name, values: { nombre: name } },
        "prueba",
      );
      createByName(
        store,
        "t_movimiento",
        { title: name, values: { date: "2026-10-09", amount: -amount, category: id } },
        "prueba",
      );
      return id;
    };
    const rename = (id: string, name: string) =>
      store.update(id, { f_nombre: { value: name, label: LABEL } }, meta);
    const base = v1.store.charts(CALLER.account)[0] as object;
    const chart = (op: string, value: string) =>
      v1.createChart(CALLER, {
        ...base,
        id: "",
        kind: "number",
        x: null,
        split: null,
        measure: "spending",
        period: { kind: "this_month" },
        filters: [{ field: "category", op, values: [value] }],
      } as never).id;
    const [cafe, cena, old] = [
      spend("comida/cafe", 1),
      spend("comida/cena", 20),
      spend("comida/vieja", 300),
    ];
    const [of, not] = [chart("prefix", "comida"), chart("not_prefix", "comida")];
    const said = (id: string) => {
      v1.followCategories(CALLER);
      return [
        v1.store.charts(CALLER.account).find((s) => s.id === id)?.filters?.[0]?.values,
        v1.chartData(CALLER, id, null).total,
      ];
    };
    store.remove(old, meta);
    expect(said(of)).toEqual([["comida"], 321]);
    // Half of it renamed: it is still the group it was.
    rename(cafe, "alimentación/cafe");
    expect(said(of)).toEqual([["comida"], 320]);
    rename(cena, "alimentación/cenas fuera");
    // The one in the trash is still called by the old name, and its movements count as they did (D-86).
    expect(said(of)).toEqual([["alimentación", "comida"], 321]);
    expect(said(not)).toEqual([["alimentación", "comida"], 357.5]);
    rename(cafe, "comida/cafe");
    rename(cena, "comida/cena");
    expect(said(of)).toEqual([["comida"], 321]);
    // All of them taken into a group that was there: the chart does not become the other group's.
    store.restore(old, meta);
    for (const [id, name] of [
      [old, "vieja"],
      [cafe, "cafe"],
      [cena, "cena"],
    ] as const)
      rename(id, `ocio/${name}`);
    expect(said(of)[0]).toEqual(["comida"]);
    // Its categories gone to two new groups: neither is the one it was.
    rename(old, "comida/vieja");
    rename(cafe, "comida/cafe");
    rename(cena, "comida/cena");
    rename(old, "varios/vieja");
    rename(cafe, "varios/cafe");
    rename(cena, "salidas/cena");
    expect(said(of)[0]).toEqual(["comida"]);
    // One that went to another group before is not in the way of the rest, renamed together.
    rename(old, "comida/vieja");
    rename(cafe, "comida/cafe");
    rename(cena, "ocio/cena");
    expect(said(of)).toEqual([["comida"], 301]);
    rename(old, "alimentación/vieja");
    rename(cafe, "alimentación/cafe");
    expect(said(of)).toEqual([["alimentación"], 301]);
  });

  it("a category deleted or taken into a group: what names it follows its own rename, never another's", () => {
    const meta = { actor: "user" as const, device: "prueba" };
    const old = ids.get("registros/finanzas/categorias/ocio.md") as string;
    const rename = (name: string) =>
      store.update(old, { f_nombre: { value: name, label: LABEL } }, meta);
    const base = v1.store.charts(CALLER.account)[0] as object;
    const { id } = v1.createChart(CALLER, {
      ...base,
      id: "",
      filters: [{ field: "category", op: "in", values: ["ocio/cine"] }],
    } as never);
    const names = () => {
      v1.followCategories(CALLER);
      return v1.store.charts(CALLER.account).find((s) => s.id === id)?.filters?.[0]?.values;
    };
    // Its old name is now a group's: only a filter by group is still right with it.
    rename("ocio/cine/salas");
    expect(names()).toEqual(["ocio/cine/salas"]);
    rename("ocio/cine");
    expect(names()).toEqual(["ocio/cine"]);
    // Another one takes the name, and is deleted: the chart stays with it.
    rename("ocio/pelis");
    const other = createByName(
      store,
      "t_categoria",
      { title: "ocio/cine", values: { nombre: "ocio/cine" } },
      "prueba",
    );
    expect(names()).toEqual(["ocio/cine"]);
    store.remove(other, meta);
    expect(names()).toEqual(["ocio/cine"]);
  });

  it("the reconciliation, whose report a model reads, is told nothing of a collection inside kept from them", () => {
    const meta = { actor: "user" as const, device: "prueba" };
    const mother = store.schema().types.t_movimiento as TypeDef;
    store.applySchema(
      {
        op: "create_type",
        type: { ...mother, id: "t_medico", key: "medico", name: "Médicos", parent: "t_movimiento" },
      },
      meta,
    );
    createByName(
      store,
      "t_medico",
      { title: "Consulta", values: { date: "2026-10-08", amount: -90, category: "ocio/cine" } },
      "prueba",
    );
    const told = () => storeBook(store).movements();
    expect(told().map((n) => n.title)).toContain("Consulta");
    for (const level of ["restricted", "opaque", "private"] as const) {
      store.setAiAccess("t_medico", level, "prueba");
      expect(told().map((n) => n.title)).not.toContain("Consulta");
      expect(told()).toHaveLength(2);
    }
    // Nor the name of a category in the trash: its movement has none to say.
    store.remove(ids.get("registros/finanzas/categorias/ocio.md") as string, meta);
    expect(new Set(told().map((n) => n.fm.category))).toEqual(new Set([null]));
  });

  it("a collection of categories in the trash offers none of them", () => {
    const meta = { actor: "user" as const, device: "prueba" };
    const mother = store.schema().types.t_categoria as TypeDef;
    store.applySchema(
      {
        op: "create_type",
        type: { ...mother, id: "t_vieja", key: "vieja", name: "Viejas", parent: "t_categoria" },
      },
      meta,
    );
    createByName(store, "t_vieja", { title: "antigua", values: { nombre: "antigua" } }, "prueba");
    expect(read().categories).toEqual(["antigua", "ocio/cine"]);
    store.applySchema({ op: "archive_type", type: "t_vieja", archived: true }, meta);
    expect(read().categories).toEqual(["ocio/cine"]);
  });

  it("another column called so later is the one that is read", () => {
    rename("f_amount", "Importe viejo");
    giveProject(false, "amount");
    expect(new StoreMoney(store).movements()).toEqual([]);
  });

  it("a movement of a collection inside Movimiento counts, and open charts hear of it and of a category", () => {
    const mother = store.schema().types.t_movimiento as TypeDef;
    store.applySchema(
      {
        op: "create_type",
        type: { ...mother, id: "t_viaje", key: "viaje", name: "Viajes", parent: "t_movimiento" },
      },
      { actor: "user", device: "prueba" },
    );
    const money = new StoreMoney(store);
    const print = money.fingerprint();
    createByName(
      store,
      "t_viaje",
      { title: "Tren", values: { date: "2026-10-08", amount: -40, category: "ocio/cine" } },
      "prueba",
    );
    expect(money.movements().map((m) => m.amount)).toEqual([-57.5, -300, -40]);
    const more = money.fingerprint();
    expect(more).not.toBe(print);
    createByName(store, "t_categoria", { title: "casa/luz", values: {} }, "prueba");
    expect(money.fingerprint()).not.toBe(more);
  });
});
