import { randomUUID } from "node:crypto";
import { type FieldDef, label, type TypeDef } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeRow, setRowUi } from "./data.ts";
import { openDb } from "./db.ts";
import { bankState, saveBankState } from "./money/bankState.ts";
import { chooseMoney } from "./money/places.ts";
import { QuickForms, quickOf, quickShown, setQuick } from "./quickForm.ts";
import { V1Service } from "./v1/service.ts";
import { V1Store } from "./v1/store.ts";
import { StoreMoney } from "./v1/storeMoney.ts";

/**
 * D-177 · «Formulario rápido»: any collection may be noted down in from the «+», with a form of its own columns, once
 * it is switched on. Invented books, in an account that began empty.
 */
const LABEL = label("own", "personal", [{ kind: "code", id: "test" }]);
const META = { actor: "user" as const, device: "prueba" };
const CALLER = { account: 1, device: "prueba" };
const NOW = Date.UTC(2026, 9, 19, 10);
const BOOKS = "t_libros";
const PEOPLE = "t_autores";
const MAIL = "t_correo";

let store: UserStore;
let reads = true;
let writable = true;
beforeEach(() => {
  store = openUserStore(":memory:");
  reads = writable = true;
});
afterEach(() => store.close());

const field = (id: string, name: string, type: FieldDef["type"], more = {}): FieldDef => ({
  id: `f_${id}`,
  key: id,
  name,
  type,
  label: LABEL,
  ...more,
});
const options = (...names: string[]) => ({
  options: names.map((name, i) => ({ id: `o_${i}`, name, label: LABEL })),
});
const make = (id: string, name: string, fields: FieldDef[], roles?: TypeDef["roles"]) => {
  store.applySchema(
    {
      op: "create_type",
      type: {
        id,
        key: id.slice(2),
        name,
        titleField: fields[0]?.id as string,
        sensitivity: "personal",
        schemaVersion: 1,
        label: LABEL,
        fields,
      },
    },
    META,
  );
  if (roles) store.applySchema({ op: "set_roles", type: id, roles }, META);
  return id;
};
const books = () => {
  make(PEOPLE, "Autores", [field("nombre", "Nombre", "text")]);
  return make(
    BOOKS,
    "Libros",
    [
      field("titulo", "Título", "text"),
      field("autor", "Autor", "relation", { relation: { target: PEOPLE, many: false } }),
      field("estado", "Estado", "select", options("Por leer", "Leído")),
      field("temas", "Temas", "multiselect", options("Ensayo", "Novela")),
      field("paginas", "Páginas", "number"),
      field("precio", "Precio", "money"),
      field("prestado", "Prestado", "checkbox"),
      field("leido", "Leído el", "date"),
      field("caduca", "Devolver el", "date"),
      field("empezado", "Empezado", "datetime"),
      field("rato", "Rato", "duration"),
      field("web", "Web", "url"),
      field("notas", "Notas", "longtext"),
      field("portada", "Portada", "file"),
      field("viejo", "Viejo", "text", { hidden: true }),
    ],
    { date: "f_leido" },
  );
};
const service = (db = new V1Store(openDb(":memory:"))) =>
  new V1Service({
    store: db,
    tz: "Europe/Madrid",
    writable,
    now: () => NOW,
    moneyOf: () => new StoreMoney(store),
    quickOf: (_account, moneyOnly) => {
      if (!reads) throw new Error("the store cannot be read");
      return new QuickForms(store, MAIL, moneyOnly);
    },
    outOfBoni: (_account, record, device) => {
      try {
        removeRow(store, record, device);
      } catch {
        return false;
      }
      return true;
    },
  });
type Form = {
  flat?: boolean;
  fields: ({ id: string; type: string } & Record<string, unknown>)[];
  submit: { action: string };
};
const formOf = (s: V1Service, id = `capture-${BOOKS}`) =>
  s.screen(CALLER, id).components[0] as Form;
const buttons = (s: V1Service) =>
  (s.home(CALLER).components as { type: string; label: string; screen: string }[])
    .filter((c) => c.type === "button")
    .map((c) => [c.label, c.screen]);
const send = (s: V1Service, values: Record<string, unknown>, more = {}) =>
  s.action(CALLER, {
    action: `capture-${BOOKS}`,
    client_id: randomUUID(),
    created_at: null,
    values,
    ...more,
  });
const rows = (type = BOOKS) => store.entities(type).map((e) => e.values);

