/** How a name is understood, the one rule every tool goes by (names.ts, D-103). */
import { describe, expect, it } from "vitest";
import { label } from "./label.ts";
import {
  called,
  freeId,
  MAX_OPTIONS,
  nameKey,
  nameTaken,
  newOption,
  optionsCalled,
  plainTitle,
  relationIds,
  relationTargets,
  sameName,
  theCalled,
} from "./names.ts";
import type { Entity, Schema, SelectOption, TypeDef } from "./schema.ts";

const L = label("user", "public", []);
const option = (id: string, name: string): SelectOption => ({ id, name, label: L });
const LIST = [
  option("o_1", "En curso"),
  option("o_2", "Leído"),
  option("o_3", "Año"),
  option("o_4", "C#"),
  option("o_5", "C++"),
  option("o_6", "Te"),
  option("o_7", "Té"),
  option("o_8", "o_2x"),
];
const ids = (said: string) => optionsCalled(LIST, said).map((o) => o.id);

describe("a name is understood in one way (D-103)", () => {
  it("D-103 · a word means the option of that id or name; else the one that is the same for a person; else the one it is the key of", () => {
    const means: Record<string, string[]> = {
      o_1: ["o_1"],
      "En curso": ["o_1"],
      "  EN   CURSO ": ["o_1"],
      en_curso: ["o_1"],
      leido: ["o_2"],
      "Lei\u0301do": ["o_2"],
      año: ["o_3"],
      // The ñ is a letter of its own.
      ano: [],
      "C#": ["o_4"],
      "c++": ["o_5"],
      // Written with a sign the list does not have, it is none of them, never the nearest.
      c: [],
      // Exactly one's name is that one; said in a way that is neither's, it may be both.
      Te: ["o_6"],
      Té: ["o_7"],
      TE: ["o_6", "o_7"],
      "": [],
      "En curso ya": [],
    };
    for (const [said, all] of Object.entries(means)) expect(ids(said), said).toEqual(all);
    expect(optionsCalled(undefined, "Te")).toEqual([]);
  });

  it("D-103 · what one was called first is its key: it still answers to it, unless another has that name now", () => {
    const fields = [
      { id: "f_a", name: "Importe", key: "total" },
      { id: "f_b", name: "Fecha de fin", key: "fecha-de-fin" },
    ];
    const of = (f: (typeof fields)[number]) => ({ name: f.name, key: f.key });
    expect(theCalled(fields, "Total", of)?.id).toBe("f_a");
    expect(theCalled(fields, "fecha_de_fin", of)?.id).toBe("f_b");
    const both = [...fields, { id: "f_c", name: "Total", key: "total_2" }];
    expect(theCalled(both, "Total", of)?.id).toBe("f_c");
    // In another case it is no one's exact name: the name of one and the key of the other.
    expect(called(both, "TOTAL", of).map((f) => f.id)).toEqual(["f_a", "f_c"]);
    expect(theCalled(both, "TOTAL", of)).toBeUndefined();
    // A key lost the signs and the «ñ» of its name: a word with others is not that one.
    const signs = [
      { id: "f_d", name: "C#", key: "c" },
      { id: "f_e", name: "C++", key: "c_2" },
      { id: "f_f", name: "Precio (€)", key: "precio" },
      { id: "f_g", name: "Ano", key: "ano" },
    ];
    expect(theCalled(signs, "c++", of)?.id).toBe("f_e");
    expect(theCalled(signs, "precio", of)?.id).toBe("f_f");
    for (const said of ["Precio ($)", "Año"]) expect(called(signs, said, of), said).toEqual([]);
  });

  it("D-103 · a name is used once however it is written, and a new option takes a free id while it fits", () => {
    expect(sameName("Categorías", " categorias ")).toBe(true);
    expect(sameName("Año", "Ano")).toBe(false);
    expect(nameTaken(LIST, "LEIDO")).toBe(true);
    expect(nameTaken(LIST, "LEIDO", "o_2")).toBe(false);
    expect(nameKey("Fecha de fin")).toBe("fecha_de_fin");
    expect(nameKey("Fecha de fin", "-")).toBe("fecha-de-fin");
    expect(nameKey("¿?")).toBe("");
    expect(freeId("f_total", (id) => ["f_total", "f_total_2"].includes(id))).toBe("f_total_3");
    expect(newOption([option("o_c", "C")], " C++ ", L)).toEqual(option("o_c_2", "C++"));
    const full = Array.from({ length: MAX_OPTIONS }, (_, i) => option(`o_n${i}`, `N ${i}`));
    expect(newOption(full, "Otra", L)).toBeNull();
  });

  it("D-103 · a relation names a record by its id or its title, in the collection it points to and those inside; every one that has the title is said", () => {
    const type = (id: string, parent?: string) =>
      ({ id, name: id, fields: [], titleField: "f_t", ...(parent ? { parent } : {}) }) as unknown;
    const schema = {
      types: { t_a: type("t_a"), t_b: type("t_b", "t_a"), t_c: type("t_c") } as Record<
        string,
        TypeDef
      >,
    } as Schema;
    const rows: Record<string, [string, string][]> = {
      t_a: [
        ["e_1", "Ana Pérez"],
        ["e_2", "Luis"],
      ],
      t_b: [["e_3", "luis "]],
      t_c: [["e_4", "Marta"]],
    };
    const list = (t: string) =>
      (rows[t] ?? []).map(
        ([id, title]) => ({ id, type: t, values: { f_t: title } }) as unknown as Entity,
      );
    const to = relationTargets(schema, "t_a", list);
    expect(relationIds(to, "e_3")).toEqual(["e_3"]);
    expect(relationIds(to, " ana pérez")).toEqual(["e_1"]);
    expect(relationIds(to, "[[Ana Pérez|Ana]]")).toEqual(["e_1"]);
    // A title keeps its accents (D-71).
    expect(relationIds(to, "Ana Perez")).toEqual([]);
    expect(plainTitle("Pe\u0301rez ")).toBe(plainTitle("pérez"));
    expect(relationIds(to, "Luis")).toEqual(["e_2", "e_3"]);
    expect(relationIds(to, "Marta")).toEqual([]);
    expect(relationIds(to, "e_4")).toEqual([]);
    expect(relationIds(to, null)).toEqual([]);
  });
});
