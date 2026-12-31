// What the app takes of the events of his external calendars in the server's answers (task 386).
import { describe, expect, it } from "vitest";
import { parseOutside, parseToday, saidToday } from "./agent.ts";

const EVENT = "ext:ext-ocio:concierto@example.com";

describe("an event of an external calendar", () => {
  it("386 · in «Hoy» it is read with its calendar and no box, whatever the answer says of one, and a widget keeps it so", () => {
    const item = { id: EVENT, collection: "Conciertos", title: "Concierto", start: "20:00" };
    const said = parseToday({
      items: [
        { ...item, external: true, task: true, done: true, doneField: "f_hecha" },
        // Of neither a collection nor a calendar: nothing opens it.
        { ...item, id: "r1" },
      ],
      total: 2,
      missing: ["Festivos", 3],
    });
    expect(said.items).toHaveLength(1);
    expect(said.items[0]).toMatchObject({ ...item, external: true, task: false, doneField: null });
    expect(said.missing).toEqual(["Festivos"]);
    expect(parseToday(JSON.parse(JSON.stringify(saidToday(said))))).toEqual(said);
  });

  it("386 · a server that says nothing of them is not one with none left to come", () => {
    expect(parseToday({ items: [] }).missing).toBeNull();
    expect(parseToday({ items: [], missing: [] }).missing).toEqual([]);
    expect(parseOutside({ rows: [] })).toEqual({ external: [], missing: [] });
  });

  it("386 · «Buscar» takes one with its day, and none without", () => {
    const found = { id: EVENT, title: "Concierto", calendar: "Conciertos", day: "2026-12-30" };
    expect(
      parseOutside({ external: [found, { ...found, day: "ayer" }, null], missing: ["Festivos"] }),
    ).toEqual({ external: [{ ...found, start: null, inTitle: false }], missing: ["Festivos"] });
  });
});
