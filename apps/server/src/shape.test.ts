// A collection whose shape changes with rows in it (docs/clases.md §2.5, D-12): moved inside another or out, a row moved
// to another, a column changed or deleted, and all of it undone. What each row says is what it said, or the change is
// refused saying why.
import { label } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, expect, it } from "vitest";
import { auditRow } from "./audit.ts";
import {
  addColumn,
  changeColumn,
  createCollection,
  DataError,
  moveCollection,
  moveRow,
  removeColumn,
  restoreColumn,
  updateRow,
} from "./data.ts";

const L = label("user", "public", [{ kind: "user-edit", id: "portatil" }]);
const hand = { actor: "user", device: "portatil" } as const;
let s: UserStore;
beforeEach(() => {
  s = openUserStore(":memory:");
});
afterEach(() => s.close());

const collection = (name: string) => createCollection(s, { name }, "portatil").id;
const column = (type: string, name: string, kind: string, options?: string[]) =>
  addColumn(
    s,
    type,
    { name, type: kind, ...(options ? { options: options.map((o) => ({ name: o })) } : {}) },
    "portatil",
  ).id;
const def = (type: string) => {
  const t = s.schema().types[type];
  if (!t) throw new Error(`no ${type}`);
  return t;
};
const live = (type: string) => def(type).fields.filter((f) => !f.archived);
const field = (type: string, name: string) => {
  const f = live(type).find((x) => x.name === name);
  if (!f) throw new Error(`no ${name}`);
  return f;
};
/** The options of a column with some of them called otherwise: the same ids. */
const renamed = (type: string, name: string, to: Record<string, string>) =>
  changeColumn(s, type, field(type, name).id, {
    options: (field(type, name).options ?? []).map((o) => ({
      id: o.id,
      name: to[o.name] ?? o.name,
    })),
  });
/** A row from what each column says, a list's by its option's name. */
const values = (type: string, says: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(says).map(([name, v]) => {
      const f = field(type, name);
      return [f.id, f.options?.find((o) => o.name === v)?.id ?? v];
    }),
  );
const row = (type: string, says: Record<string, unknown>) =>
  s.create(
    type,
    Object.fromEntries(
      Object.entries(values(type, says)).map(([f, value]) => [f, { value, label: L }]),
    ),
    hand,
  ).entity.id;
const write = (id: string, says: Record<string, unknown>) =>
  updateRow(s, id, values(s.get(id)?.entity.type ?? "", says), "portatil");
/** What a row says, column by column, as its table shows it. */
const says = (id: string) => {
  const e = s.get(id)?.entity;
  if (!e) throw new Error("no row");
  return Object.fromEntries(
    live(e.type).flatMap((f) => {
      const v = e.values[f.id] ?? null;
      const named = (x: unknown) => f.options?.find((o) => o.id === x)?.name ?? `?${x}`;
      return v === null ? [] : [[f.name, f.options ? [v].flat().map(named).join(", ") : v]];
    }),
  );
};
const refused = (f: () => unknown) => {
  const before = s.version();
  try {
    f();
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    expect(s.version()).toBe(before);
    return { code: e.code, ...e.detail };
  }
  throw new Error("taken");
};
const move = (type: string, parent: string | null) =>
  moveCollection(s, type, { parent }, "portatil");

it("D-12 · inside another, a list's value is the one of its name, never the one of its id", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  column(libro, "Estado", "select", ["Dos"]);
  renamed(libro, "Estado", { Dos: "Tres" });
  column(obra, "Estado", "select", ["Dos", "Tres"]);
  const id = row(libro, { Título: "Una", Estado: "Tres" });
  move(libro, obra);
  expect(says(id)).toEqual({ Título: "Una", Estado: "Tres" });
  // Back, as it was: its own list, with its own values.
  move(libro, null);
  expect(says(id)).toEqual({ Título: "Una", Estado: "Tres" });
  expect(field(libro, "Estado").options?.map((o) => o.name)).toEqual(["Tres"]);
});

