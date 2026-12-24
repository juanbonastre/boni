import { afterEach, expect, it } from "vitest";
import { openUserStore, type UserStore } from "./store.ts";

/** «Funciones» in the user's store (AU-147): one name each, a save says what it changes. Invented data only. */
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

it("AU-147: one living function per name, a save over an old one writes nothing, and «Eliminar» is undone", () => {
  const store = openUserStore(":memory:");
  stores.push(store);
  const j = store.journal;
  const fn = (id: string, name: string, doc = "{}") => ({
    id,
    name,
    doc,
    device: "d_ejemplo",
    updated: 1000,
  });
  expect(j.keepSavedFunction(fn("e_1", "iva"), null)).toBe(true);
  expect(j.keepSavedFunction(fn("e_2", "dias"), null)).toBe(true);
  expect(j.savedFunctions().map((f) => [f.name, f.rev])).toEqual([
    ["dias", 1],
    ["iva", 1],
  ]);
  expect(j.keepSavedFunction(fn("e_1", "iva", '{"n":2}'), 1)).toBe(true);
  // Another window that still had the first one.
  expect(j.keepSavedFunction(fn("e_1", "iva", '{"n":3}'), 1)).toBe(false);
  expect(j.savedFunction("e_1")).toMatchObject({ rev: 2, doc: '{"n":2}', deleted: false });
  expect(() => j.keepSavedFunction(fn("e_3", "iva"), null)).toThrow();
  j.setSavedFunctionDeleted("e_1", true);
  expect(j.savedFunctions().map((f) => f.id)).toEqual(["e_2"]);
  expect(j.keepSavedFunction(fn("e_1", "iva"), 2)).toBe(false);
  j.setSavedFunctionDeleted("e_1", false);
  expect(j.savedFunction("e_1")).toMatchObject({ rev: 2, doc: '{"n":2}', deleted: false });
});
