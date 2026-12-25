import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { Row } from "./collections.ts";
import {
  type CollectionDef,
  defsToModel,
  makeModel,
  makeProjector,
  parseCollectionDef,
  parseNote,
  validateModel,
  withMovedRowProperties,
  withNewRowProperties,
} from "./index.ts";

// A definition note as it would sit in the vault (all data invented).
const definitionNote = `---
type: wiki
summary: Definition of the "Docencia" calendar collection.
collection:
  id: docencia
  name: Docencia
  folder: agenda/docencia
  account: Agenda
  color: "#60a5fa"
  tz: Europe/Madrid
  columns:
    - { id: title, name: Título, type: text }
    - { id: date, name: Fecha, type: date }
    - { id: startTime, name: Hora de inicio, type: time }
    - { id: endTime, name: Hora de fin, type: time }
    - { id: endDate, name: Fecha de fin, type: date }
    - { id: allDay, name: Todo el día, type: checkbox }
    - { id: timezone, name: Zona horaria, type: text }
    - { id: completed, name: Hecha, type: checkbox }
    - { id: location, name: Lugar, type: text }
    - { id: estimate_h, name: Estimación (h), type: number }
  mapping:
    title: title
    location: location
    when: { kind: split, date: date, startTime: startTime, endTime: endTime, endDate: endDate, allDay: allDay, timezone: timezone }
    task: { column: completed }
  newNote:
    name: "{date} {title}"
    body: "Area: [[docencia]]\\n\\n## Notas\\n"
---
Notes live in agenda/docencia.
`;

/** The definition a note's properties hold, as plain data. */
const inNote = (text: string) =>
  (parse(text.split("---\n")[1] ?? "") as { collection: Record<string, unknown> }).collection;
/** A row with the properties and the text of a note. */
function noteRow(def: CollectionDef, id: string, text: string): Row {
  const { values, body } = parseNote(text);
  return { id, collectionId: def.id, values, body, created: 1, updated: 1 };
}

function load(text = definitionNote): CollectionDef {
  const r = parseCollectionDef(inNote(text));
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.def;
}

describe("collection definitions", () => {
  it("are read from the properties of a note, nested maps included", () => {
    const def = load();
    expect(def).toMatchObject({
      id: "docencia",
      folder: "agenda/docencia",
      account: "Agenda",
      color: "#60a5fa",
      tz: "Europe/Madrid",
      newNote: { name: "{date} {title}", body: "Area: [[docencia]]\n\n## Notas\n" },
    });
    expect(def.columns).toHaveLength(10);
    expect(def.mapping.when).toMatchObject({ kind: "split", date: "date", endDate: "endDate" });
    expect(def.mapping.task).toEqual({ column: "completed" });
    // The flat reader leaves the nested map out; the definition reader sees it.
    expect(parseNote(definitionNote).values.collection).toBeUndefined();
  });

  it("explain what is wrong instead of failing silently", () => {
    const bad = (patch: object) => parseCollectionDef({ ...inNote(definitionNote), ...patch });
    expect(bad({ id: "Docencia" })).toMatchObject({ ok: false });
    expect(bad({ color: "blue" })).toMatchObject({ ok: false });
    expect(bad({ folder: "../private" })).toMatchObject({ ok: false });
    expect(bad({ columns: [{ id: "title", name: "T", type: "wat" }] })).toMatchObject({
      ok: false,
    });
    const missing = bad({ mapping: { title: "nope", when: { kind: "split", date: "date" } } });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.join(" ")).toContain('column "nope" does not exist');
    expect(parseCollectionDef(null)).toMatchObject({ ok: false });
  });

  it("build collections, read-only calendar views and sidebar accounts", () => {
    const def = load();
    const m = defsToModel(
      [def, { ...def, id: "planes", name: "Planes", folder: "agenda/planes" }],
      {
        readOnly: true,
      },
    );
    expect(m.collections.map((c) => c.name)).toEqual(["Docencia", "Planes"]);
    expect(m.views.every((v) => v.readOnly === true)).toBe(true);
    expect(m.accounts).toEqual([{ id: "acc-agenda", name: "Agenda", email: "Agenda" }]);
    expect(validateModel(m.collections, m.views).filter((i) => i.severity === "error")).toEqual([]);
    expect(defsToModel([def], { readOnly: false }).views[0]?.readOnly).toBeUndefined();
  });
});

