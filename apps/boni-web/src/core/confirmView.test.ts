// What the app reads of a card's rows and of an action's icon, from the server's answer: only in the shapes it paints.
import { describe, expect, it } from "vitest";
import { iconOf, parseConfirmView } from "./agent.ts";

describe("a card's rows (task 95)", () => {
  const row = (extra: Record<string, unknown>) => ({
    arg: "proposals.0",
    role: "proposal",
    value: "Cena con Ejemplo",
    integrity: "external",
    sources: ["model"],
    marks: [],
    ...extra,
  });
  const view = (extra: Record<string, unknown>) =>
    parseConfirmView({ tool: "inbox.accept", title: "Aceptar", rows: [row(extra)] })?.rows[0];

  it("a proposal of the Bandeja keeps its day and time, only as a day and an hour", () => {
    expect(view({ when: { day: "2026-11-20", start: "21:30" } })?.when).toEqual({
      day: "2026-11-20",
      start: "21:30",
    });
    expect(view({ when: { day: "2026-11-20", start: "mañana" } })?.when).toEqual({
      day: "2026-11-20",
    });
    expect(view({ when: { day: "el jueves" } })?.when).toBeUndefined();
    expect(view({ when: "2026-11-20" })?.when).toBeUndefined();
  });

  it("D-128 · a new collection's columns, all of them or none, so that a card never shows only some", () => {
    const columns = [
      { name: "Bodega", type: "text" },
      { name: "Color", type: "select", options: ["Tinto", "Blanco"], other: 1 },
    ];
    expect(view({ columns })?.columns).toEqual([
      { name: "Bodega", type: "text" },
      { name: "Color", type: "select", options: ["Tinto", "Blanco"] },
    ]);
    const many = Array.from({ length: 200 }, (_, i) => `n${i}`);
    const long = [{ name: "Color", type: "select", options: many }];
    expect(view({ columns: long })?.columns).toEqual(long);
    for (const bad of [[...columns, { name: "Año" }], [...columns, "Año"], [], "Bodega: text"])
      expect(view({ columns: bad })?.columns).toBeUndefined();
  });

  it("what a run's proposal would change, only as names, counts and titles (task 256)", () => {
    const count = { collection: "tareas", name: "Tareas", action: "update", n: 2 };
    expect(
      view({
        asks: { name: "Ordenar", counts: [count, { ...count, action: "run" }], rows: ["Una", 3] },
      })?.asks,
    ).toEqual({ name: "Ordenar", counts: [count], rows: ["Una"] });
    expect(view({ asks: "todo" })?.asks).toBeUndefined();
  });

  it("a field asked for and given no value, only as the server says it (AU-142)", () => {
    expect(view({ value: "", empty: true })).toMatchObject({ value: "", empty: true });
    expect(view({ value: "", empty: "sí" })?.empty).toBeUndefined();
  });

  it("a calendar named beside its id", () => {
    expect(
      view({ arg: "calendar", role: "option", value: "c_01", detail: "Viajes" }),
    ).toMatchObject({ value: "c_01", detail: "Viajes" });
  });
});

describe("an action's icon", () => {
  it("is a name of an icon, never markup or a path", () => {
    expect(iconOf("CalendarX")).toBe("CalendarX");
    expect(iconOf("<svg/>")).toBeNull();
    expect(iconOf("../x")).toBeNull();
    expect(iconOf(3)).toBeNull();
  });
});