it("D-12 · two columns that would be one and are not refuse the move, which says which and why", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  const why = { column: "Estado", at: "Libro", other: "Estado", into: "Obra" };
  const id = row(libro, { Título: "Una" });
  // Of other kinds.
  const estado = column(libro, "Estado", "text");
  write(id, { Estado: "bien" });
  column(obra, "Estado", "number");
  expect(refused(() => move(libro, obra))).toEqual({ code: "columns-differ", why: "kind", ...why });
  // One value in use that the other list has not.
  changeColumn(s, libro, estado, { type: "select" });
  changeColumn(s, obra, field(obra, "Estado").id, { type: "select", options: [{ name: "Mal" }] });
  expect(refused(() => move(libro, obra))).toEqual({
    code: "columns-differ",
    why: "options",
    ...why,
    missing: ["bien"],
  });
  // Made with one name, and called by others since.
  changeColumn(s, libro, estado, { name: "Fase", type: "text" });
  changeColumn(s, obra, field(obra, "Estado").id, { type: "text" });
  expect(refused(() => move(libro, obra))).toMatchObject({ why: "name", column: "Fase" });
  // Two of one name.
  removeColumn(s, obra, field(obra, "Estado").id);
  column(obra, "Otra", "text");
  changeColumn(s, obra, field(obra, "Otra").id, { name: "Fase" });
  expect(refused(() => move(libro, obra))).toMatchObject({ why: "taken", column: "Fase" });
  expect(says(id)).toEqual({ Título: "Una", Fase: "bien" });
});

it("D-12 · the columns of a collection inside the one that moves are looked at too", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  const saga = createCollection(s, { name: "Saga", parent: libro }, "portatil").id;
  column(saga, "Orden", "number");
  const id = row(saga, { Título: "Una", Orden: 3 });
  const orden = column(obra, "Orden", "date");
  expect(refused(() => move(libro, obra))).toMatchObject({ why: "kind", at: "Saga" });
  changeColumn(s, obra, orden, { type: "number" });
  move(libro, obra);
  expect(says(id)).toEqual({ Título: "Una", Orden: 3 });
  // Taken back, it is the inside one's own again, in its place.
  move(libro, null);
  expect(says(id)).toEqual({ Título: "Una", Orden: 3 });
  expect(field(saga, "Orden").from).toBeUndefined();
  expect(live(libro).map((f) => f.name)).toEqual(["Título"]);
});

it("D-12 · a deleted column stops no move, and is kept apart with its values", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  const nota = column(libro, "Nota", "text");
  const id = row(libro, { Título: "Una", Nota: "prestado" });
  removeColumn(s, libro, nota);
  column(obra, "Nota", "number");
  move(libro, obra);
  write(id, { Nota: 7 });
  expect(says(id)).toEqual({ Título: "Una", Nota: 7 });
  changeColumn(s, obra, field(obra, "Nota").id, { name: "Puntos" });
  const kept = def(libro).fields.find((f) => f.name === "Nota" && f.archived);
  restoreColumn(s, libro, kept?.id ?? "");
  expect(says(id)).toEqual({ Título: "Una", Puntos: 7, Nota: "prestado" });
});

it("D-12 · from one mother to another, the columns that were its own are in use, not deleted", () => {
  const [libro, obra, cosa] = [collection("Libro"), collection("Obra"), collection("Cosa")];
  column(libro, "Nota", "text");
  column(obra, "Nota", "text");
  const id = row(libro, { Título: "Una", Nota: "bien" });
  move(libro, obra);
  move(libro, cosa);
  expect(says(id)).toEqual({ Título: "Una", Nota: "bien" });
});

it("D-12 · back where it was, it keeps what was changed and written since", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  column(libro, "Fase", "select", ["Uno", "Dos"]);
  column(obra, "Sitio", "text");
  const id = row(libro, { Título: "Una", Fase: "Uno" });
  move(libro, obra);
  renamed(libro, "Fase", { Uno: "Primera" });
  write(id, { Sitio: "Sala" });
  move(libro, null);
  expect(says(id)).toEqual({ Título: "Una", Fase: "Primera" });
  // What was written in the column of the mother it left is in a deleted one of its own.
  const sitio = def(libro).fields.find((f) => f.name === "Sitio");
  expect(sitio?.archived).toBe(true);
  restoreColumn(s, libro, sitio?.id ?? "");
  expect(says(id)).toMatchObject({ Sitio: "Sala" });
});

it("D-12 · a row moved says there what it said, by the names, and which columns had no place", () => {
  const [libro, cosa] = [collection("Libro"), collection("Cosa")];
  column(libro, "Estado", "select", ["Hecho", "Roto"]);
  column(libro, "Columna", "text");
  changeColumn(s, libro, field(libro, "Columna").id, { name: "Autor" });
  column(libro, "Nota", "text");
  column(cosa, "Estado", "select", ["Otro", "Hecho"]);
  renamed(cosa, "Estado", { Hecho: "Tirado", Otro: "Hecho" });
  column(cosa, "Columna", "text");
  changeColumn(s, cosa, field(cosa, "Columna").id, { name: "Sitio" });
  const says0 = { Título: "Una", Estado: "Hecho", Autor: "Ana", Nota: "bien" };
  const id = row(libro, says0);
  expect(moveRow(s, id, { type: cosa }, "portatil")).toEqual({ left: ["Autor", "Nota"] });
  // «Autor» was made as «Columna», as «Sitio» was: they are two.
  expect(says(id)).toEqual({ Título: "Una", Estado: "Hecho" });
  // Back, what stayed behind is there again, under what was written meanwhile.
  write(id, { Título: "Una y media" });
  expect(moveRow(s, id, { type: libro }, "portatil")).toEqual({});
  expect(says(id)).toEqual({ ...says0, Título: "Una y media" });
});

