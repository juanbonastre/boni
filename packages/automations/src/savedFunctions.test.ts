// The functions saved in «Funciones» (docs/automatizaciones.md AU-147; savedFunctions.ts): what one may name, which
// ones a step calls, the copy an automation runs with, and what changes with it. Real tests read the code as text and
// run none: the box's half is `apps/sandbox/test/functions.test.ts`. Names are invented.
import { describe, expect, it } from "vitest";
import { analyst, answer, codeBox, go, plan, scripted } from "./agent.test-util.ts";
import { AGENT_PARAMS } from "./agent.ts";
import { collection, ids, knowing, sketch } from "./automation.test-util.ts";
import { AGENT_TYPE, CODE_TYPE } from "./code.ts";
import { newConnection } from "./connections.ts";
import { type Automation, parseAutomation, type SavedFunction, type Step } from "./format.ts";
import { type CodeContext, completions } from "./javascript.ts";
import { stepPrints } from "./partial.ts";
import {
  FUNCTION_LIMITS,
  functionNameProblem,
  functionProblems,
  functionsCalled,
  parseFunctionDoc,
  savedTool,
  withFunctions,
  withoutFunctions,
} from "./savedFunctions.ts";
import { validate } from "./validate.ts";
import { diffAutomations, isSame, keptNames } from "./versions.ts";

const next = ids(147);
const rates = collection(next, ["text", "number"]);
const NAMES: Record<string, string> = { Tipos: rates.key };

const ctx = (over: Partial<CodeContext> = {}): CodeContext => ({
  ...knowing(rates),
  collectionNamed: (name) => NAMES[name],
  collectionName: (key) => Object.entries(NAMES).find(([, k]) => k === key)?.[0],
  ...over,
});

const vat = (code = "return $json.importe * 0.21;"): SavedFunction => ({
  name: "iva",
  inputs: [{ name: "importe", type: "number" }],
  code,
});
const reads: SavedFunction = {
  name: "tipoDe",
  inputs: [{ name: "clave", type: "text" }],
  code: "return $col('Tipos').find({ limit: 1 }).length;",
};

/** «Inicio» → «Código» with that source → «Editar» with that expression. */
function calling(source: string, expr = "{{ 1 }}", connected = false): Automation {
  const a = sketch(9)
    .step("Inicio", "manual", { fields: [] })
    .step("Código", CODE_TYPE, { mode: "all", source })
    .step("Editar", "edit", { fields: [{ field: "nuevo", value: { expr } }] })
    .arrow("Inicio", "Código")
    .arrow("Código", "Editar")
    .build();
  const step = a.steps.find((s) => s.name === "Código");
  if (step && connected) step.connections = [newConnection(rates.key)];
  return a;
}
const named = (a: Automation, name: string) => {
  const s = a.steps.find((x) => x.name === name);
  if (!s) throw new Error(`no step ${name}`);
  return s;
};
const CALL = "return [{ total: $fn('iva', { importe: 100 }) }];";
/** The problems about functions and the collections they read, each with its detail but not its place. */
const wrong = (a: Automation) =>
  validate(a, ctx())
    .filter((p) => p.code.startsWith("code."))
    .map(({ code, detail = {} }) => {
      const { line: _l, column: _c, from: _f, to: _t, ...rest } = detail as Record<string, unknown>;
      return { code, ...rest };
    });

