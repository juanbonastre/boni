/** What a step names that is no longer there, in the editor's words (lost.ts): the collection before a condition changed. */
import { type Automation, FORMAT, type ParamValue, type Step } from "@boni/automations";
import { describe, expect, it } from "vitest";
import { AgentApi, type DataType } from "../core/agent.ts";
import { translator } from "../i18n.ts";
import { lostField, lostNames, lostOf } from "./lost.ts";
import { checkLines } from "./publishing.ts";
import { said } from "./words.ts";

const type = (key: string, name: string, fields: unknown[]) =>
  ({ id: `t_${key}`, key, name, icon: "", fields }) as unknown as DataType;
const TYPES = [
  type("tareas", "Tareas", [
    { id: "f_1", key: "titulo", name: "Título", type: "text" },
    { id: "f_2", key: "importe", name: "Importe", type: "number" },
    {
      id: "f_3",
      key: "estado",
      name: "Estado",
      type: "select",
      options: [{ id: "o_curso", name: "En curso" }],
    },
  ]),
  type("obras", "Obras", [
    { id: "f_4", key: "titulo", name: "Título", type: "text" },
    {
      id: "f_5",
      key: "estado",
      name: "Fase",
      type: "select",
      options: [{ id: "o_obra", name: "En obra" }],
    },
  ]),
];
/** A «Buscar filas» in `collection` and a «Filtrar» after it with one condition. */
const draft = (collection: string, rule: Record<string, ParamValue>): Automation => {
  const step = (id: string, kind: string, params: Step["params"]): Step => ({
    id,
    name: id,
    type: kind,
    params,
  });
  return {
    format: FORMAT,
    id: "a_01jx8x0t2v4x6z8b0d2f4h6k9p",
    version: 0,
    name: "Avisar",
    steps: [
      step("s_a", "manual", {}),
      step("s_b", "collection", { collection, action: "find" }),
      step("s_c", "filter", { where: [rule] }),
    ],
    arrows: [
      { from: { step: "s_a", output: "main" }, to: { step: "s_b", input: "main" } },
      { from: { step: "s_b", output: "main" }, to: { step: "s_c", input: "main" } },
    ],
    settings: {},
  };
};
const words = (lang: "es" | "en", a: Automation) =>
  (lostOf(a, TYPES).get("s_c") ?? []).map((p) =>
    said(translator(lang), "problem", p, lang, lostNames(TYPES)),
  );

describe("the fields and options that are no longer there", () => {
  const amount = { field: "importe", op: "gt", value: 5 };
  const doing = { field: "estado", op: "is", value: "o_curso" };

  it("AU-83 · a condition over a field the collection before does not have marks its step and says it by its name, in both languages", () => {
    expect(lostOf(draft("tareas", amount), TYPES).size).toBe(0);
    expect([...lostOf(draft("obras", amount), TYPES).keys()]).toEqual(["s_c"]);
    expect(words("es", draft("obras", amount))).toEqual([
      "Falta el campo «Importe» en las filas que llegan",
    ]);
    expect(words("en", draft("obras", amount))).toEqual([
      "The field «Importe» is missing from the rows that arrive",
    ]);
  });

  it("AU-83 · the same field with other options says the option chosen, and an option nobody has any more has no name", () => {
    expect(words("es", draft("tareas", doing))).toEqual([]);
    expect(words("es", draft("obras", doing))).toEqual(["«Estado» no tiene la opción «En curso»"]);
    expect(words("en", draft("obras", doing))).toEqual(["«Estado» has no option «En curso»"]);
    expect(words("es", draft("obras", { ...doing, value: "o_nada" }))).toEqual([
      "Este valor no vale aquí",
    ]);
  });

  it("AU-83 · the field is offered as its own collection has it, so what was chosen stays in the editor; one nobody has, by its key", () => {
    expect(lostField(TYPES, "importe")).toMatchObject({ name: "Importe", type: "number" });
    expect(lostField(TYPES, "estado", "o_obra")).toMatchObject({ name: "Fase" });
    expect(lostField(TYPES, "ninguno")).toEqual({ key: "ninguno", name: "ninguno", type: "text" });
  });

  it("AU-83 · nothing is marked until the collections are known", () => {
    expect(lostOf(draft("obras", amount), null).size).toBe(0);
    expect(lostOf(draft("obras", amount), []).size).toBe(0);
  });

  it("AU-83 · a field the collection has and no screen shows is not lost, as the server's answer says it", async () => {
    const types = TYPES.map((d) => (d.key === "obras" ? { ...d, hiddenKeys: ["importe"] } : d));
    const request = async () => ({
      ok: true as const,
      status: 200,
      body: JSON.stringify({ types }),
    });
    const hidden = await new AgentApi({ request }).dataTypes();
    expect(lostOf(draft("obras", amount), hidden).size).toBe(0);
  });

  it("AU-96 · «Antes de publicar» says the field that is missing by its name", () => {
    const blocks = lostOf(draft("obras", amount), TYPES).get("s_c") ?? [];
    const lines = checkLines(
      translator("es"),
      { blocks: [...blocks], looks: [] } as unknown as Parameters<typeof checkLines>[1],
      "es",
      () => undefined,
      lostNames(TYPES),
    );
    expect(lines.map((l) => l.text)).toEqual(["Falta el campo «Importe» en las filas que llegan"]);
  });
});