describe("which collections are in the «+» (D-177)", () => {
  it("D-177 · none in an account that begins, nor in a table just made; one once it is switched on, by the name he gives it", () => {
    const s = service();
    expect(buttons(s)).toEqual([]);
    books();
    expect(buttons(s)).toEqual([]);
    setQuick(store, BOOKS, { on: true });
    expect(buttons(s)).toEqual([["Libros", `capture-${BOOKS}`]]);
    setQuick(store, BOOKS, { label: "  Apuntar un libro " });
    expect(buttons(s)).toEqual([["Apuntar un libro", `capture-${BOOKS}`]]);
    expect(s.screen(CALLER, `capture-${BOOKS}`)).toMatchObject({ title: "Apuntar un libro" });
    setQuick(store, BOOKS, { label: "" });
    expect(buttons(s)).toEqual([["Libros", `capture-${BOOKS}`]]);
    setQuick(store, BOOKS, { on: false });
    expect(buttons(s)).toEqual([]);
    // What was made with it, a shortcut or a page's button, goes on opening it.
    expect(formOf(s).fields.length).toBeGreaterThan(0);
  });

  it("D-177 · the first Boni's movements keep «Apuntar gasto» with nothing chosen, and it can be taken out; a table of his with «Dinero» starts without", () => {
    const day = field("dia", "Día", "date");
    const sum = field("importe", "Importe", "number");
    const roles = { date: "f_dia", amount: "f_importe" };
    const his = make("t_gastos", "Gastos", [field("que", "Qué", "text"), day, sum], roles);
    const s = service();
    expect(buttons(s)).toEqual([]);
    setQuick(store, his, { on: true });
    expect(buttons(s)).toEqual([["Apuntar gasto", "capture-expense"]]);
    setQuick(store, his, { on: false });
    const first = make(
      "t_movimiento",
      "Movimiento",
      [
        field("titulo_mov", "Título", "text"),
        { ...day, id: "f_date", key: "date" },
        { ...sum, id: "f_amount", key: "amount" },
        field("my_share", "my_share", "number"),
        field("bank_ref", "bank_ref", "text"),
      ],
      { date: "f_date", amount: "f_amount" },
    );
    expect(buttons(s)).toEqual([["Apuntar gasto", "capture-expense"]]);
    expect(quickShown(store, first)).toEqual({
      on: true,
      screen: "capture-expense",
      name: "Apuntar gasto",
    });
    // The money kept elsewhere, his button goes with it; taken out, it is out wherever it goes.
    chooseMoney(store, his);
    store.setSetting(`ui/quick/${his}`, null);
    expect(buttons(s)).toEqual([["Apuntar gasto", "capture-expense"]]);
    setQuick(store, first, { on: false });
    expect(buttons(s)).toEqual([]);
  });

  it("D-177 · the money's is asked as an expense by any name of its screen, never without saying if it is spent (D-144)", () => {
    const his = make(
      "t_gastos",
      "Gastos",
      [
        field("que", "Qué", "text"),
        field("dia", "Día", "date"),
        field("importe", "Importe", "number"),
      ],
      { date: "f_dia", amount: "f_importe" },
    );
    expect(formOf(service(), `capture-${his}`)).toEqual(formOf(service(), "capture-expense"));
  });

  it("D-177 · none for what Boni fills: the mail and the bank's lines", () => {
    make(MAIL, "Correo", [field("asunto", "Asunto", "text")]);
    make("t_banco", "Banco", [
      field("texto", "Texto", "text"),
      field("banco_clave", "Clave", "text"),
    ]);
    saveBankState(store, { ...bankState(store), type: "t_banco" });
    for (const id of [MAIL, "t_banco"]) {
      store.setSetting(`ui/quick/${id}`, JSON.stringify({ on: true }));
      expect(new QuickForms(store, MAIL).screen(`capture-${id}`)).toBeNull();
    }
    expect(buttons(service())).toEqual([]);
  });

  it("D-177 · a device that is not only his reaches the money's form, as before, and no other collection", () => {
    books();
    setQuick(store, BOOKS, { on: true });
    const s = service();
    const shared = { ...CALLER, trust: "shared" as const };
    expect(
      s.home(shared).components.filter((c) => (c as { type: string }).type === "button"),
    ).toEqual([]);
    expect(() => s.screen(shared, `capture-${BOOKS}`)).toThrow();
    expect(() => s.options(shared, `rows-${BOOKS}.f_autor`)).toThrow();
    const request = { action: `capture-${BOOKS}`, created_at: null, values: { f_titulo: "Velas" } };
    expect(s.action(shared, { ...request, client_id: randomUUID() }).status).toBe("error");
    expect(rows()).toEqual([]);
    expect(s.screen(shared, "capture-expense")).toMatchObject({ id: "capture-expense" });
  });

  it("D-177 · a collection that is not his, or a column it has not, changes nothing", () => {
    books();
    expect(() => setQuick(store, "t_nada", { on: true })).toThrow("not-found");
    expect(() => setQuick(store, BOOKS, { on: true, skip: ["f_nada"] })).toThrow("unknown-field");
    expect(() => setQuick(store, BOOKS, { label: "x".repeat(61) })).toThrow("too-long");
    // A form asks for something.
    const all = quickShown(store, BOOKS).may as string[];
    expect(() => setQuick(store, BOOKS, { skip: all })).toThrow("bad-hidden");
    expect(quickOf(store, BOOKS)).toEqual({ on: false });
  });
});

