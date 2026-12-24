// What the editor of a «Código» step reads from the core (docs/automatizaciones.md §5.4), each test with its rule's
// id in its name (`make check` reads them).
import {
  AGENT_TOOLS,
  type Automation,
  CODE_LIMITS,
  completions,
  FORMAT,
  renameCollectionInCode,
  type Step,
  validate,
} from "@boni/automations";
import { describe, expect, it } from "vitest";
import { lineSpan } from "../components/AutomationCode.tsx";
import type { DataType } from "../core/agent.ts";
import { codeCitation } from "./cite.ts";
import type { StepTest } from "./client.ts";
import {
  codeBlocked,
  codeContextOf,
  codeSource,
  consoleOf,
  readsSource,
  sourceProblems,
  toolDrafts,
  toolNameProblem,
  toolSource,
} from "./code.ts";
import { connectCollection } from "./edit.ts";

const libros = {
  id: "c_libros",
  key: "libros",
  name: "Libros",
  icon: "book",
  titleField: "titulo",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text" },
    { id: "f_paginas", key: "paginas", name: "Páginas", type: "number" },
  ],
  count: 3000,
  level: "full",
} as unknown as DataType;
const tareas = { ...libros, id: "c_tareas", key: "tareas", name: "Tareas" } as DataType;
const step = (id: string, type: string, name: string, params: Step["params"] = {}): Step => ({
  id,
  name,
  type,
  params,
});
const withCode = (source: string, more: Partial<Step> = {}): Automation => ({
  format: FORMAT,
  id: "a_01jejemplo",
  version: 0,
  name: "Calcular con código",
  steps: [
    step("s_inicio", "manual", "Disparado por el usuario"),
    step("s_buscar", "collection", "Buscar filas en Libros", {
      action: "find",
      collection: "libros",
    }),
    { ...step("s_codigo", "code", "Código", { source }), ...more },
  ],
  arrows: [
    { from: { step: "s_inicio", output: "main" }, to: { step: "s_buscar", input: "main" } },
    { from: { step: "s_buscar", output: "main" }, to: { step: "s_codigo", input: "main" } },
  ],
  settings: {},
});
const done = { state: "done", at: 1, ms: 5, in: {}, out: { main: 3 } } as unknown as StepTest;
const fields = [
  { key: "titulo", name: "Título", type: "text" },
  { key: "paginas", name: "Páginas", type: "number" },
];
const contextOf = (a: Automation, tests: Record<string, StepTest> = { s_buscar: done }) =>
  codeContextOf([libros, tareas], a, tests, (id) => (id === "s_buscar" ? fields : []));
const code = (a: Automation) => a.steps.find((s) => s.id === "s_codigo") as Step;