it("D-12 · what a row says now is never replaced by what it said before it was moved", () => {
  const [libro, cosa] = [collection("Libro"), collection("Cosa")];
  column(libro, "Estado", "select", ["Hecho"]);
  column(cosa, "Estado", "text");
  column(cosa, "Nota", "text");
  const id = row(libro, { Título: "Una", Estado: "Hecho" });
  moveRow(s, id, { type: cosa }, "portatil");
  expect(says(id)).toEqual({ Título: "Una", Estado: "Hecho" });
  write(id, { Estado: "Perdido" });
  expect(moveRow(s, id, { type: libro }, "portatil")).toEqual({ left: ["Estado"] });
  expect(says(id)).toEqual({ Título: "Una" });
});

it("D-16 · a change of kind is not taken back with one of its rows in another collection: it would not get its value", () => {
  const [libro, cosa] = [collection("Libro"), collection("Cosa")];
  const nota = column(libro, "Nota", "text");
  const id = row(libro, { Título: "Una", Nota: "bien" });
  const { undo } = changeColumn(s, libro, nota, { type: "number", empty: 1 });
  moveRow(s, id, { type: cosa }, "portatil");
  expect(refused(() => restoreColumn(s, libro, nota, "portatil", undo))).toMatchObject({
    code: "changed",
  });
  moveRow(s, id, { type: libro }, "portatil");
  restoreColumn(s, libro, nota, "portatil", undo);
  expect(says(id)).toEqual({ Título: "Una", Nota: "bien" });
});

it("the history says what a list's value was called once its column is a text, or its row in another collection", () => {
  const [libro, cosa] = [collection("Libro"), collection("Cosa")];
  const estado = column(libro, "Estado", "select", ["Uno", "Dos"]);
  column(cosa, "Estado", "select", ["Dos", "Uno"]);
  renamed(cosa, "Estado", { Uno: "Dos", Dos: "Uno" });
  const [a, b] = [
    row(libro, { Título: "A", Estado: "Uno" }),
    row(libro, { Título: "B", Estado: "Uno" }),
  ];
  for (const id of [a, b]) write(id, { Estado: "Dos" });
  const was = (id: string) => {
    const { changes } = auditRow(s, id) ?? { changes: [] };
    return changes.find((c) => c.kind === "update")?.was?.[estado];
  };
  moveRow(s, b, { type: cosa }, "portatil");
  expect(was(b)).toBe(field(cosa, "Estado").options?.find((o) => o.name === "Uno")?.id);
  changeColumn(s, libro, estado, { type: "text" });
  expect(was(a)).toBe("Uno");
});

it("a name that a collection inside uses is said as taken, a deleted one is free, and a new column is never another's id", () => {
  const libro = collection("Libro");
  const saga = createCollection(s, { name: "Saga", parent: libro }, "portatil").id;
  const orden = column(saga, "Orden", "number");
  expect(refused(() => column(libro, "orden", "number"))).toEqual({ code: "taken" });
  const nota = column(libro, "Nota", "text");
  expect(refused(() => changeColumn(s, libro, nota, { name: "Orden" }))).toEqual({ code: "taken" });
  removeColumn(s, saga, orden);
  column(libro, "Orden", "text");
  expect(refused(() => restoreColumn(s, saga, orden))).toEqual({ code: "taken" });
  removeColumn(s, libro, nota);
  column(saga, "Nota", "text");
  // Made with a name that another collection's column had when it was made.
  const cosa = collection("Cosa");
  const one = column(cosa, "Columna", "text");
  changeColumn(s, cosa, one, { name: "Sitio" });
  expect(column(libro, "Columna", "text")).not.toBe(one);
});