describe("the form of a collection (D-177)", () => {
  it("D-177 · asks for its own columns, each in its way, and for none that no form can fill", () => {
    books();
    const form = formOf(service());
    expect(form.flat).toBe(true);
    expect(form.fields.map((f) => [f.id, f.type, f.required])).toEqual([
      ["f_titulo", "text", true],
      ["f_autor", "choice", false],
      ["f_estado", "choice", false],
      ["f_temas", "multi_choice", false],
      ["f_paginas", "amount", false],
      ["f_precio", "amount", false],
      ["f_prestado", "toggle", false],
      ["f_leido", "date", false],
      // Told as a text: an app from before would put today in it.
      ["f_caduca", "text", false],
      ["f_empezado", "text", false],
      ["f_rato", "text", false],
      ["f_web", "text", false],
      ["f_notas", "text", false],
    ]);
    const of = (id: string) => form.fields.find((f) => f.id === id);
    // Its day is today's; a number has no currency and may be negative.
    expect(of("f_leido")?.default).toBe("today");
    expect(of("f_paginas")).toMatchObject({ currency: "", min: null });
    expect(of("f_precio")).toMatchObject({ currency: "EUR", min: null });
    expect(of("f_caduca")).toMatchObject({ column: "date", default: null });
    expect(of("f_empezado")).toMatchObject({ column: "datetime", default: null });
    // A long list is searched, a short one shown whole.
    const many = Array.from({ length: 9 }, (_, i) => `Sala ${i}`);
    store.applySchema(
      { op: "add_field", type: BOOKS, field: field("sala", "Sala", "select", options(...many)) },
      META,
    );
    expect(of("f_estado")).toMatchObject({ style: "chips", searchable: false });
    expect(formOf(service()).fields.find((f) => f.id === "f_sala")).toMatchObject({
      style: "dropdown",
      searchable: true,
    });
  });

  it("D-177 · leaves out what he unticks, or what its rows hide until he chooses; a column made later is asked for", () => {
    books();
    const s = service();
    const ids = () => formOf(s).fields.map((f) => f.id);
    setRowUi(store, BOOKS, { hidden: ["f_web"] });
    expect(ids()).not.toContain("f_web");
    setQuick(store, BOOKS, { skip: ["f_notas", "f_rato"] });
    expect(ids()).toContain("f_web");
    expect(ids()).not.toContain("f_notas");
    store.applySchema(
      { op: "add_field", type: BOOKS, field: field("sello", "Sello", "text") },
      META,
    );
    expect(ids()).toContain("f_sello");
  });

  it("D-177 · a relation offers its records by title; of a source there is not, nothing", () => {
    books();
    const s = service();
    for (const x of ["Ruiz, Ejemplo", "Ana Ejemplo", ""])
      store.create(PEOPLE, { f_nombre: { value: x, label: LABEL } }, META);
    const source = formOf(s).fields.find((f) => f.id === "f_autor")?.source as string;
    expect(s.options(CALLER, source).map((o) => o.label)).toEqual(["Ana Ejemplo", "Ruiz, Ejemplo"]);
    expect(s.options(CALLER, source, "ruiz").map((o) => o.label)).toEqual(["Ruiz, Ejemplo"]);
    for (const no of [`rows-${BOOKS}.f_titulo`, "rows-t_nada.f_x", "rows-", "nada"])
      expect(() => s.options(CALLER, no)).toThrow();
  });
});

