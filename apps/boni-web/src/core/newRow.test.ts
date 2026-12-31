/** What the form of a new record starts with (D-144): what the row would have started with, by the form's own fields. */
import { describe, expect, it } from "vitest";
import type { DataField, DataType } from "./agent.ts";
import type { FormComponent, FormField } from "./contract.ts";
import { formStart } from "./newRow.ts";

const column = (id: string, type: string, extra: Partial<DataField> = {}) =>
  ({ id, key: id.slice(2), name: id, type, ...extra }) as DataField;
const TYPE = {
  id: "t_x",
  name: "X",
  fields: [
    column("f_date", "date"),
    column("f_amount", "number"),
    column("f_account", "select", { options: [{ id: "o1", name: "Efectivo" }] }),
    column("f_category", "relation", { relation: { target: "t_c", many: false } }),
    column("f_people", "relation", { relation: { target: "t_p", many: true } }),
    column("f_trip", "relation", { relation: { target: "t_t", many: false } }),
    column("f_concept", "text"),
    column("f_status", "text"),
  ],
} as unknown as DataType;
const field = (id: string, type: string, extra = {}) =>
  ({ id, label: id, type, ...extra }) as FormField;
const FORM = {
  type: "form",
  id: "x",
  submit: { action: "a", label: "b" },
  fields: [
    field("kind", "choice", { options: [{ value: "gasto", label: "Gasto" }] }),
    field("amount", "amount"),
    field("account", "choice", { options: [{ value: "efectivo", label: "Efectivo" }] }),
    field("category", "choice", { source: "categories" }),
    field("people", "multi_choice", { source: "people" }),
    field("f_trip", "choice", { source: "link-f_trip" }),
    field("concept", "text"),
    field("date", "date"),
  ],
} as FormComponent;
const OPTIONS = {
  categories: [{ value: "bebida/cafe", label: "bebida/cafe" }],
  people: [{ value: "e_ana", label: "Ana" }],
};
const NAMES: Record<string, string> = { e_cafe: "bebida/cafe", e_old: "ya no está" };
const start = (row: Parameters<typeof formStart>[2]) =>
  formStart(FORM, TYPE, row, OPTIONS, (id) => NAMES[id]);

describe("D-144 · what the form of a new record starts with", () => {
  it("each field takes its column's value: a day, a list's by its name, a record by its name or its id", () => {
    expect(
      start({
        f_date: "2026-12-24",
        f_account: "o1",
        f_category: "e_cafe",
        f_people: ["e_ana"],
        f_trip: "e_viaje",
        f_concept: "Taxi",
      }),
    ).toEqual({
      date: "2026-12-24",
      account: "efectivo",
      category: "bebida/cafe",
      people: ["e_ana"],
      f_trip: "e_viaje",
      concept: "Taxi",
    });
  });
  it("an amount, what the form does not ask and what it does not offer are left out", () => {
    expect(start({ f_amount: 14.5, f_status: "pendiente", f_category: "e_old" })).toEqual({});
    expect(start({ f_people: ["e_otra"], f_account: null })).toEqual({});
  });
});
