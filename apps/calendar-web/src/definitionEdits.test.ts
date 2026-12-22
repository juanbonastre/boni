import type { CalendarView, Collection, PropertyDef } from "@boni/calendar";
import { describe, expect, it } from "vitest";
import {
  type DefinitionEdit,
  type Definitions,
  freeName,
  sameForms,
  schemaEdit,
  withEdits,
} from "./definitionEdits.ts";

const AULA: PropertyDef = { id: "p-aula", name: "Aula", type: "text" };
const GRUPO: PropertyDef = {
  id: "p-grupo",
  name: "Grupo",
  type: "select",
  options: [{ id: "o-a", label: "A", color: "#22aa55" }],
};
const path = [{ id: "docencia", name: "Docencia", field: "f_tipo", fieldName: "Tipo" }];
const view = (id: string, split = false): CalendarView => ({
  id,
  collectionId: id,
  accountId: "agenda",
  color: "#60a5fa",
  visible: true,
  mapping: { title: "title", when: { kind: "split", date: "date" } },
  ...(split ? { path } : {}),
});
const coll = (id: string): Collection => ({
  id,
  name: id,
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "hora", name: "Hora", type: "time" },
    AULA as Collection["columns"][number],
  ],
});
const src = (): Definitions => ({
  collections: ["docencia--clase", "docencia--tutoria", "planes"].map(coll),
  views: [view("docencia--clase", true), view("docencia--tutoria", true), view("planes")],
});
const columns = (s: Definitions, id: string) =>
  s.collections.find((c) => c.id === id)?.columns ?? [];
const edited = (calendar: string, ...edits: DefinitionEdit[]) =>
  withEdits(
    src(),
    edits.map((edit) => ({ calendar, edit })),
  );

describe("the edits of a calendar's definition (task 210)", () => {
  it("only what changed is sent: a property added whole, one changed by its part, one taken out by its id", () => {
    // «Hora» is a time the editor shows as a text: untouched, it is not in the edit.
    const hora: PropertyDef = { id: "hora", name: "Hora", type: "text" };
    expect(schemaEdit([hora, AULA], [hora, AULA])).toEqual({});
    expect(schemaEdit([hora], [hora, GRUPO])).toEqual({ set: [GRUPO] });
    expect(schemaEdit([hora, AULA], [hora, { ...AULA, name: "Sala" }])).toEqual({
      set: [{ id: "p-aula", name: "Sala" }],
    });
    expect(schemaEdit([AULA], [{ ...AULA, type: "select", options: [] }])).toEqual({
      set: [{ id: "p-aula", type: "select", options: [] }],
    });
    expect(schemaEdit([hora, AULA], [hora])).toEqual({ remove: ["p-aula"] });
    const options = [{ id: "o-a", label: "Mañana", color: "#22aa55" }];
    expect(schemaEdit([GRUPO], [{ ...GRUPO, options }])).toEqual({
      set: [{ id: "p-grupo", options }],
    });
  });

  it("an edit shows on every calendar of its split, its colour only on its own, and leaves the others as the same objects", () => {
    const was = src();
    const edit = { set: [GRUPO], remove: ["p-aula"], external: "x" };
    const s = withEdits(was, [{ calendar: "docencia--clase", edit }]);
    for (const id of ["docencia--clase", "docencia--tutoria"]) {
      expect(columns(s, id).map((c) => c.id)).toEqual(["title", "date", "hora", "p-grupo"]);
      expect(s.views.find((v) => v.id === id)?.mapping.external).toBe("x");
    }
    expect(s.collections[2]).toBe(was.collections[2]);
    expect(s.views[2]).toBe(was.views[2]);
    expect(was).toEqual(src());
    const c = edited("docencia--clase", { color: "#22aa55" });
    expect(c.views.map((v) => v.color)).toEqual(["#22aa55", "#60a5fa", "#60a5fa"]);
    expect(edited("nada", { name: "X" })).toEqual(src());
  });

  it("the edits on their way go one on top of the other; a type that is no list drops its options", () => {
    const s = edited(
      "planes",
      { name: "Viajes" },
      { set: [GRUPO] },
      { set: [{ id: "p-aula", name: "Sala" }] },
      { set: [{ id: "p-grupo", type: "number" }] },
    );
    expect(s.collections[2]?.name).toBe("Viajes");
    expect(columns(s, "planes").slice(3)).toEqual([
      { id: "p-aula", name: "Sala", type: "text" },
      { id: "p-grupo", name: "Grupo", type: "number" },
    ]);
  });

  it("the rows change form with a column or the mapping, never with a name, a colour, the field a first value made or a value more of a split", () => {
    const change = (f: (d: Definitions) => unknown) => {
      const d = structuredClone(src());
      f(d);
      return sameForms(src(), d);
    };
    const first = (d: Definitions) => d.collections[2] as Collection;
    const column = (d: Definitions) => first(d).columns[3] as Collection["columns"][number];
    const own = (d: Definitions) => d.views[2] as CalendarView;
    expect(change((d) => Object.assign(first(d), { name: "Viajes" }))).toBe(true);
    expect(change((d) => Object.assign(own(d), { color: "#22aa55" }))).toBe(true);
    expect(change((d) => Object.assign(own(d), { visible: false }))).toBe(true);
    expect(change((d) => Object.assign(column(d), { field: true }))).toBe(true);
    expect(change((d) => first(d).columns.reverse())).toBe(true);
    expect(
      change((d) => {
        d.views.push(view("docencia--sin", true));
        d.collections.push(coll("docencia--sin"));
      }),
    ).toBe(true);

    expect(change((d) => Object.assign(column(d), { name: "Sala" }))).toBe(false);
    expect(change((d) => Object.assign(column(d), { type: "number" }))).toBe(false);
    expect(change((d) => Object.assign(column(d), { options: GRUPO.options ?? [] }))).toBe(false);
    expect(change((d) => first(d).columns.pop())).toBe(false);
    expect(change((d) => Object.assign(own(d).mapping, { external: "p-aula" }))).toBe(false);
    // A calendar more, one less, or one split: the rows are of other calendars.
    expect(change((d) => d.views.pop())).toBe(false);
    expect(
      change((d) => Object.assign(own(d), { path: [{ ...path[0], id: "planes" } as never] })),
    ).toBe(false);
  });

  it("a name taken gets a number", () => {
    expect(freeName("Sin título", ["Aula"])).toBe("Sin título");
    expect(freeName("Sin título", ["sin título", "Sin título 2"])).toBe("Sin título 3");
  });
});
