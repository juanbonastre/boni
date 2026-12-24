// Saved functions in the box (docs/automatizaciones.md AU-147; src/world.js `$fn`): what one is given, what it is not,
// and how it fails, in the real interpreter. Names and values are invented.
import type { EvalRequest, EvalResponse } from "@boni/sandbox";
import { describe, expect, it } from "vitest";
import { evaluateCall } from "../src/evaluate.ts";
import { evalRequest, evals } from "./eval-helpers.ts";

const FUNCTIONS: NonNullable<EvalRequest["functions"]> = {
  iva: {
    inputs: ["importe", "tipo"],
    source: "return Math.round($json.importe * (1 + ($json.tipo ?? 21) / 100) * 100) / 100;",
  },
  falla: { inputs: [], source: "const a = 1;\nthrow new Error('no puede ser');" },
  nada: { inputs: [], source: "const a = 1;" },
  dice: { inputs: ["x"], source: "\nconsole.log('vale', $json.x);\nreturn $json.x;" },
  mira: {
    inputs: [],
    source:
      "return [typeof $input, typeof $, typeof $fn, typeof $page, Object.keys($json).length];",
  },
  guarda: { inputs: [], source: "return Object.keys($col('Gastos'));" },
  cambia: { inputs: ["fila"], source: "$json.otra = 1; $json.fila.x = 2; return $json.fila;" },
  lee: { inputs: ["id"], source: "return $col('Gastos').get($json.id);" },
  guardaPorTexto: {
    inputs: [],
    source: "Function(\"$col('Gastos').create({ a: 1 })\")(); return 'guardado';",
  },
  colPorTexto: { inputs: [], source: "return Object.keys(Function('return $col')()('Gastos'));" },
  pillado: { inputs: ["f"], source: "return $json.f();" },
  luego: {
    inputs: [],
    source:
      "return { get a() { return Object.keys(Function('return $col')()('Gastos')).length; } };",
  },
  trampa: {
    inputs: ["fila"],
    source:
      "Object.defineProperty($json.fila, 'x', { enumerable: true, get: () => Function('return $input.all()')() }); return 1;",
  },
  fallo: {
    inputs: [],
    source:
      "const e = new Error('x'); let n = 0; Object.defineProperty(e, 'name', { value: 'InternalError' }); Object.defineProperty(e, 'message', { get: () => (n++ ? Object.keys(Function('return $col')()('Gastos')).join() : 'out of memory') }); throw e;",
  },
  cierre: { inputs: [], source: "return () => 1;" },
  global: {
    inputs: [],
    source:
      "return ['$input', '$', '$fn', '$page', '$json'].map((k) => typeof Function('return ' + k)());",
  },
  dia: { inputs: ["d"], source: "return $json.d.plus({ days: 1 });" },
  escapa: { inputs: [], source: "return 1; }); globalThis.fuera = 1; (function () {" },
};
const call = (
  source: string,
  input: EvalRequest["input"] = [{}],
  more: Partial<EvalRequest> = {},
) => evaluateCall(evalRequest("code", [source], input, { functions: FUNCTIONS, ...more }));
const one = (r: EvalResponse) => {
  const e = evals(r)[0];
  return e?.state === "done" ? e.values[0] : e;
};