describe("notes as rows", () => {
  const def = load();
  const m = defsToModel([def], { readOnly: false });
  const model = makeModel(m.collections, m.views, { defaultTz: "Europe/Madrid" });

  const row = (id: string, text: string) => noteRow(def, id, text);

  it("keep every property and become events through the mapping", () => {
    const r = row(
      "agenda/docencia/2026-12-22 Clase de ejemplo.md",
      '---\ntitle: "Clase de ejemplo"\ndate: "2026-12-22"\nstartTime: "09:30"\nendTime: "10:30"\ntimezone: "Europe/Madrid"\nnotion_id: "abc"\ncompleted:\n---\nArea: [[docencia]]\n',
    );
    expect(r.id).toBe("agenda/docencia/2026-12-22 Clase de ejemplo.md");
    expect(r.values.notion_id).toBe("abc");
    const ev = makeProjector(model).event(r);
    expect(ev?.title).toBe("Clase de ejemplo");
    expect(ev?.isTask).toBe(false);
    expect(ev?.props).toEqual({});
    expect(ev?.when.kind).toBe("timed");
  });

  it("read tasks and all-day notes the way the vault writes them", () => {
    const task = makeProjector(model).event(
      row(
        "agenda/docencia/t.md",
        '---\ntitle: "Entregar"\ndate: "2026-11-02"\nallDay: true\ncompleted: false\nestimate_h: 1.5\n---\n',
      ),
    );
    expect(task).toMatchObject({ isTask: true, done: false, props: { estimate_h: 1.5 } });
    expect(task?.when.kind).toBe("allday");
  });
});

describe("properties of new notes (decided 2026-10-22: the area is a property)", () => {
  const def = (id: string, area?: string) => {
    const r = parseCollectionDef({
      id,
      name: id,
      folder: `agenda/${id}`,
      account: "Agenda",
      color: "#60a5fa",
      columns: [
        { id: "title", name: "Título", type: "text" },
        { id: "date", name: "Fecha", type: "date" },
      ],
      mapping: { title: "title", when: { kind: "split", date: "date" } },
      newNote: {
        name: "{date} {title}",
        body: "## Notas\n",
        ...(area ? { properties: { area } } : {}),
      },
    });
    if (!r.ok) throw new Error(r.errors.join("; "));
    return r.def;
  };

  it("a definition's newNote.properties go to every new row; moving a row swaps them", () => {
    const docencia = def("docencia", "[[docencia]]");
    const planes = def("planes", "[[planes]]");
    expect(docencia.newNote?.properties).toEqual({ area: "[[docencia]]" });
    expect(withNewRowProperties({ title: "Clase" }, docencia)).toEqual({
      title: "Clase",
      area: "[[docencia]]",
    });
    expect(withNewRowProperties({ title: "Clase", area: "[[otra]]" }, docencia).area).toBe(
      "[[otra]]",
    );
    expect(withMovedRowProperties({ area: "[[docencia]]" }, docencia, planes).area).toBe(
      "[[planes]]",
    );
    expect(withMovedRowProperties({ area: "[[a-mano]]" }, docencia, planes).area).toBe(
      "[[a-mano]]",
    );
    expect(withMovedRowProperties({ area: "[[docencia]]" }, docencia, def("sin")).area).toBeNull();
    expect(
      parseCollectionDef({ ...docencia, newNote: { name: "x", properties: { area: { no: 1 } } } })
        .ok,
    ).toBe(false);
  });
});

describe("series in a definition", () => {
  it("reads mapping.series and keeps its columns out of the free properties", () => {
    const text = definitionNote
      .replace(
        "    - { id: estimate_h, name: Estimación (h), type: number }\n",
        "    - { id: estimate_h, name: Estimación (h), type: number }\n    - { id: series, name: Serie, type: text }\n    - { id: series_rule, name: Regla, type: text }\n",
      )
      .replace(
        "    task: { column: completed }\n",
        "    task: { column: completed }\n    series: { id: series, rule: series_rule }\n",
      );
    const def = load(text);
    expect(def.mapping.series).toEqual({ id: "series", rule: "series_rule" });
    const { collections, views } = defsToModel([def], { readOnly: false });
    const model = makeModel(collections, views);
    const ev = makeProjector(model).event(
      noteRow(
        def,
        "agenda/docencia/a.md",
        '---\ntitle: "X"\ndate: "2026-12-22"\nseries: "s-1"\nseries_rule: "FREQ=DAILY"\n---\n',
      ),
    );
    expect(ev?.series?.id).toBe("s-1");
    expect(ev?.props).toEqual({});
  });
});
