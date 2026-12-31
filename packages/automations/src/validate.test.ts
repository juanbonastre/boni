// Validation (docs/automatizaciones.md §5.1, §5.3, §5.10): every problem points at its step, its parameter or its
// arrow, in a fixed order, and the same automation saved in another order gives the same list.

import { describe, expect, it } from "vitest";
import { rng } from "../../entities/src/random.test-util.ts";
import { arrivingFields } from "./arriving.ts";
import { cite, collection, ids, knowing, sketch } from "./automation.test-util.ts";
import { CATALOGUE } from "./catalogue.ts";
import type { CollectionShape } from "./effects.ts";
import { resume, run } from "./engine.ts";
import { type Automation, MAIN, OUT, parseAutomation } from "./format.ts";
import type { ParamValue } from "./paramValue.ts";
import { runTest } from "./partial.ts";
import { deps, OWN, outOf, store } from "./run.test-util.ts";
import { canRun, lostFields, PROBLEMS, validate, WARNINGS } from "./validate.ts";
import { publishChecks } from "./versions.ts";

const next = ids(3);
const items = collection(next, ["text", "number", "date", "checkbox"]);
const [NAME, TOTAL, WHEN] = items.fields.map((f) => f.key) as [string, string, string];

/** A trigger, a search in a collection, a «Si» over what it found and an edit on each branch. */
function sample() {
  return sketch(4)
    .step("Inicio", "manual", { fields: [{ key: "minimo", name: "Mínimo", type: "number" }] })
    .step("Buscar", "collection", {
      collection: items.key,
      action: "find",
      where: [{ field: TOTAL, op: "gt", value: cite("$json.minimo") }],
      sort: [{ field: WHEN, direction: "desc" }],
    })
    .step("Si", "if", { where: [{ field: TOTAL, op: "gt", value: 100 }] })
    .step("Grandes", "edit", {
      fields: [{ field: "nombre", value: cite(`$('Buscar').item.${NAME}`) }],
    })
    .step("Resto", "edit", {
      fields: [{ field: "desde", value: cite("$('Inicio').first().minimo") }],
    })
    .arrow("Inicio", "Buscar")
    .arrow("Buscar", "Si")
    .arrow("Si", "Grandes", OUT.yes)
    .arrow("Si", "Resto", OUT.no);
}

