import { randomUUID } from "node:crypto";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createByName } from "../byName.ts";
import { openDb } from "../db.ts";
import { seed } from "../seed.test-util.ts";
import { captureScreen } from "./capture.ts";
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
        fields: { date: "date", category: { type: "relation", to: "categoria" } },
      },
      { key: "nota", name: "Nota", folder: "" },
    ],
    NOTES,
  );
  v1 = new V1Service({
    store: new V1Store(openDb(":memory:")),
    tz: "Europe/Madrid",
    writable: true,
    now: () => Date.UTC(2026, 9, 19, 10),
    moneyOf: () => new StoreMoney(store),
    intoBoni: (_account, movement, device) => createByName(store, "t_movimiento", movement, device),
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