it("D-12 · what a deleted column held never takes the place of what one in use says", () => {
  const [libro, cosa] = [collection("Libro"), collection("Cosa")];
  const nota = column(libro, "Nota", "text");
  const id = row(libro, { Título: "Una", Nota: "viejo" });
  removeColumn(s, libro, nota);
  column(libro, "Nota", "text");
  write(id, { Nota: "nuevo" });
  column(cosa, "Nota", "text");
  expect(moveRow(s, id, { type: cosa }, "portatil")).toEqual({});
  expect(says(id)).toEqual({ Título: "Una", Nota: "nuevo" });
});

it("D-12 · of a list of several, what has no place there is said, and is back whole unless it was changed there", () => {
  const [libro, cosa] = [collection("Libro"), collection("Cosa")];
  column(libro, "Temas", "multiselect", ["Mar", "Sol"]);
  column(cosa, "Temas", "multiselect", ["Mar", "Luna"]);
  const all = (type: string) => (field(type, "Temas").options ?? []).map((o) => o.id);
  const two = () => {
    const id = row(libro, { Título: "Una" });
    updateRow(s, id, { [field(libro, "Temas").id]: all(libro) }, "portatil");
    expect(moveRow(s, id, { type: cosa }, "portatil")).toEqual({ left: ["Temas"] });
    expect(says(id)).toMatchObject({ Temas: "Mar" });
    return id;
  };
  const [same, other] = [two(), two()];
  moveRow(s, same, { type: libro }, "portatil");
  expect(says(same)).toMatchObject({ Temas: "Mar, Sol" });
  updateRow(s, other, { [field(cosa, "Temas").id]: all(cosa) }, "portatil");
  expect(moveRow(s, other, { type: libro }, "portatil")).toEqual({ left: ["Temas"] });
  expect(says(other)).toMatchObject({ Temas: "Mar" });
});

it("D-12 · what was lost in a second collection is back too in the first one", () => {
  const [libro, cosa, otra] = [collection("Libro"), collection("Cosa"), collection("Otra")];
  column(libro, "Autor", "text");
  column(cosa, "Autor", "text");
  const id = row(libro, { Título: "Una", Autor: "Ana" });
  moveRow(s, id, { type: cosa }, "portatil");
  write(id, { Autor: "Ana Ruiz" });
  expect(moveRow(s, id, { type: otra }, "portatil")).toEqual({ left: ["Autor"] });
  moveRow(s, id, { type: libro }, "portatil");
  expect(says(id)).toEqual({ Título: "Una", Autor: "Ana Ruiz" });
});

it("D-12 · a change is not taken back where its value has no place since: it would be lost with nothing said", () => {
  const [libro, cosa, obra] = [collection("Libro"), collection("Cosa"), collection("Obra")];
  column(libro, "Estado", "select", ["Uno", "Dos"]);
  column(obra, "Estado", "select", ["Dos"]);
  const [a, b] = [
    row(libro, { Título: "A", Estado: "Uno" }),
    row(libro, { Título: "B", Estado: "Uno" }),
  ];
  write(a, { Estado: "Dos" });
  const changed = s.version();
  moveRow(s, b, { type: cosa }, "portatil");
  const moved = s.version();
  move(libro, obra);
  for (const seq of [changed, moved]) expect(() => s.undo(seq, hand)).toThrow(/changed since/);
  expect(says(a)).toEqual({ Título: "A", Estado: "Dos" });
  move(libro, null);
  for (const seq of [changed, moved]) s.undo(seq, hand);
  expect([says(a), says(b)]).toMatchObject([{ Estado: "Uno" }, { Estado: "Uno" }]);
});

it("D-12 · back with something changed since, a collection inside has its own columns again", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  const saga = createCollection(s, { name: "Saga", parent: libro }, "portatil").id;
  column(saga, "Orden", "number");
  column(obra, "Orden", "number");
  const id = row(saga, { Título: "Una", Orden: 3 });
  move(libro, obra);
  column(libro, "Extra", "text");
  write(id, { Extra: "más" });
  move(libro, null);
  expect(says(id)).toEqual({ Título: "Una", Orden: 3, Extra: "más" });
  expect(live(libro).map((f) => f.name)).toEqual(["Título", "Extra"]);
  expect(field(saga, "Orden").from).toBeUndefined();
});

it("D-12 · a column called as the other collection's title refuses the move, saying so", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  column(libro, "Autor", "text");
  const title = def(obra).titleField;
  changeColumn(s, obra, title, { name: "Autor" });
  expect(refused(() => move(libro, obra))).toMatchObject({ why: "taken", column: "Autor" });
});

