/** D-181 · the sample tables: what each brings and, once added, that it is any other collection. Invented account, empty. */
import { rolesOf } from "@boni/entities";
import { openUserStore, setLanguage, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addColumn,
  changeColumn,
  createCollection,
  DataError,
  deleteCollection,
  removeColumn,
  renameCollection,
  restoreCollection,
  rowUiOf,
  userTypes,
} from "./data.ts";
import { moneyIn } from "./money/places.ts";
import { QuickForms, quickOf } from "./quickForm.ts";
import { addSample, samplesOf } from "./samples.ts";

const DEVICE = "movil-ejemplo";
let store: UserStore;
beforeEach(() => {
  store = openUserStore(":memory:");
});
afterEach(() => store.close());

const def = (id: string) => store.schema().types[id];
const named = (id: string) =>
  Object.fromEntries(
    Object.entries(rolesOf(store.schema(), id)).map(([r, f]) => [
      r,
      def(id)?.fields.find((x) => x.id === f)?.name,
    ]),
  );
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof DataError) return e.code;
    throw e;
  }
  return null;
};

describe("D-181 · sample tables", () => {
  it("offers what it then makes, in the person's language, and an empty account gets none by itself", () => {
    for (const lang of ["es", "en"] as const) {
      setLanguage(store, lang);
      expect(userTypes(store)).toEqual([]);
      for (const s of samplesOf(store)) {
        const { id } = addSample(store, s.id, DEVICE);
        expect(def(id)?.name).toBe(s.name);
        expect(def(id)?.fields.map((f) => f.name)).toEqual(s.columns);
        expect(store.count(id)).toBe(0);
        expect(quickOf(store, id).on).toBe(true);
      }
      expect(userTypes(store).map((t) => t.name)).toEqual(samplesOf(store).map((s) => s.name));
      for (const t of userTypes(store)) deleteCollection(store, t.id, DEVICE);
    }
    expect(samplesOf(store).map((s) => s.name)).toEqual(["Tasks", "Expenses", "Books"]);
    addSample(store, "expenses", DEVICE);
    expect(new QuickForms(store).list().map((q) => q.label)).toEqual(["Add an expense"]);
  });

  it("the tasks open as a list with their box, the expenses are the money's, the books have a board", () => {
    const tasks = addSample(store, "tasks", DEVICE).id;
    expect(named(tasks)).toEqual({ done: "Hecha", date: "Para el" });
    const form = new QuickForms(store).screen(`capture-${tasks}`);
    expect(form?.components[0]?.fields.map((f) => f.label)).toEqual([
      "Tarea",
      "Para el",
      "Prioridad",
    ]);
    expect(rowUiOf(store, tasks).views[0]).toMatchObject({ layout: "list", box: true });
    const expenses = addSample(store, "expenses", DEVICE).id;
    expect(named(expenses)).toEqual({ amount: "Importe", date: "Fecha", category: "Categoría" });
    expect(moneyIn(store).movements).toBe(expenses);
    expect(rowUiOf(store, expenses).views[0]?.sort).toEqual({
      field: rolesOf(store.schema(), expenses).date,
      desc: true,
    });
    const books = addSample(store, "books", DEVICE).id;
    expect(named(books)).toEqual({});
    const status = def(books)?.fields.find((f) => f.name === "Estado");
    expect(rowUiOf(store, books).views[1]).toMatchObject({ layout: "board", group: status?.id });
    expect(new QuickForms(store).list().map((q) => q.label)).toEqual([
      "Tareas",
      "Apuntar gasto",
      "Libros",
    ]);
  });

  it("never takes the place of the money he already keeps", () => {
    const mine = createCollection(store, { name: "Cuentas" }, DEVICE, {
      columns: [
        { name: "Cuánto", type: "number" },
        { name: "Cuándo", type: "date" },
      ],
    }).id;
    const [, amount, date] = def(mine)?.fields ?? [];
    store.applySchema(
      { op: "set_roles", type: mine, roles: { amount: amount?.id ?? "", date: date?.id ?? "" } },
      { actor: "user", device: DEVICE },
    );
    addSample(store, "expenses", DEVICE);
    expect(moneyIn(store).movements).toBe(mine);
  });

  it("an account from before the roles keeps its money where it is, with its amount renamed too", () => {
    const { id } = createCollection(store, { name: "Movimientos" }, DEVICE, {
      columns: [
        { name: "amount", type: "number" },
        { name: "date", type: "date" },
        { name: "account", type: "text" },
        { name: "bank_ref", type: "text" },
      ],
    });
    const amount = def(id)?.fields.find((f) => f.name === "amount")?.id ?? "";
    changeColumn(store, id, amount, { name: "Importe" }, DEVICE);
    expect(moneyIn(store).movements).toBe(id);
    addSample(store, "tasks", DEVICE);
    expect(moneyIn(store).movements).toBe(id);
    expect(named(id)).toEqual({ amount: "Importe", date: "date" });
    addSample(store, "expenses", DEVICE);
    expect(moneyIn(store).movements).toBe(id);
  });

  it("failing at its last step it leaves nothing: neither the table nor what goes beside it", () => {
    const before = store.version();
    const set = store.setSetting.bind(store);
    store.setSetting = (key, value) => {
      if (key.startsWith("ui/quick/")) throw new Error("disk full");
      set(key, value);
    };
    expect(() => addSample(store, "tasks", DEVICE)).toThrow("disk full");
    store.setSetting = set;
    expect(store.version()).toBe(before);
    expect(userTypes(store)).toEqual([]);
    expect(store.setting("ui/row/t_tareas")).toBeNull();
    // And it can be asked again.
    expect(def(addSample(store, "tasks", DEVICE).id)?.name).toBe("Tareas");
  });

  it("one added is changed, deleted and brought back as any other", () => {
    const { id } = addSample(store, "books", DEVICE);
    renameCollection(store, id, { name: "Lecturas" }, DEVICE);
    addColumn(store, id, { name: "Páginas", type: "number" }, DEVICE);
    const author = def(id)?.fields.find((f) => f.name === "Autor");
    removeColumn(store, id, author?.id ?? "", DEVICE);
    expect(def(id)?.name).toBe("Lecturas");
    deleteCollection(store, id, DEVICE);
    expect(userTypes(store)).toEqual([]);
    // Its name is free: another one is made beside it, and the first comes back with its tabs.
    const again = addSample(store, "books", DEVICE).id;
    expect(again).not.toBe(id);
    restoreCollection(store, id, DEVICE);
    expect(rowUiOf(store, id).views).toHaveLength(2);
    expect(userTypes(store).map((t) => t.name)).toEqual(
      expect.arrayContaining(["Lecturas", "Libros"]),
    );
  });

  it("a name he has already, or one there is not, makes nothing", () => {
    createCollection(store, { name: "tareas" }, DEVICE);
    const before = store.version();
    expect(code(() => addSample(store, "tasks", DEVICE))).toBe("taken");
    for (const id of ["", "nada", "constructor", "__proto__", 3, null, ["tasks"]])
      expect(code(() => addSample(store, id, DEVICE))).toBe("bad-body");
    expect(store.version()).toBe(before);
    expect(userTypes(store)).toHaveLength(1);
  });
});