describe("what a form sends (D-177)", () => {
  it("D-177 · is a row of the collection, each column with its own kind of value; its Undo takes it out", () => {
    books();
    const s = service();
    const author = store.create(PEOPLE, { f_nombre: { value: "Ana", label: LABEL } }, META).entity
      .id;
    const client_id = randomUUID();
    const r = send(
      s,
      {
        f_titulo: "Cuerdas y nudos",
        f_autor: author,
        f_estado: "o_1",
        f_temas: ["o_0"],
        f_paginas: 120,
        f_precio: 9.5,
        f_prestado: false,
        f_leido: "today",
        f_empezado: "2026-10-01T08:00:00.000Z",
        f_rato: 90,
        f_web: "https://ejemplo.example/libro",
        f_notas: "",
      },
      { client_id },
    );
    expect(r).toMatchObject({ status: "ok", message: "Guardado: Cuerdas y nudos" });
    expect(rows()).toEqual([
      {
        f_titulo: "Cuerdas y nudos",
        f_autor: author,
        f_estado: "o_1",
        f_temas: ["o_0"],
        f_paginas: 120,
        f_precio: { amount: 9.5, currency: "EUR" },
        f_leido: "2026-10-19",
        f_empezado: "2026-10-01T08:00:00.000Z",
        f_rato: 90,
        f_web: "https://ejemplo.example/libro",
      },
    ]);
    // Sent twice, it is one.
    expect(send(s, { f_titulo: "Otro" }, { client_id }).status).toBe("ok");
    expect(rows()).toHaveLength(1);
    expect(s.undoAction(CALLER, client_id).status).toBe("ok");
    expect(rows()).toEqual([]);
  });

  it("D-177 · what does not fit is said by its column, and nothing is written", () => {
    books();
    const s = service();
    const r = send(s, {
      f_titulo: " ",
      f_autor: "e_nadie",
      f_estado: "o_9",
      f_paginas: "muchas",
      f_leido: "ayer",
      f_web: "ejemplo",
      f_portada: "a",
      f_quitada: "algo",
      // Never read as «not done», which would make a task of it (D-140).
      f_prestado: "no",
    });
    expect(r.status).toBe("invalid");
    expect(Object.keys(r.field_errors).sort()).toEqual(
      [
        "f_autor",
        "f_estado",
        "f_leido",
        "f_paginas",
        "f_portada",
        "f_prestado",
        "f_quitada",
        "f_web",
      ].sort(),
    );
    expect(send(s, { f_paginas: 3 }).field_errors).toEqual({ f_titulo: "Escribe algo" });
    expect(rows()).toEqual([]);
    // Where the title is not asked for, a row may go without it, but never with nothing.
    setQuick(store, BOOKS, { skip: ["f_titulo"] });
    expect(send(s, {}).status).toBe("invalid");
    expect(send(s, { f_paginas: 3 }).status).toBe("ok");
    expect(rows()).toEqual([{ f_paginas: 3 }]);
  });

  it("D-177 · one that waited is saved when it can be, the day it was noted down; one whose collection or column went is told, never lost", () => {
    books();
    const db = new V1Store(openDb(":memory:"));
    const s = service(db);
    const waits = (values: Record<string, unknown>) => {
      const client_id = randomUUID();
      const action = `capture-${BOOKS}`;
      const request = { action, client_id, values, created_at: "2026-10-17T10:00:00+02:00" };
      db.insertCapture(1, client_id, "prueba", action, request);
      return client_id;
    };
    waits({ f_titulo: "Cuerdas", f_leido: "today" });
    reads = false;
    expect(s.flushOutbox()).toBe(0);
    expect(db.queuedCaptures()).toHaveLength(1);
    reads = true;
    expect(s.flushOutbox()).toBe(1);
    expect(rows()).toEqual([{ f_titulo: "Cuerdas", f_leido: "2026-10-17" }]);

    store.applySchema({ op: "archive_field", type: BOOKS, field: "f_rato", archived: true }, META);
    waits({ f_titulo: "Nudos", f_rato: 30 });
    s.flushOutbox();
    expect(s.refused(CALLER).map((r) => Object.keys(r.field_errors ?? {}))).toEqual([["f_rato"]]);
    store.applySchema({ op: "archive_type", type: BOOKS, archived: true }, META);
    waits({ f_titulo: "Velas" });
    s.flushOutbox();
    expect(s.refused(CALLER).map((r) => r.error)).toContain("Esa colección ya no está en Boni");
    expect(() => s.screen(CALLER, `capture-${BOOKS}`)).toThrow();
    expect(buttons(s)).toEqual([]);
  });

  it("D-177 · a shortcut fills it, and keeps no value of a field it has not", () => {
    books();
    const s = service();
    const sc = {
      id: "",
      label: "Novela",
      screen: `capture-${BOOKS}`,
      values: { f_temas: ["o_1"] },
      mode: "open" as const,
      color: null,
    };
    expect(s.createShortcut(CALLER, sc)).toMatchObject({ screen: sc.screen, values: sc.values });
    expect(() => s.createShortcut(CALLER, { ...sc, values: { amount: 3 } })).toThrow("amount");
  });
});
