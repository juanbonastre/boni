/** A new collection as whoever makes one asks for it: the same definition and the same refusals (newCollection.ts, D-128). */
import { describe, expect, it } from "vitest";
import { label } from "./label.ts";
import { MAX_NAME, MAX_OPTIONS } from "./names.ts";
import { keyFrom, NewCollectionError, newCollection, newColumn } from "./newCollection.ts";
import type { TypeDef } from "./schema.ts";

const L = label("user", "personal", []);
const letters = () => "abcd";
const refused = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof NewCollectionError) return [e.code, e.detail?.name];
    throw e;
  }
  return null;
};
const types = (...defs: TypeDef[]) => Object.fromEntries(defs.map((d) => [d.id, d]));

describe("a new collection (D-128)", () => {
  it("D-128 · has a title of its own, its columns in order and a key of its name", () => {
    const def = newCollection(
      {},
      {
        name: " Vinos del año ",
        title: "Título",
        description: "Los que pruebo",
        columns: [
          newColumn({ name: "Año", type: "number" }),
          newColumn({ name: "Color", type: "select", options: ["Tinto", " tinto ", "Blanco"] }),
        ],
      },
      L,
      { letters },
    );
    expect([def.id, def.key, def.name, def.titleField]).toEqual([
      "t_vinos_del_ano",
      "vinos-del-ano",
      "Vinos del año",
      "f_titulo",
    ]);
    expect(def.fields.map((f) => [f.id, f.name, f.type, f.options?.map((o) => o.name)])).toEqual([
      ["f_titulo", "Título", "text", undefined],
      ["f_ano", "Año", "number", undefined],
      ["f_color", "Color", "select", ["Tinto", "Blanco"]],
    ]);
    expect(def.description?.text).toBe("Los que pruebo");
  });

  it("D-128 · inside another, has her columns and her title, and none of the same name", () => {
    const mother = newCollection(
      {},
      { name: "Bebidas", title: "Nombre", columns: [{ name: "Precio", type: "number" }] },
      L,
      { letters },
    );
    const def = newCollection(
      types(mother),
      { name: "Vinos", title: "", mother, columns: [{ name: "Color", type: "text" }] },
      L,
      { letters },
    );
    expect([def.parent, def.titleField, def.fields.map((f) => f.name)]).toEqual([
      "t_bebidas",
      "f_titulo",
      ["Color"],
    ]);
    expect(
      refused(() =>
        newCollection(
          types(mother),
          { name: "Vinos", title: "", mother, columns: [{ name: "PRECIO", type: "text" }] },
          L,
          { letters },
        ),
      ),
    ).toEqual(["column-taken", "PRECIO"]);
  });

  it("D-128 · a name in use is refused; one deleted leaves it free; one unknown to whoever asks is not told by the name nor the key", () => {
    const old = newCollection({}, { name: "Vinos", title: "Título" }, L, { letters });
    const make = (all: TypeDef[], knows?: (id: string) => boolean) =>
      newCollection(types(...all), { name: "vinos", title: "Título" }, L, {
        letters,
        ...(knows ? { knows } : {}),
      });
    expect(refused(() => make([old]))).toEqual(["taken", "vinos"]);
    expect(make([{ ...old, archived: true }]).id).not.toBe(old.id);
    expect(make([old], () => false).id).toBe("t_vinos_abcd");
    const other = newCollection({}, { name: "Otra", title: "Título" }, L, { letters });
    expect(make([other], () => false).id).toBe("t_vinos_abcd");
  });

  it("D-128 · a column is refused by its name and why, never changed or cut", () => {
    const many = Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => `n${i}`);
    for (const [c, why] of [
      [{ name: " ", type: "text" }, ["bad-body", undefined]],
      [{ name: "x".repeat(MAX_NAME + 1), type: "text" }, ["too-long", "x".repeat(MAX_NAME)]],
      [{ name: "Autor", type: "relation" }, ["column-type", "Autor"]],
      [{ name: "Autor", type: "text", options: ["a"] }, ["column-not-a-list", "Autor"]],
      [{ name: "Estado", type: "select" }, ["column-needs-options", "Estado"]],
      [{ name: "Estado", type: "select", options: [" "] }, ["column-needs-options", "Estado"]],
      [{ name: "Estado", type: "select", options: many }, ["column-many-options", "Estado"]],
    ] as const)
      expect(
        refused(() => newColumn(c as Parameters<typeof newColumn>[0])),
        c.name,
      ).toEqual(why);
  });

  it("a key starts with a letter, or is empty", () => {
    expect([keyFrom("2026"), keyFrom("Año nuevo"), keyFrom("¿?")]).toEqual([
      "n_2026",
      "ano_nuevo",
      "",
    ]);
  });
});
