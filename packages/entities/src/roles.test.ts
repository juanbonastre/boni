// Which collections keep only things to do (rules D-140 and D-173): `allTasks`, from the roles and what was chosen.
import { describe, expect, it } from "vitest";
import { label } from "./label.ts";
import { allTasks, type Roles, type Ticks, ticksOf } from "./roles.ts";
import type { FieldDef, FieldType, Schema } from "./schema.ts";

const L = label("user", "public", [{ kind: "turn", id: "t1" }]);
const field = (id: string, type: FieldType): FieldDef => ({
  ...{ id, type, name: id, label: L },
  key: id.slice(2),
});
/** A daughter has her mother's fields, with the same ids. */
const FIELDS = [
  field("f_t", "text"),
  field("f_dia", "date"),
  field("f_hora", "time"),
  field("f_fin", "time"),
  field("f_hasta", "date"),
  field("f_hecha", "checkbox"),
];
const schemaOf = (
  types: Record<string, { parent?: string; roles?: Roles; ticks?: Ticks }>,
): Schema => ({
  types: Object.fromEntries(
    Object.entries(types).map(([id, t]) => [
      id,
      {
        ...{ id, key: id, name: id, titleField: "f_t", sensitivity: "personal" as const },
        ...{ schemaVersion: 1, label: L, ...t },
        fields: FIELDS,
      },
    ]),
  ),
});
const DAY: Roles = { date: "f_dia", time: "f_hora" };
const SPAN: Roles = { ...DAY, endTime: "f_fin" };

describe("whether all that a collection keeps is something to do", () => {
  it("D-140 · it has a box and no end; with an end, it keeps events too, and with no box there are no tasks", () => {
    const s = schemaOf({
      t_tareas: { roles: { ...DAY, done: "f_hecha" } },
      t_agenda: { roles: { ...SPAN, done: "f_hecha" } },
      t_plazos: { roles: { date: "f_dia", endDate: "f_hasta", done: "f_hecha" } },
      t_citas: { roles: SPAN },
    });
    expect(Object.keys(s.types).map((t) => allTasks(s, t))).toEqual([true, false, false, false]);
  });

  it("D-140 · the daughter made for the tasks of an agenda is all tasks, though the end her mother gives comes with it", () => {
    const s = schemaOf({
      t_agenda: { roles: SPAN },
      t_tarea: { parent: "t_agenda", roles: { done: "f_hecha" } },
      t_recado: { parent: "t_tarea" },
      t_evento: { parent: "t_agenda" },
      // An end of its own beside the box: it keeps events.
      t_visita: { parent: "t_agenda", roles: { done: "f_hecha", endDate: "f_hasta" } },
      // Mother of both the box and the end: her daughters keep what she does.
      t_todo: { roles: { ...SPAN, done: "f_hecha" } },
      t_parte: { parent: "t_todo" },
    });
    const all = Object.keys(s.types).filter((t) => allTasks(s, t));
    expect(all).toEqual(["t_tarea", "t_recado"]);
  });

  it("D-173 · what was chosen of its box goes before what is worked out, down to the daughter with a box of her own", () => {
    const s = schemaOf({
      t_agenda: { roles: { ...SPAN, done: "f_hecha" }, ticks: { all: true, look: "dim" } },
      t_clase: { parent: "t_agenda" },
      t_examen: { parent: "t_agenda", ticks: { look: "plain" } },
      // Worked out again: her mother has an end and a box, so she keeps events too.
      t_suya: { parent: "t_agenda", roles: { done: "f_hecha" } },
      t_lista: { roles: { ...DAY, done: "f_hecha" }, ticks: { all: false } },
      // Its box taken away: what was chosen of it says nothing until it has one again.
      t_sin: { roles: SPAN, ticks: { all: true, look: "dim" } },
    });
    expect(Object.keys(s.types).filter((t) => allTasks(s, t))).toEqual([
      "t_agenda",
      "t_clase",
      "t_examen",
    ]);
    expect(Object.keys(s.types).map((t) => ticksOf(s, t))).toEqual([
      { all: true, look: "dim" },
      { all: true, look: "dim" },
      { all: true, look: "plain" },
      {},
      { all: false },
      {},
    ]);
  });
});