describe("the editor of «Código»", () => {
  it("AU-36 · a step that does not exist is an error marked at its place; a field the cited step's last test did not give is a warning that lets it be tested; untested, nothing is said of its fields", () => {
    const source =
      "const x = $('Nadie').first();\nreturn [{ n: $('Buscar filas en Libros').first().nada }];";
    const a = withCode(source);
    const { marks, whole } = sourceProblems(codeSource(code(a)), a, contextOf(a));
    expect(whole).toEqual([]);
    expect(marks.map((m) => [m.code, m.severity, source.slice(m.from, m.to)])).toEqual([
      ["expr.unknownStep", "error", "$('Nadie')"],
      ["code.fieldNotGiven", "warning", "$('Buscar filas en Libros')"],
    ]);
    expect(codeBlocked(code(a), a, contextOf(a))).toBe("errors");
    const warned = withCode("return [{ n: $('Buscar filas en Libros').first().nada }];");
    expect(codeBlocked(code(warned), warned, contextOf(warned))).toBeNull();
    // The step before not tested: nothing to compare its fields with.
    expect(sourceProblems(codeSource(code(warned)), warned, contextOf(warned, {})).marks).toEqual(
      [],
    );
    expect(codeBlocked(code(withCode("  \n")), withCode("  \n"), contextOf(withCode("")))).toBe(
      "empty",
    );
  });

  it("AU-36 · what the editor underlines is what validation says, no more and no less: the problems the server's validation gives for the same draft are the marks, each at its place", () => {
    const sources = [
      "return [];",
      "const x = $('Nadie').first();\nreturn [{ n: $('Buscar filas en Libros').first().nada }];",
      "return [{ n: $json.titulo }];",
      "return [$col('Tareas').count(), $col('Otra').count()];",
      "const t = await algo();\nreturn [];",
      "return [{ n: fetch('x') }];",
      "for (const l of $input.all()) l.n = $('Buscar filas en Libros').first().paginas;\nreturn $input.all();",
    ];
    for (const source of sources) {
      const a = withCode(source);
      const ctx = contextOf(a);
      const said = validate(a, ctx)
        .filter((p) => p.step === "s_codigo" && p.param === "source")
        .filter((p) => typeof (p.detail as { from?: unknown } | undefined)?.from === "number")
        .map((p) => {
          const d = p.detail as { from: number; to: number };
          return [p.code, p.severity, d.from, d.to];
        });
      const marked = sourceProblems(codeSource(code(a)), a, ctx).marks.map((m) => [
        m.code,
        m.severity,
        m.from,
        m.to,
      ]);
      expect(marked, source).toEqual(said);
    }
    // Not a vacuous table: most of its sources are marked.
    const marked = sources.filter(
      (s) =>
        sourceProblems(codeSource(code(withCode(s))), withCode(s), contextOf(withCode(s))).marks
          .length,
    );
    expect(marked.length).toBeGreaterThanOrEqual(4);
  });

  it("AU-35 · a source over its limit is said whole, not marked, and stops «Probar paso»", () => {
    const a = withCode(`return [];\n${"//".repeat(CODE_LIMITS.sourceChars)}`);
    const { marks, whole } = sourceProblems(codeSource(code(a)), a, contextOf(a));
    expect(marks).toEqual([]);
    expect(whole).toMatchObject([
      {
        code: "code.long",
        detail: { max: CODE_LIMITS.sourceChars, got: CODE_LIMITS.sourceChars * 2 + 11 },
      },
    ]);
    expect(codeBlocked(code(a), a, contextOf(a))).toBe("errors");
  });

  it("AU-31 · a collection cited and not connected is named once to connect; connecting it reads it with no limits and nothing more, and the problem goes", () => {
    const a = withCode(
      "return [$col('Tareas').count(), $col('Tareas').count(), $col('Libros').count()];",
      {
        connections: [
          { collection: "libros", read: {}, create: false, update: false, remove: false },
        ],
      },
    );
    const before = sourceProblems(codeSource(code(a)), a, contextOf(a));
    expect(before.notConnected).toEqual(["tareas"]);
    expect(before.marks.filter((m) => m.code === "code.notConnected")).toHaveLength(1);
    const after = connectCollection(a, "s_codigo", "tareas");
    expect(code(after).connections).toEqual([
      { collection: "libros", read: {}, create: false, update: false, remove: false },
      { collection: "tareas", read: {}, create: false, update: false, remove: false },
    ]);
    expect(sourceProblems(codeSource(code(after)), after, contextOf(after)).notConnected).toEqual(
      [],
    );
    expect(codeBlocked(code(after), after, contextOf(after))).toBeNull();
    // Connected already: the draft as it was.
    expect(connectCollection(after, "s_codigo", "libros")).toBe(after);
  });

  it("AU-192 · with the names the version that runs kept, a citation by a collection's name of before is `code.collectionRenamed` with today's name, once per name; its rewrite leaves no problem; without them, it is unknown", () => {
    const a = withCode("return [$col('Lecturas').count(), $col('Lecturas').count()];", {
      connections: [
        { collection: "libros", read: {}, create: false, update: false, remove: false },
      ],
    });
    const kept = { s_codigo: { Lecturas: "libros" } };
    const ctx = codeContextOf([libros, tareas], a, { s_buscar: done }, () => fields, kept);
    const found = sourceProblems(codeSource(code(a)), a, ctx);
    expect(found.renamed).toEqual([{ name: "Lecturas", now: "Libros" }]);
    // The validation marks a name once, at its first citation; the button rewrites them all.
    expect(found.marks.filter((m) => m.code === "code.collectionRenamed")).toHaveLength(1);
    const source = renameCollectionInCode(String(code(a).params.source), "Lecturas", "Libros");
    expect(source).toBe("return [$col('Libros').count(), $col('Libros').count()];");
    const fixed = withCode(source, { connections: code(a).connections ?? [] });
    const again = sourceProblems(codeSource(code(fixed)), fixed, ctx);
    expect(again.renamed).toEqual([]);
    expect(again.marks).toEqual([]);
    // With no kept names (never published, a server before them), the old name is a collection that is not.
    const none = sourceProblems(codeSource(code(a)), a, contextOf(a));
    expect(none.renamed).toEqual([]);
    expect(none.marks.map((m) => m.code)).toContain("code.unknownCollection");
  });

  it("AU-33 · «Consola» paints only lines of text: anything else is left out, a level it does not know is a plain line, and what was dropped is counted", () => {
    const test = {
      ...done,
      console: {
        lines: [
          { level: "log", text: "fila <b>1</b>", line: 3, row: 0 },
          { level: "script", text: "nivel raro" },
          { level: "warn", text: { html: "<i>no</i>" } },
          "suelta",
        ],
        dropped: 340,
      },
    } as unknown as StepTest;
    expect(consoleOf(test)).toEqual({
      lines: [
        { level: "log", text: "fila <b>1</b>", line: 3, row: 0 },
        { level: "log", text: "nivel raro" },
      ],
      dropped: 340,
    });
    expect(
      consoleOf({ ...done, console: { lines: "x", dropped: -1 } } as unknown as StepTest),
    ).toEqual({
      lines: [],
      dropped: 0,
    });
    expect(consoleOf(undefined)).toEqual({ lines: [], dropped: 0 });
  });

  it("AU-33 · the line a failure names is found in the source to be marked, and one past its end is not", () => {
    const source = "const a = 1;\nconst b = 2;\nthrow new Error('x');";
    expect(lineSpan(source, 1)).toEqual({ from: 0, to: 12 });
    const third = lineSpan(source, 3);
    expect(third && source.slice(third.from, third.to)).toBe("throw new Error('x');");
    expect(lineSpan(source, 4)).toBeUndefined();
  });

  it("AU-25 · the context gives a collection by its key with each field's key, by its name only when one collection has it, and a step's fields only after a test of it that ended well", () => {
    const a = withCode("return [];");
    const ctx = codeContextOf(
      [libros, tareas, { ...tareas, id: "c_otra", key: "otra" } as DataType],
      a,
      { s_buscar: done },
      () => fields,
    );
    expect(ctx.collection("libros")?.fields.map((f) => f.key)).toEqual(["titulo", "paginas"]);
    expect(ctx.collectionNamed("Libros")).toBe("libros");
    expect(ctx.collectionNamed("Tareas")).toBeUndefined();
    expect(ctx.collectionName?.("libros")).toBe("Libros");
    expect(ctx.testedFields?.("Buscar filas en Libros")).toEqual([
      { key: "titulo", name: "Título" },
      { key: "paginas", name: "Páginas" },
    ]);
    const failed = { ...done, state: "failed" } as StepTest;
    const none = codeContextOf([libros], a, { s_buscar: failed }, () => fields);
    expect(none.testedFields?.("Buscar filas en Libros")).toBeUndefined();
  });
});

