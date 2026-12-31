import { leaf, rec } from "@boni/agent";
import { label } from "@boni/entities";
import { openUserStore, type ProposalRow } from "@boni/store";
import { describe, expect, it } from "vitest";
import { corrected, intoOf, linkOf, mergeInto } from "./proposalEdits.ts";
import { TIME_AREA } from "./proposalReading.ts";
import { seed } from "./seed.test-util.ts";

describe("a proposal accepted linked to an external event (task 51)", () => {
  it("takes the event's id as the calendar app writes it, nothing else", () => {
    expect(linkOf({ title: "x" })).toEqual({ id: null });
    expect(linkOf(undefined)).toEqual({ id: null });
    expect(linkOf({ link: "ext:campus:u1" })).toEqual({ id: "ext:campus:u1" });
    expect(linkOf({ link: "ext:campus:taller@example.com~20348" })).toEqual({
      id: "ext:campus:taller@example.com~20348",
    });
    expect(linkOf({ link: "u1" })).toEqual({ error: "bad-link" });
    expect(linkOf({ link: "ext:campus:" })).toEqual({ error: "bad-link" });
    expect(linkOf({ link: 7 })).toEqual({ error: "bad-link" });
    expect(linkOf({ link: "ext:a b:c" })).toEqual({ error: "bad-link" });
  });
});

describe("what counts as correcting a proposal (docs/fiabilidad.md §3.3)", () => {
  it("a value or the collection changed does; the time Boni suggested, «Ya lo hice» and «Enlazar» do not", () => {
    const store = openUserStore(":memory:");
    seed(
      store,
      [
        {
          key: "tarea",
          name: "Tareas",
          folder: "tareas/",
          fields: { dia: "date", hecha: "checkbox" },
        },
      ],
      {},
    );
    const hecha = store.schema().types.t_tarea?.fields.find((f) => f.key === "hecha")?.id as string;
    store.applySchema(
      { op: "set_roles", type: "t_tarea", roles: { done: hecha } },
      { actor: "user" },
    );
    store.journal.addDecision({
      id: "d1",
      run: "r1",
      area: TIME_AREA,
      cost: "A",
      p: 1,
      outcome: "do",
      detail: { proposal: "p1", start: "10:00", end: "11:00", startKey: "hora", endKey: "fin" },
      at: 1,
    });
    const was = (edits: ProposalRow["edits"]) =>
      corrected(store, {
        id: "p1",
        run: "r1",
        view: { rows: [{ arg: "type", value: "tarea" }] },
        edits,
      } as ProposalRow);
    const value = (key: string, from: unknown, to: unknown) =>
      was({ values: { [key]: { from, to } } });
    expect(was(null)).toBe(false);
    expect(was({ values: {} })).toBe(false);
    expect(
      was({ values: { hora: { from: null, to: "10:00" }, fin: { from: null, to: "11:00" } } }),
    ).toBe(false);
    expect(value("hecha", null, true)).toBe(false);
    expect(value("enlace", null, "ext:campus:u1")).toBe(false);
    expect(value("hora", null, "12:30")).toBe(true);
    expect(value("dia", "2026-11-21", "2026-11-22")).toBe(true);
    expect(value("dia", "2026-11-21", null)).toBe(true);
    expect(value("title", "Revisar el acta", "Revisar el acta del martes")).toBe(true);
    // One of them beside a real correction does not hide it.
    expect(
      was({ values: { hecha: { from: null, to: true }, dia: { from: "2026-11-21", to: null } } }),
    ).toBe(true);
    expect(was({ type: { from: "tarea", to: "evento" } })).toBe(true);
    expect(was({ into: "e_01abcdef" })).toBe(true);
  });
});

describe("a proposal accepted as the same thing as a record («Es el mismo», task 58)", () => {
  const L = label("user", "personal", []);
  const RAW = {
    id: "docencia",
    name: "Docencia",
    folder: "agenda/docencia",
    account: "Agenda",
    color: "#60a5fa",
    columns: [
      { id: "title", name: "Título", type: "text" },
      { id: "date", name: "Fecha", type: "date" },
      { id: "startTime", name: "Hora de inicio", type: "time" },
      { id: "endTime", name: "Hora de fin", type: "time" },
      { id: "note", name: "Nota", type: "text" },
    ],
    mapping: {
      title: "title",
      when: { kind: "split", date: "date", startTime: "startTime", endTime: "endTime" },
    },
  };
  it("takes a record's id, nothing else", () => {
    expect(intoOf({ title: "x" })).toEqual({ id: null });
    expect(intoOf(undefined)).toEqual({ id: null });
    expect(intoOf({ into: "e_01abcdef" })).toEqual({ id: "e_01abcdef" });
    expect(intoOf({ into: "ghost:p1" })).toEqual({ error: "bad-into" });
    expect(intoOf({ into: 7 })).toEqual({ error: "bad-into" });
  });
  it("only what the record lacks goes into it: its title and day stay, its empty fields take the proposal's", () => {
    const store = openUserStore(":memory:");
    seed(
      store,
      [{ key: "docencia", name: "Docencia", folder: "agenda/docencia/", calendar: RAW }],
      {
        "agenda/docencia/2026-10-28 Quedada.md":
          '---\ntitle: "Quedada cafe"\ndate: "2026-10-28"\nstartTime: "16:00"\nendTime:\nnote:\n---\n',
      },
    );
    const r = store.list("t_docencia")[0];
    if (!r) throw new Error("no record");
    const p = {
      args: {
        values: {
          type: leaf("docencia", L),
          values: rec(
            {
              title: leaf("Tomar café con Ana", L),
              date: leaf("2026-10-28", L),
              starttime: leaf("16:00", L),
              endtime: leaf("17:00", L),
              note: leaf("Con Ana", L),
              other: leaf("x", L),
            },
            L,
          ),
        },
      },
    } as unknown as ProposalRow;
    expect(mergeInto(store, p, r.entity.id, {})).toEqual({
      values: {
        title: null,
        date: null,
        starttime: null,
        endtime: "17:00",
        note: "Con Ana",
        other: null,
      },
    });
    // The owner's own correction of a field counts, if the record lacks it; a field he cleared is left out. (The keys are
    // the collection's, as the schema gives them: lowercase.)
    expect(
      mergeInto(store, p, r.entity.id, { note: "Con Ana y Luis", endtime: null }),
    ).toMatchObject({
      values: { note: "Con Ana y Luis", endtime: null },
    });
    expect(mergeInto(store, p, "e_nadie", {})).toEqual({ error: "no-such-record" });
    store.close();
  });
});