describe("validation", () => {
  it("an automation that makes sense has no problem", () => {
    expect(validate(sample().build(), knowing(items))).toEqual([]);
  });

  it("the same automation with its steps, arrows and keys saved in another order gives the same problems", () => {
    const s = sample()
      .step("Suelto", "limit", { count: "tres", extra: 1 })
      .step("Otro", "limit", {})
      .arrow("Suelto", "Otro");
    const a = s.build();
    a.steps[3] = { ...(a.steps[3] as (typeof a.steps)[number]), name: "Si" };
    a.arrows.push({
      from: { step: s.id("Si"), output: "talvez" },
      to: { step: s.id("Resto"), input: MAIN },
    });
    const want = validate(a, knowing(items));
    expect(want.length).toBeGreaterThan(5);
    const r = rng(11);
    const shuffle = <T>(xs: T[]) =>
      xs
        .map((x) => [r.next(), x] as const)
        .sort((x, y) => x[0] - y[0])
        .map(([, x]) => x);
    for (let i = 0; i < 20; i++) {
      const order = shuffle(a.arrows.map((_, j) => j));
      const b = {
        ...a,
        steps: shuffle(a.steps).map((st) => ({
          ...st,
          params: Object.fromEntries(shuffle(Object.entries(st.params))),
        })),
        arrows: order.map((j) => a.arrows[j] as (typeof a.arrows)[number]),
      };
      // Arrows are pointed at by their index: the same problems, at the arrows' new places.
      const moved = want.map((p) =>
        p.arrow === undefined ? p : { ...p, arrow: order.indexOf(p.arrow) },
      );
      const got = validate(b, knowing(items));
      const key = (p: (typeof want)[number]) => JSON.stringify(p);
      expect(got.filter((p) => p.arrow === undefined)).toEqual(
        moved.filter((p) => p.arrow === undefined),
      );
      expect(
        got
          .filter((p) => p.arrow !== undefined)
          .map(key)
          .sort(),
      ).toEqual(
        moved
          .filter((p) => p.arrow !== undefined)
          .map(key)
          .sort(),
      );
    }
  });

  it("steps: no trigger, a repeated id, an empty or repeated name, a setting out of range", () => {
    const s = sketch()
      .step("Uno", "limit", { count: 1 }, { retry: { times: 6, waitMs: 0 } })
      .step("Uno", "limit", { count: 1 }, { retry: { times: 2, waitMs: -1 } })
      .step(" ", "limit", { count: 1 })
      .arrow("Uno", " ");
    const a = s.build();
    a.steps.push(structuredClone(a.steps[2] as (typeof a.steps)[number]));
    const codes = validate(a, knowing()).map((p) => [p.code, p.step, p.param ?? null]);
    const [first, second, blank] = a.steps.map((x) => x.id) as [string, string, string];
    expect(codes).toEqual([
      ["trigger.none", undefined, null],
      ["step.duplicateName", first, null],
      ["step.settings", first, "retry"],
      ["step.unreachable", first, null],
      ["step.duplicateName", second, null],
      ["step.settings", second, "retry"],
      ["step.unreachable", second, null],
      ["step.emptyName", blank, null],
      ["step.unreachable", blank, null],
      ["step.duplicateId", blank, null],
    ]);
  });

  it("parameters: required, of the wrong kind, a list too short, a condition missing, fields and collections unknown", () => {
    const s = sketch()
      .step("Inicio", "manual", { fields: [{ key: "a", name: "A", type: "text" }] })
      .step("Sin colección", "collection", { action: "find" })
      .step("Otra colección", "collection", { collection: "t_ninguna", action: "get", row: "e_x" })
      .step("Mal campo", "collection", {
        collection: items.key,
        action: "update",
        target: "matching",
        where: [{ field: "f_ninguno", op: "is", value: "x" }],
        fields: [{ field: TOTAL, value: 1 }, { field: TOTAL, value: 2 }, { field: "f_otro" }],
      })
      .step("Sin condición", "collection", {
        collection: items.key,
        action: "trash",
        target: "matching",
      })
      .step("Mal valor", "limit", { count: "tres", from: "medio" })
      .step("Sin reglas", "switch", { rules: [] })
      .step("Mala regla", "filter", {
        where: [
          { field: "a", op: "más", value: [1] },
          { join: "and", rules: [{ join: "or", rules: [] }] },
        ],
      })
      .arrow("Inicio", "Sin colección")
      .arrow("Inicio", "Otra colección")
      .arrow("Inicio", "Mal campo")
      .arrow("Inicio", "Sin condición")
      .arrow("Inicio", "Mal valor")
      .arrow("Inicio", "Sin reglas")
      .arrow("Inicio", "Mala regla");
    const got = validate(s.build(), knowing(items)).map((p) => [p.code, p.param, p.detail]);
    const by = (name: string) =>
      validate(s.build(), knowing(items))
        .filter((p) => p.step === s.id(name))
        .map((p) => [p.code, p.param, p.detail]);
    expect(by("Sin colección")).toEqual([["param.required", "collection", undefined]]);
    expect(by("Otra colección")).toEqual([
      ["collection.unknown", "collection", { collection: "t_ninguna" }],
    ]);
    expect(by("Mal campo")).toEqual([
      ["field.unknown", "where.0.field", { field: "f_ninguno" }],
      ["param.value", "fields.1.field", undefined],
      ["field.unknown", "fields.2.field", { field: "f_otro" }],
    ]);
    expect(by("Sin condición")).toEqual([["param.condition", "where", undefined]]);
    expect(by("Mal valor")).toEqual([
      ["param.value", "count", undefined],
      ["param.value", "from", undefined],
    ]);
    expect(by("Sin reglas")).toEqual([["param.value", "rules", undefined]]);
    expect(by("Mala regla")).toEqual([
      ["param.value", "where.0.op", undefined],
      ["param.value", "where.0.value", undefined],
      ["param.value", "where.1.rules.0", undefined],
    ]);
    expect(got.length).toBe(12);
  });

  describe("what the rows that arrive bring", () => {
    const at = (type: "select" | "text", key: string, options?: string[]) => ({
      key,
      type,
      ...(options ? { options } : {}),
    });
    // Two collections: both have a «Título»; «estado» is only the first's, and «tipo» has other options in each.
    const tasks: CollectionShape = {
      key: "t_tareas",
      fields: [
        at("text", "titulo"),
        at("select", "estado", ["o_bloqueada", "o_hecha"]),
        at("select", "tipo", ["o_a"]),
      ],
    };
    const notes: CollectionShape = {
      key: "t_notas",
      fields: [at("text", "titulo"), at("select", "tipo", ["o_b"])],
    };
    /** «Buscar filas» of `key`, then a step of `type`. */
    const behind = (key: string, type: string, params: Record<string, ParamValue>) =>
      sketch(9)
        .step("Inicio", "manual")
        .step("Buscar", "collection", { collection: key, action: "find" })
        .step("Paso", type, params)
        .arrow("Inicio", "Buscar")
        .arrow("Buscar", "Paso");
    /** What `lostFields` finds, the same as `validate` does. */
    const lost = (s: ReturnType<typeof sketch>) => {
      const found = lostFields(s.build(), knowing(tasks, notes));
      const all = validate(s.build(), knowing(tasks, notes));
      expect(all.filter((p) => p.severity === "error")).toEqual(found);
      return found.map((p) => [p.code, p.severity, p.step === s.id("Paso"), p.param, p.detail]);
    };
    const gone = (param: string) => [
      "field.unknown",
      "error",
      true,
      param,
      { field: "estado", input: MAIN },
    ];
    const blocked = { field: "estado", op: "is", value: "o_bloqueada" };

    it("a condition over a field the collection before no longer brings says which, in a group and in a rule too", () => {
      expect(lost(behind(tasks.key, "filter", { where: [blocked] }))).toEqual([]);
      expect(lost(behind(notes.key, "filter", { where: [blocked] }))).toEqual([
        gone("where.0.field"),
      ]);
      expect(lost(behind(notes.key, "if", { where: [{ join: "or", rules: [blocked] }] }))).toEqual([
        gone("where.0.rules.0.field"),
      ]);
      expect(
        lost(behind(notes.key, "switch", { rules: [{ id: "r_1", name: "Sí", where: [blocked] }] })),
      ).toEqual([gone("rules.0.where.0.field")]);
    });

    it("so does a field to sort, to compare, to group or to split by", () => {
      for (const [type, params, param] of [
        ["sort", { by: [{ field: "estado", direction: "asc" }] }, "by.0.field"],
        ["dedupe", { by: "fields", fields: [{ field: "estado" }] }, "fields.0.field"],
        ["group", { by: [{ field: "estado" }], measures: [{ measure: "count" }] }, "by.0.field"],
        ["split", { field: "estado" }, "field"],
      ] as const) {
        const p = params as unknown as Record<string, ParamValue>;
        expect(lost(behind(tasks.key, type, p)), type).toEqual([]);
        expect(lost(behind(notes.key, type, p)), type).toEqual([gone(param)]);
      }
      // «Editar campos» writes a field the rows need not have.
      expect(
        lost(behind(notes.key, "edit", { fields: [{ field: "estado", value: "x" }] })),
      ).toEqual([]);
    });

    it("the same field with other options: the value chosen is said to be none of them, also in the step that searches", () => {
      const kind = { field: "tipo", op: "is", value: "o_a" };
      const other = (param: string) => [
        "param.value",
        "error",
        true,
        param,
        { option: "o_a", field: "tipo" },
      ];
      expect(lost(behind(tasks.key, "filter", { where: [kind] }))).toEqual([]);
      expect(lost(behind(notes.key, "filter", { where: [kind] }))).toEqual([
        other("where.0.value"),
      ]);
      const find = { collection: notes.key, action: "find", where: [kind] };
      expect(lost(behind(tasks.key, "collection", find))).toEqual([other("where.0.value")]);
      const create = {
        collection: notes.key,
        action: "create",
        fields: [{ field: "tipo", value: "o_a" }],
      };
      expect(lost(behind(tasks.key, "collection", create))).toEqual([other("fields.0.value")]);
      // Nothing to compare with an option: no value yet, an expression, «está vacío».
      const quiet: ParamValue[] = [
        { field: "tipo", op: "is" },
        { field: "tipo", op: "is", value: cite("$json.tipo") },
        { field: "tipo", op: "empty" },
      ];
      for (const rule of quiet)
        expect(lost(behind(notes.key, "filter", { where: [rule] }))).toEqual([]);
    });

    it("through the steps between, as the engine makes their rows, and nothing is said where they are not known", () => {
      const s = sketch(10)
        .step("Inicio", "manual", { fields: [{ key: "minimo", name: "Mínimo", type: "number" }] })
        .step("Notas", "collection", { collection: notes.key, action: "find" })
        .step("Tareas", "collection", { collection: tasks.key, action: "find" })
        .step("Marcar", "edit", { fields: [{ field: "marca", value: "x" }] })
        .step("Solo la marca", "edit", { fields: [{ field: "marca", value: "x" }], keep: "none" })
        .step("Contar", "group", { by: [{ field: "tipo" }], measures: [{ measure: "count" }] })
        .step("Cuándo", "date", { action: "add", date: "2026-01-01", amount: 1, to: "dia" })
        .step("Código", "code", { source: "return $input.all()" })
        .step("Combinar", "combine", { by: "all" })
        .step("Lista", "join", {})
        .step("Apagado", "group", { by: [{ field: "tipo" }], measures: [{ measure: "count" }] })
        .step("Paso", "limit", { count: 1 });
      const a = s
        .arrow("Inicio", "Notas")
        .arrow("Notas", "Marcar")
        .arrow("Marcar", "Solo la marca")
        .arrow("Notas", "Contar")
        .arrow("Notas", "Cuándo")
        .arrow("Notas", "Código")
        .arrow("Notas", "Combinar", MAIN, "a")
        .arrow("Tareas", "Combinar", MAIN, "b")
        .arrow("Notas", "Lista")
        .arrow("Notas", "Apagado")
        .build();
      const off = a.steps.find((x) => x.name === "Apagado");
      if (off) off.settings = { off: true };
      const collection = (key: string) => [tasks, notes].find((c) => c.key === key);
      const from = (names: string[], output: string = MAIN) => {
        const arrows = names.map((n) => ({
          from: { step: s.id(n), output },
          to: { step: s.id("Paso"), input: MAIN },
        }));
        const fields = arrivingFields({ ...a, arrows: [...a.arrows, ...arrows] }, collection)(
          s.id("Paso"),
          MAIN,
        );
        return fields && [...fields.keys()].sort();
      };
      expect(from(["Inicio"])).toEqual(["minimo"]);
      expect(from(["Marcar"])).toEqual(["marca", "tipo", "titulo"]);
      expect(from(["Solo la marca"])).toEqual(["marca"]);
      expect(from(["Contar"])).toEqual(["count", "tipo"]);
      expect(from(["Cuándo"])).toEqual(["dia", "tipo", "titulo"]);
      expect(from(["Combinar"])).toEqual(["estado", "tipo", "titulo"]);
      expect(from(["Lista"])).toEqual(["tipo", "titulo"]);
      expect(from(["Apagado"])).toEqual(["tipo", "titulo"]);
      // Rows of two steps by one input: a field of either.
      expect(from(["Notas", "Tareas"])).toEqual(["estado", "tipo", "titulo"]);
      // Not known: a code, one of two that is not, the rows that failed, no arrow at all.
      expect(from(["Código"])).toBeUndefined();
      expect(from(["Notas", "Código"])).toBeUndefined();
      expect(from(["Marcar"], OUT.error)).toBeUndefined();
      expect(from([])).toBeUndefined();
    });

    it("«Probar» runs nothing and «Publicar» is stopped, both with the same problem", async () => {
      const s = behind(notes.key, "filter", { where: [blocked] });
      const a = s.build();
      const want = {
        code: "field.unknown",
        severity: "error",
        step: s.id("Paso"),
        param: "where.0.field",
        detail: { field: "estado", input: MAIN },
      };
      expect(publishChecks(a, knowing(tasks, notes)).blocks).toEqual([want]);
      const collections = store([notes], {}, next);
      const test = runTest(
        { automation: a, trigger: s.id("Inicio"), fields: { json: {}, label: OWN }, prints: {} },
        deps({ collections }),
      );
      await expect(test).rejects.toMatchObject({ problems: [want] });
    });

    it("a version already published goes on running as it did, waiting for an answer or repeated too, though «Publicar» would stop it now", async () => {
      const given = (automation: Automation, trigger: string) => ({
        automation,
        trigger,
        fields: { json: {}, label: OWN },
        test: false,
      });
      const row = { titulo: "Una", tipo: "o_b" };
      const other = { field: "tipo", op: "is", value: "o_a" };
      for (const rule of [blocked, other]) {
        const s = behind(notes.key, "filter", { where: [rule] });
        const a = s.build();
        expect(publishChecks(a, knowing(tasks, notes)).blocks).toHaveLength(1);
        const d = deps({ collections: store([notes], { [notes.key]: [row] }, next) });
        const input = given(a, s.id("Inicio"));
        const done = await run(input, d);
        expect(done.state).toBe("done");
        expect(outOf(done, s.id("Buscar"))).toHaveLength(1);
        expect(outOf(done, s.id("Paso"))).toEqual([]);
        await expect(resume(input, d, done, {})).rejects.toThrow("the run does not wait");
        const again = await runTest({ ...input, prints: {}, published: true }, d);
        expect(again.state).toBe("done");
      }
      // What stopped a run before still does: a field its own collection does not have.
      const s = behind(tasks.key, "collection", {
        collection: notes.key,
        action: "find",
        where: [blocked],
      });
      const d = deps({ collections: store([tasks, notes], {}, next) });
      await expect(run(given(s.build(), s.id("Inicio")), d)).rejects.toMatchObject({
        problems: [{ code: "field.unknown", detail: { field: "estado" } }],
      });
    });
  });

  it("expressions: code, a step that does not exist or does not come before, no current row, .item across rows remade", () => {
    const s = sketch()
      .step("Inicio", "manual", { fields: [{ key: "n", name: "N", type: "number" }] })
      .step("Agrupar", "group", { measures: [{ measure: "count" }] })
      .step("Después", "edit", {
        fields: [
          { field: "a", value: cite("$json.n * 2") },
          { field: "b", value: cite("$('Nadie').item.n") },
          { field: "c", value: cite("$('Al lado').item.n") },
          { field: "d", value: cite("$('Inicio').item.n") },
          { field: "e", value: cite("$('Inicio').first().n") },
          { field: "f", value: cite("$('Agrupar').item.count") },
        ],
      })
      .step("Al lado", "limit", { count: cite("$('Inicio').first().n") })
      .step("Todas", "limit", { count: cite("$json.n") })
      .arrow("Inicio", "Agrupar")
      .arrow("Agrupar", "Después")
      .arrow("Inicio", "Al lado")
      .arrow("Agrupar", "Todas");
    const by = (name: string) =>
      validate(s.build(), knowing())
        .filter((p) => p.step === s.id(name))
        .map((p) => [p.code, p.param, p.detail]);
    expect(by("Después")).toEqual([
      ["expr.code", "fields.0.value", undefined],
      ["expr.unknownStep", "fields.1.value", { name: "Nadie" }],
      ["expr.notBefore", "fields.2.value", { name: "Al lado" }],
      [
        "expr.cannotPair",
        "fields.3.value",
        { name: "Inicio", by: "Agrupar", first: "$('Inicio').first().n", all: "$('Inicio').all()" },
      ],
    ]);
    expect(by("Al lado")).toEqual([]);
    expect(by("Todas")).toEqual([["expr.noCurrentRow", "count", undefined]]);
  });

  it("results: «Agrupar» and «Contar o sumar» name each <measure>_<field>; two with one name, or one named like a field grouped by, do not validate", () => {
    const s = sketch()
      .step("Inicio", "manual")
      .step("Bien", "group", {
        by: [{ field: "k" }],
        measures: [
          { measure: "count" },
          { measure: "count", field: "n" },
          { measure: "sum", field: "n" },
        ],
      })
      .step("Dos veces", "group", {
        measures: [
          { measure: "sum", field: "n" },
          { measure: "sum", field: "n" },
        ],
      })
      .step("Como un campo", "group", {
        by: [{ field: "count" }],
        measures: [{ measure: "count" }],
      })
      .step("Contar", "collection", {
        collection: items.key,
        action: "aggregate",
        measure: "sum",
        field: TOTAL,
        groupBy: NAME,
      })
      .arrow("Inicio", "Bien")
      .arrow("Inicio", "Dos veces")
      .arrow("Inicio", "Como un campo")
      .arrow("Inicio", "Contar");
    const found = validate(s.build(), knowing(items)).filter((p) => p.code === "param.sameName");
    expect(found.map((p) => [p.step, p.param, p.detail])).toEqual([
      [s.id("Dos veces"), "measures.1", { name: "sum_n" }],
      [s.id("Como un campo"), "measures.0", { name: "count" }],
    ]);
    expect(found.every((p) => p.severity === "error")).toBe(true);
  });
  it("warnings: a step no trigger reaches, a branch left unconnected; neither stops a run", () => {
    const s = sketch()
      .step("Inicio", "manual", { fields: [{ key: "a", name: "A", type: "text" }] })
      .step("Si", "if", { where: [{ field: "a", op: "not_empty" }] })
      .step("Suelto", "limit", { count: 1 })
      .arrow("Inicio", "Si");
    const problems = validate(s.build(), knowing());
    expect(problems).toEqual([
      {
        code: "output.unconnected",
        severity: "warning",
        step: s.id("Si"),
        detail: { output: OUT.yes },
      },
      {
        code: "output.unconnected",
        severity: "warning",
        step: s.id("Si"),
        detail: { output: OUT.no },
      },
      { code: "step.unreachable", severity: "warning", step: s.id("Suelto") },
    ]);
    expect(canRun(problems)).toBe(true);
    for (const w of WARNINGS) expect(PROBLEMS).toContain(w);
  });

  it("never throws on what parseAutomation reads, whatever its parameters hold", () => {
    const r = rng(5);
    const types = [...CATALOGUE.map((t) => t.type), "nada"];
    const keys = [
      "collection",
      "action",
      "where",
      "fields",
      "rules",
      "by",
      "count",
      "measures",
      "target",
      "x",
    ];
    const value = (depth: number): ParamValue => {
      switch (r.int(depth > 2 ? 5 : 8)) {
        case 0:
          return null;
        case 1:
          return r.int(100) - 50;
        case 2:
          return r.pick(["", "find", "matching", "a", items.key, NAME, "and"]);
        case 3:
          return r.int(2) === 0;
        case 4:
          return cite(r.pick(["$json.a", "$('S0').item.a", "$('S1').first().b", "$json.a + 1"]));
        case 5:
          return Array.from({ length: r.int(4) }, () => value(depth + 1));
        default:
          return Object.fromEntries(
            Array.from({ length: r.int(4) }, () => [
              r.pick([...keys, "field", "op", "value", "join", "id"]),
              value(depth + 1),
            ]),
          );
      }
    };
    for (let i = 0; i < 300; i++) {
      const s = sketch(i);
      const n = 1 + r.int(6);
      for (let j = 0; j < n; j++)
        s.step(
          `S${j}`,
          r.pick(types),
          Object.fromEntries(Array.from({ length: r.int(5) }, () => [r.pick(keys), value(0)])),
          r.int(3)
            ? undefined
            : { onError: "errorOutput", retry: { times: r.int(9) - 2, waitMs: 0 } },
        );
      for (let j = 0; j < r.int(8); j++)
        s.arrow(
          `S${r.int(n)}`,
          `S${r.int(n)}`,
          r.pick([MAIN, OUT.yes, OUT.error, "r1"]),
          r.pick([MAIN, "a", "b"]),
        );
      const a = parseAutomation(JSON.parse(JSON.stringify(s.build())));
      expect(() => validate(a, knowing(items))).not.toThrow();
    }
  });
});