describe("the code of an «Agente»", () => {
  /** «Calcular con código» with an «Agente» in place of its «Código», connected to «Libros». */
  const withAgent = (params: Step["params"]): Automation =>
    withCode("", {
      type: "agent",
      params: { instructions: "Ordena los libros", ...params },
      connections: [
        { collection: "libros", read: {}, create: false, update: false, remove: false },
      ],
    });
  const tool = (more: Record<string, unknown> = {}) => ({
    name: "paginas_leidas",
    inputs: [{ name: "titulo", type: "text" }],
    code: "return $col('Libros').count();",
    ...more,
  });

  it("AU-51 · AU-36 · «Las hace este código» is marked as a «Código»'s source is, with the button that connects what it cites; empty or wrong, «Probar paso» waits, and with «Decididas por un modelo» its code, kept, stops nothing", () => {
    const wrong = "const a = $('Nada').first();\nreturn $col('Tareas').find({});";
    const a = withAgent({ reads: "code", code: wrong });
    const found = sourceProblems(readsSource(code(a)), a, contextOf(a));
    expect(found.marks.map((m) => [m.code, wrong.slice(m.from, m.to)])).toContainEqual([
      "expr.unknownStep",
      "$('Nada')",
    ]);
    expect(found.notConnected).toEqual(["tareas"]);
    expect(codeBlocked(code(a), a, contextOf(a))).toBe("errors");
    const empty = withAgent({ reads: "code", code: "  " });
    expect(codeBlocked(code(empty), empty, contextOf(empty))).toBe("empty");
    const kept = withAgent({ reads: "ai", code: wrong });
    expect(codeBlocked(code(kept), kept, contextOf(kept))).toBeNull();
    const right = withAgent({ reads: "code", code: "return $col('Libros').find({});" });
    expect(codeBlocked(code(right), right, contextOf(right))).toBeNull();
  });
  it("AU-58 · a code tool's marks are its own: another one half written hides none, an empty one or one with an error stops «Probar paso», and what is kept in another shape is read as empty, never thrown", () => {
    const bad = tool({ code: "return $('Nada').first();" });
    const a = withAgent({ tools: [{ name: "", inputs: [], code: "" }, bad] as never });
    const [first, second] = toolDrafts(code(a));
    if (!first || !second) throw new Error("tools");
    const marks = sourceProblems(toolSource(code(a), second), a, contextOf(a)).marks;
    expect(marks.map((m) => m.code)).toEqual(["expr.unknownStep"]);
    expect(sourceProblems(toolSource(code(a), first), a, contextOf(a)).marks).toEqual([]);
    expect(codeBlocked(code(a), a, contextOf(a))).toBe("empty");
    const one = withAgent({ tools: [bad] as never });
    expect(codeBlocked(code(one), one, contextOf(one))).toBe("errors");
    const good = withAgent({ tools: [tool()] as never });
    expect(codeBlocked(code(good), good, contextOf(good))).toBeNull();
    const odd = withAgent({ tools: [null, 3, { name: 4, inputs: ["x"] }] as never });
    expect(toolDrafts(code(odd))).toEqual([
      { name: "", inputs: [], code: "" },
      { name: "", inputs: [], code: "" },
      { name: "", inputs: [{ name: "", type: AGENT_TOOLS.types[0] }], code: "" },
    ]);
  });
  it("AU-58 · a tool's name and its inputs' are said wrong as validation says them: none, a shape it does not take, one of Boni's own (a tool only) and one repeated", () => {
    expect(toolNameProblem("", [], true)).toBe("empty");
    expect(toolNameProblem("Páginas leídas", [], true)).toBe("shape");
    const taken = AGENT_TOOLS.taken[0] as string;
    expect(toolNameProblem(taken, [], true)).toBe("taken");
    expect(toolNameProblem(taken, [], false)).toBeNull();
    expect(toolNameProblem("titulo", ["titulo"], false)).toBe("repeated");
    expect(toolNameProblem("paginas_leidas", ["otra"], true)).toBeNull();
    // Validation refuses the same names and takes the good one.
    const refused = (name: string) => {
      const a = withAgent({ tools: [tool({ name })] as never });
      const problems = validate(a, { ...contextOf(a), ai: true } as never);
      return problems.some((p) => p.param === "tools");
    };
    expect(["", "Páginas leídas", taken, "paginas_leidas"].map(refused)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });
  it("AU-58 · AU-25 · inside a tool `$json.` completes its own inputs, and a field let go there is cited by its step's name, since its `$input` is not the step's", () => {
    const a = withAgent({ tools: [tool({ code: "return $json." })] as never });
    const [draft] = toolDrafts(code(a));
    if (!draft) throw new Error("tool");
    const source = toolSource(code(a), draft);
    const offered = completions(
      source.text,
      source.text.length,
      "code",
      source.step,
      a,
      contextOf(a),
      source.inputs,
    );
    expect(offered.map((o) => o.insert)).toEqual(["titulo"]);
    expect(codeCitation(a, "s_codigo", "s_buscar", ["titulo"], source.mode)).toBe(
      "$('Buscar filas en Libros').first().titulo",
    );
    expect(codeCitation(a, "s_codigo", "s_buscar", ["titulo"], "all")).toBe(
      "$input.first().titulo",
    );
  });
});