describe("AU-147: what a saved function may name", () => {
  const of = (code: string, inputs = vat().inputs) =>
    functionProblems({ name: "iva", inputs, code }, (n) => NAMES[n]).map((p) => p.code);

  it("AU-147: calculates with its inputs and reads collections, and nothing else", () => {
    expect(of("return $json.importe * 2;")).toEqual([]);
    expect(of("return $col('Tipos').find().length;")).toEqual([]);
    expect(of("return $input.all().length;")).toEqual(["code.functionScope"]);
    expect(of("return $('Buscar').first().x;")).toEqual(["code.functionScope"]);
    expect(of("return $fn('otra', {});")).toEqual(["code.functionScope"]);
    expect(of("return $page.fecha;")).toEqual(["code.functionScope"]);
    expect(of("return $json.precio;")).toEqual(["code.functionInput"]);
    expect(of("return $col('Nada').find();")).toEqual(["code.unknownCollection"]);
    expect(of("$col('Tipos').create({ a: 1 }); return 1;")).toEqual(["code.functionWrite"]);
    expect(of("return (;")).toEqual(["code.syntax"]);
  });

  it("AU-147: a function's name is one an «Agente»'s tool may have, and is not repeated", () => {
    expect(functionNameProblem("iva", ["total"], "function")).toBeNull();
    expect(functionNameProblem("", [], "function")).toBe("empty");
    expect(functionNameProblem("con espacios", [], "function")).toBe("shape");
    expect(functionNameProblem("iva", ["iva"], "function")).toBe("repeated");
  });

  it("AU-147: is kept only with its closed shape, its limits and tests of its own inputs", () => {
    const doc = {
      ...vat(),
      about: "El IVA",
      tests: [{ name: "cien", inputs: { importe: 100 }, gives: 21 }],
    };
    expect(parseFunctionDoc(structuredClone(doc))).toEqual(doc);
    expect(parseFunctionDoc({ ...doc, more: 1 })).toBeNull();
    expect(parseFunctionDoc({ ...doc, name: "Iva mal" })).toBeNull();
    expect(parseFunctionDoc({ ...doc, code: " " })).toBeNull();
    expect(
      parseFunctionDoc({ ...doc, tests: [{ name: "x", inputs: { otra: 1 }, gives: 1 }] }),
    ).toBeNull();
    const many = Array.from({ length: FUNCTION_LIMITS.tests + 1 }, () => doc.tests[0]);
    expect(parseFunctionDoc({ ...doc, tests: many })).toBeNull();
    const twice = [...doc.inputs, ...doc.inputs];
    expect(parseFunctionDoc({ ...doc, inputs: twice })).toBeNull();
  });
});