describe("a saved function in the box", () => {
  it("AU-147 · a «Código» and an expression call it by its name with its inputs, and get what it returns", async () => {
    expect(one(await call("return { total: $fn('iva', { importe: 100, tipo: 10 }) };"))).toEqual({
      total: 110,
    });
    const rows = [{ importe: 1 }, { importe: 2 }];
    const e = await evaluateCall(
      evalRequest("expressions", ["$fn('iva', { importe: $json.importe, tipo: null }) + 1"], rows, {
        functions: FUNCTIONS,
      }),
    );
    expect(evals(e).map((x) => x.state === "done" && x.values[0])).toEqual([2.21, 3.42]);
  });

  it("AU-147 · it has its inputs and nothing of the step: not its rows, not other steps, not another function, and its `$col` saves nothing though the step's may", async () => {
    const mine = ["undefined", "undefined", "undefined", "undefined", 0];
    expect(one(await call("return $fn('mira');", [{ secreto: 1 }]))).toEqual(mine);
    const writes = { Gastos: ["create", "remove"] as const };
    expect(
      one(await call("return [Object.keys($col('Gastos')), $fn('guarda')];", [{}], { writes })),
    ).toEqual([
      ["find", "get", "count", "sum", "create", "remove"],
      ["find", "get", "count", "sum"],
    ]);
  });

  it("A-08 AU-147 · nor does it reach them by code made of a text, by the global object or by what it leaves behind to run later", async () => {
    const more = { writes: { Gastos: ["create"] as const } } as Partial<EvalRequest>;
    const row = [{ x: "mío" }];
    expect(one(await call("return $fn('guardaPorTexto');", row, more))).toMatchObject({
      state: "failed",
    });
    const read = ["find", "get", "count", "sum"];
    expect(one(await call("return $fn('colPorTexto');", row, more))).toEqual(read);
    expect(one(await call("return $fn('global');", row, more))).toEqual(Array(5).fill("undefined"));
    // What it gives is data, made while it runs: with `$col` as it is for it, not for the step.
    expect(one(await call("return $fn('luego');", row, more))).toEqual({ a: read.length });
    expect(
      one(
        await call(
          "const fila = { x: 1 }; $fn('trampa', { fila }); return [fila.x, $input.all().length];",
          row,
          more,
        ),
      ),
    ).toEqual([1, 1]);
    for (const source of ["return $fn('cierre');", "return $fn('pillado', { f: () => 1 });"])
      expect(one(await call(source, row, more))).toMatchObject({
        state: "failed",
        message: expect.stringContaining("no son datos"),
      });
    // Nor by the error it throws, whatever it says it is.
    expect(
      one(await call("try { $fn('fallo'); } catch (e) { return e.message; }", row, more)),
    ).toBe("out of memory");
    // The step has its own again after it, also when it failed, and a date goes in and out as one.
    expect(
      one(
        await call(
          "try { $fn('falla'); } catch {} return [Object.keys($col('Gastos')).length, $input.all().length, $fn('dia', { d: $date('2026-12-24') }).plus({ days: 1 })];",
          row,
          more,
        ),
      ),
    ).toEqual([5, 1, "2026-12-26"]);
  });

  it("AU-147 · a call without one of its inputs fails naming it, and one given as `undefined` is null", async () => {
    expect(one(await call("return $fn('iva', { importe: 1 });"))).toMatchObject({
      state: "failed",
      message: "$fn('iva'): falta la entrada «tipo»",
      line: 1,
    });
    expect(one(await call("return $fn('iva', { importe: 1, tipo: undefined });"))).toBe(1.21);
    expect(one(await call("return $fn('no');"))).toMatchObject({ state: "failed", line: 1 });
    expect(one(await call("return $fn('iva', 3);"))).toMatchObject({ state: "failed" });
  });

  it("AU-147 · what fails inside says the function and its line, at the line of the step that called it; what it writes in «Consola» says both too", async () => {
    expect(one(await call("const x = 1;\n\nreturn $fn('falla');"))).toMatchObject({
      state: "failed",
      fault: "threw",
      message: "falla, línea 2: no puede ser",
      line: 3,
    });
    expect(one(await call("return $fn('nada');"))).toMatchObject({
      message: "nada: no devuelve nada (le falta un return)",
    });
    const r = await call("return $fn('dice', { x: 7 });");
    expect(r.ok && r.console).toEqual([{ level: "log", text: "dice:2 · vale 7" }]);
  });

  it("AU-37 AU-147 · it may change its own inputs and nothing of the rest: a row of the interpreter stays, and one evaluation leaves nothing to the next", async () => {
    const r = await call("return $fn('cambia', { fila: $input.all()[0] });", [{ x: 1 }]);
    expect(one(r)).toEqual({ x: 2 });
    const twice = await evaluateCall(
      evalRequest(
        "code",
        ["return [$json.x, $fn('cambia', { fila: $json }).x];"],
        [{ x: 1 }, { x: 5 }],
        {
          functions: FUNCTIONS,
          mode: "perRow",
        },
      ),
    );
    expect(evals(twice).map((e) => e.state === "done" && e.values[0])).toEqual([
      [1, 2],
      [5, 2],
    ]);
  });

  it("AU-31 AU-147 · a read of a function stops the evaluation as one of the step does, and the code cannot catch it", async () => {
    const r = await call("try { return $fn('lee', { id: 'e_1' }); } catch { return 'no'; }");
    expect(evals(r)[0]).toMatchObject({
      state: "needs",
      read: { collection: "Gastos", op: "get", id: "e_1" },
    });
  });

  it("A-08 AU-147 · one that closes the function it is put in never runs, and the request's print covers its code", async () => {
    expect(one(await call("return $fn('escapa');"))).toMatchObject({ state: "failed" });
    expect(one(await call("return typeof globalThis.fuera;"))).toBe("undefined");
    const req = evalRequest("code", ["return $fn('iva', { importe: 1, tipo: 0 });"], [{}], {
      functions: FUNCTIONS,
    });
    const changed = {
      ...req,
      functions: { ...FUNCTIONS, iva: { inputs: [], source: "return 9;" } },
    };
    expect(await evaluateCall(changed)).toMatchObject({ ok: false, error: "invalid" });
  });
});
