import { describe, expect, it } from "vitest";
import { formatNote, parseNote } from "./index.ts";

// Invented notes shaped like the ones Full Calendar writes.
const timed = `---
title: "Clase de ejemplo 3"
date: "2026-12-22"
startTime: "09:30"
endTime: "10:30"
timezone: "Europe/Madrid"
location: "Aula 8"
project: "[[proyecto-ejemplo]]"
notion_project: ["Proyecto de ejemplo"]
notion_id: "00000000-0000-0000-0000-000000000000"
---
Area: [[docencia]]

## Notas
`;

const task = `---
title: "Llamar al banco"
date: "2026-11-02"
# kept as it is
allDay: true
completed:
estimate_h: 0.5
---
Area: [[gestiones]]
`;

describe("parseNote", () => {
  it("reads scalars, lists and the body", () => {
    const n = parseNote(timed);
    expect(n.hasFrontmatter).toBe(true);
    expect(n.error).toBeUndefined();
    expect(n.values).toMatchObject({
      title: "Clase de ejemplo 3",
      date: "2026-12-22",
      startTime: "09:30",
      project: "[[proyecto-ejemplo]]",
      notion_project: ["Proyecto de ejemplo"],
    });
    expect(n.body).toBe("Area: [[docencia]]\n\n## Notas\n");
  });

  it("reads empty values as null, booleans and numbers as such", () => {
    const n = parseNote(task);
    expect(n.values.completed).toBeNull();
    expect(n.values.allDay).toBe(true);
    expect(n.values.estimate_h).toBe(0.5);
  });

  it("handles notes without properties, with empty ones and with broken ones", () => {
    expect(parseNote("just text\n")).toEqual({
      values: {},
      body: "just text\n",
      hasFrontmatter: false,
    });
    expect(parseNote("---\n---\nbody")).toEqual({ values: {}, body: "body", hasFrontmatter: true });
    const bad = parseNote("---\ntitle: [unclosed\n---\nbody");
    expect(bad.error).toBeTruthy();
    expect(bad.body).toBe("body");
  });

  it("leaves nested maps out of the values", () => {
    const n = parseNote('---\ntitle: "X"\nmeta:\n  a: 1\n---\n');
    expect(n.values).toEqual({ title: "X" });
  });

  it("reads CRLF notes", () => {
    const n = parseNote('---\r\ntitle: "X"\r\n---\r\nbody\r\n');
    expect(n.values.title).toBe("X");
    expect(n.body).toBe("body\r\n");
  });
});

describe("formatNote", () => {
  it("writes properties in the given order, then the rest, then the body", () => {
    const text = formatNote(
      { completed: false, title: "Tarea", date: "2026-11-02", extra: 3 },
      "Area: [[gestiones]]\n",
      ["title", "date", "completed"],
    );
    expect(text).toBe(
      '---\ntitle: "Tarea"\ndate: "2026-11-02"\ncompleted: false\nextra: 3\n---\nArea: [[gestiones]]\n',
    );
    expect(parseNote(text).values).toEqual({
      title: "Tarea",
      date: "2026-11-02",
      completed: false,
      extra: 3,
    });
  });

  it("makes a note with only a body", () => {
    expect(formatNote({}, "hola\n")).toBe("---\n---\nhola\n");
  });
});