it("D-100 · what a collection hid of a row stays hidden in its history once it is moved out", () => {
  const [libro, cosa] = [collection("Libro"), collection("Cosa")];
  const pago = column(libro, "Pago", "text");
  s.access.setPart({ actor: "mcp:x", type: libro, field: pago, level: "none" }, "user:portatil");
  const id = row(libro, { Título: "Una", Pago: "SECRETO" });
  write(id, { Pago: "SECRETO 2" });
  moveRow(s, id, { type: cosa }, "portatil");
  write(id, { Título: "Dos" });
  const log = s.access.as(["mcp:x"]).log?.({ target: id });
  expect(log).toHaveLength(4);
  expect(JSON.stringify(log)).not.toContain("SECRETO");
});

it("D-100 · a limit by a value holds as before once its collection is back where it was", () => {
  const [libro, obra] = [collection("Libro"), collection("Obra")];
  column(libro, "Estado", "select", ["Uno", "Dos"]);
  renamed(libro, "Estado", { Uno: "Tres" });
  column(obra, "Estado", "select", ["Uno", "Dos", "Tres"]);
  const ids = ["Tres", "Dos"].map((Estado) => row(libro, { Título: "Una", Estado }));
  const { id: estado, options } = field(libro, "Estado");
  const value = options?.find((o) => o.name === "Tres")?.id ?? "";
  s.access.setPart(
    { actor: "mcp:x", type: libro, level: "none", filter: [{ field: estado, op: "is", value }] },
    "user:portatil",
  );
  const sees = () => ids.map((id) => !!s.access.as(["mcp:x"]).get?.(id));
  expect(sees()).toEqual([false, true]);
  // Its value is another there: until somebody looks at the limit, it holds for every row.
  move(libro, obra);
  expect(sees()).toEqual([false, false]);
  move(libro, null);
  expect(sees()).toEqual([false, true]);
});

it("D-150 · a list's values changed from two windows at once keep what each did", () => {
  const type = collection("Libros");
  const estado = column(type, "Estado", "select", ["Pendiente", "Leído"]);
  const now = () =>
    (field(type, "Estado").options ?? []).map(({ id, name, color }) => ({ id, name, color }));
  const names = () => now().map((o) => o.name);
  const save = (
    was: ReturnType<typeof now>,
    options: { id?: string; name: string; color?: string }[],
  ) => changeColumn(s, type, estado, { was, options }, "portatil");
  // Both had read the same two; each adds its own, and the second does not take the first's out.
  const read = now();
  save(read, [...read, { name: "Prestado" }]);
  save(read, [...read, { name: "A medias" }]);
  expect(names()).toEqual(["Pendiente", "Leído", "Prestado", "A medias"]);
  // The same one from both is one.
  save(read, [...read, { name: "prestado" }]);
  expect(names()).toEqual(["Pendiente", "Leído", "Prestado", "A medias"]);
  // One renamed it and the other gave it a colour and took another out.
  const again = now();
  save(
    again,
    again.map((o) => (o.name === "Leído" ? { ...o, name: "Terminado" } : o)),
  );
  save(
    again,
    again
      .filter((o) => o.name !== "A medias")
      .map((o) => (o.name === "Leído" ? { ...o, color: "green" } : o)),
  );
  expect(now().map((o) => [o.name, o.color])).toEqual([
    ["Pendiente", undefined],
    ["Terminado", "green"],
    ["Prestado", undefined],
  ]);
  // One taken out there does not come back with what is saved here.
  save(again, [...again, { name: "Abandonado" }]);
  expect(names()).toEqual(["Pendiente", "Terminado", "Prestado", "Abandonado"]);
  // Moved there and added to here: both; moved here, his order.
  const three = now();
  save(three, three.toReversed());
  save(three, [...three, { name: "Regalado" }]);
  expect(names()).toEqual(["Abandonado", "Prestado", "Terminado", "Pendiente", "Regalado"]);
  // What is no list of options is refused as without `was`, and with those of the other window it is over the limit.
  const code = (options: unknown, was: unknown = []) => {
    try {
      changeColumn(s, type, estado, { was, options }, "portatil");
    } catch (e) {
      return (e as DataError).code;
    }
    return "saved";
  };
  expect(code([null])).toBe("bad-body");
  expect(code([{ name: "Nuevo" }, { name: "nuevo" }])).toBe("option-taken");
  expect(code([{ name: "Regalado" }, { name: "regalado" }])).toBe("option-taken");
  const many = Array.from({ length: 196 }, (_, i) => ({ name: `Valor ${i}` }));
  expect(code(many)).toBe("too-many");
  // An app from before says nothing of what it read: its list is the list.
  changeColumn(s, type, estado, { options: read }, "portatil");
  expect(names()).toEqual(["Pendiente", "Leído"]);
});
