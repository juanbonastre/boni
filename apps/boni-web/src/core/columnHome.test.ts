/** (test) Where a column is changed: at the collection it is of, never at a daughter that inherits it. */
import { describe, expect, it } from "vitest";
import { columnHome, type DataType } from "./agent.ts";

const type = (id: string, parent?: string): DataType => ({
  id,
  name: id,
  icon: "",
  titleField: "f_titulo",
  count: 0,
  level: "visible",
  rules: [],
  rowUi: { open: false, hidden: [], related: false, folded: [], widths: {}, views: [] },
  ...(parent ? { parent } : {}),
  fields: [
    {
      id: "f_estado",
      name: "Estado",
      type: "select",
      options: [],
      ...(parent ? { inherited: true } : {}),
    },
    ...(parent ? [{ id: `f_${id}`, name: "Suya", type: "select", options: [] }] : []),
  ],
});
const TYPES = [type("agenda"), type("tarea", "agenda"), type("examen", "tarea")];

describe("a column's home", () => {
  it("is the mother it comes from, however far up, and its own collection for its own", () => {
    expect(columnHome(TYPES, "agenda", "f_estado")?.id).toBe("agenda");
    expect(columnHome(TYPES, "examen", "f_estado")?.id).toBe("agenda");
    expect(columnHome(TYPES, "examen", "f_examen")?.id).toBe("examen");
    expect(columnHome(TYPES, "nada", "f_estado")).toBeUndefined();
  });
});