describe("AU-147: a step that calls one", () => {
  it("AU-147: carries the functions its code and its expressions call, and no other", () => {
    const a = calling(CALL, "{{ $fn('tipoDe', { clave: 'a' }) }}");
    expect(functionsCalled(named(a, "Código"))).toEqual(["iva"]);
    expect(functionsCalled(named(a, "Editar"))).toEqual(["tipoDe"]);
    const whole = withFunctions(a, [vat(), reads, { ...vat(), name: "otra" }]);
    expect(whole.functions?.map((f) => f.name)).toEqual(["iva", "tipoDe"]);
    expect(parseAutomation(JSON.parse(JSON.stringify(whole)))).toEqual(whole);
    expect(withoutFunctions(whole)).toEqual(a);
    // One that calls none is not touched, so its versions keep their print.
    const none = calling("return [];");
    expect(withFunctions(none, [vat()])).toBe(none);
  });

  it("AU-147: a text or a comment that looks like a call is none", () => {
    const a = calling("// $fn('iva', {})\nreturn [{ t: \"$fn('iva')\" }];");
    expect(functionsCalled(named(a, "Código"))).toEqual([]);
  });

  it("AU-147: is marked when the function is missing, or its inputs are not the ones declared", () => {
    expect(wrong(withFunctions(calling(CALL), [vat()]))).toEqual([]);
    expect(wrong(calling(CALL))).toEqual([{ code: "code.unknownFunction", name: "iva" }]);
    const other = calling("return [{ t: $fn('iva', { precio: 1 }) }];");
    expect(wrong(withFunctions(other, [vat()]))).toEqual([
      { code: "code.functionInput", name: "iva", input: "importe", why: "missing" },
      { code: "code.functionInput", name: "iva", input: "precio", why: "unknown" },
    ]);
    const computed = calling("const n = 'iva'; return [{ t: $fn(n, {}) }];");
    expect(wrong(withFunctions(computed, [vat()]))).toEqual([
      { code: "code.computed", what: "function" },
    ]);
  });

  it("AU-147: reads by the connections of the step that calls it, and none in an expression", () => {
    const source = "return [{ n: $fn('tipoDe', { clave: 'a' }) }];";
    expect(wrong(withFunctions(calling(source), [reads]))).toEqual([
      { code: "code.notConnected", collection: rates.key },
    ]);
    const connected = withFunctions(calling(source, "{{ 1 }}", true), [reads]);
    expect(wrong(connected)).toEqual([]);
    expect(
      wrong(withFunctions(calling("return [];", "{{ $fn('tipoDe', { clave: 'a' }) }}"), [reads])),
    ).toEqual([{ code: "code.readInExpression", name: "Tipos" }]);
    // The version keeps the collection's key for the name the function cites (AU-192).
    const id = named(connected, "Código").id;
    expect(keptNames(connected, (n) => NAMES[n])[id]).toEqual({ Tipos: rates.key });
  });

  it("AU-147: changing a function is a change to publish, and makes only its callers' tests old", () => {
    const a = calling(CALL);
    const before = withFunctions(a, [vat()]);
    const after = withFunctions(a, [vat("return $json.importe * 0.1;")]);
    const diff = diffAutomations(before, after);
    expect(diff.functions).toEqual(["iva"]);
    expect(isSame(diff)).toBe(false);
    expect(isSame(diffAutomations(before, withFunctions(a, [vat()])))).toBe(true);
    const print = (x: Automation) => stepPrints(x, {}, (t) => t);
    const [was, is] = [print(before), print(after)];
    const code = named(a, "Código").id;
    const start = named(a, "Inicio").id;
    expect(is[code]).not.toBe(was[code]);
    expect(is[start]).toBe(was[start]);
  });

  it("AU-147: an «Agente» has one as a code tool, a copy that follows «Funciones» until it is published", () => {
    const a = sketch(9)
      .step("Inicio", "manual", { fields: [] })
      .step("Agente", AGENT_TYPE, {
        [AGENT_PARAMS.instructions]: "Calcula",
        [AGENT_PARAMS.tools]: [savedTool(vat())],
      })
      .arrow("Inicio", "Agente")
      .build();
    const changed = withFunctions(a, [vat("return 7;")]);
    expect(named(changed, "Agente").params[AGENT_PARAMS.tools]).toEqual([
      savedTool(vat("return 7;")),
    ]);
    // One not in «Funciones» any more (or never, in what a model proposes) keeps its code to be looked at, and is marked.
    const gone = withFunctions(a, []);
    expect(gone).toEqual(a);
    const said = (x: Automation) =>
      validate(x, ctx({ ai: true }))
        .filter((p) => p.severity === "error")
        .map((p) => [p.code, p.param, p.detail?.name]);
    expect(said(gone)).toEqual([["code.unknownFunction", "tools.0.code", "iva"]]);
    expect(said(changed)).toEqual([]);
    // A tool of the step's own is never touched.
    const own = structuredClone(a);
    const { saved: _s, ...tool } = savedTool(vat()) as Record<string, never>;
    named(own, "Agente").params[AGENT_PARAMS.tools] = [tool];
    expect(withFunctions(own, [vat("return 7;")])).toBe(own);
  });
});

it("AU-51 AU-58 AU-147: the own code of an «Agente», when it reads with it and in a tool of its own, calls one too, and the box is given it", async () => {
  const READS = "return [{ total: $fn('iva', { importe: 2 }) }];";
  const { automation } = analyst({ reads: "code", code: READS }, []);
  const box = codeBox({ [READS]: () => ({ value: [{ total: 1 }] }) });
  const f = await go(withFunctions(automation, [vat()]), {
    ai: scripted(() => plan(answer("s1"))).port,
    box,
  });
  expect(f.state, JSON.stringify(f.error)).toBe("done");
  expect(box.jobs[0]?.functions).toEqual({ iva: { inputs: ["importe"], source: vat().code } });
  const tool = { name: "suma", inputs: [], code: "return $fn('iva', { importe: 1 });" };
  const own = analyst({ [AGENT_PARAMS.tools]: [tool] }, []);
  expect(functionsCalled(own.automation.steps.find((s) => s.id === own.id) as Step)).toEqual([
    "iva",
  ]);
});

it("AU-147: the editor completes `$fn('` with the functions saved", () => {
  const a = calling("return [];");
  const context = ctx({ savedFunctions: () => [vat(), reads] });
  const at = (s: string) =>
    completions(s, s.length, "code", named(a, "Código"), a, context).map((c) => c.insert);
  expect(at("return $fn('")).toEqual(["iva", "tipoDe"]);
  expect(at("return $fn('ti")).toEqual(["tipoDe"]);
  expect(at("return $f")).toEqual(["$fn"]);
});
