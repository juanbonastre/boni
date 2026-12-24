// «Funciones» as data (docs/automatizaciones.md AU-147; functions.ts): what the server lists, the values a test is
// typed with, and a function while it is being written. Real tests: no screen and no server. Names are invented.
import type { Automation, FunctionDoc } from "@boni/automations";
import { describe, expect, it } from "vitest";
import {
  blankFunction,
  callOf,
  cellOf,
  comparable,
  functionListOf,
  textOf,
  unfinished,
  withInputs,
} from "./functions.ts";
import { publishWord } from "./publishing.ts";

const vat: FunctionDoc = {
  name: "iva",
  inputs: [
    { name: "importe", type: "number" },
    { name: "tipo", type: "text" },
  ],
  code: "return $json.importe;",
  about: "",
  tests: [{ name: "uno", inputs: { importe: 1, tipo: "general" }, gives: 1 }],
};

describe("AU-147: «Funciones» in the app", () => {
  it("AU-147: reads the server's list and leaves out what is not a function", () => {
    const one = { id: "n_1", rev: 2, fn: vat, usedBy: [{ id: "a_1", name: "Gastos", behind: 1 }] };
    expect(functionListOf({ functions: [one, { id: "n_2", rev: 1, fn: {} }, null] })).toEqual([
      { ...one, usedBy: [{ id: "a_1", name: "Gastos", behind: false }] },
    ]);
    expect(functionListOf(null)).toEqual([]);
  });

  it("AU-147: a value typed is what it reads as, and is shown so that it reads the same", () => {
    expect(["12", "true", "hola", '"12"', "", "[1,2]"].map((x) => cellOf(x))).toEqual([
      12,
      true,
      "hola",
      "12",
      null,
      [1, 2],
    ]);
    expect(["1.000", "1.234,5", "-1.000"].map((x) => cellOf(x))).toEqual([1000, 1234.5, -1000]);
    expect(["1,000", "1.5"].map((x) => cellOf(x, "en"))).toEqual([1000, 1.5]);
    for (const c of [
      1.234,
      "1.000",
      1000,
      12,
      12.5,
      "12,5",
      "12",
      "hola",
      "true",
      false,
      null,
      { a: 1 },
      'di "sí"',
    ])
      expect(cellOf(textOf(c))).toEqual(c);
  });

  it("AU-147: a number is written as his language writes it", () => {
    expect([cellOf("12,5"), cellOf("12.5", "en")]).toEqual([12.5, 12.5]);
    expect([textOf(12.5), textOf(12.5, "en")]).toEqual(["12,5", "12.5"]);
  });

  it("AU-147: an input renamed or taken away goes with its tests", () => {
    const renamed = withInputs(vat, [{ name: "total", type: "number" }, vat.inputs[1] as never]);
    expect(renamed.tests[0]?.inputs).toEqual({ total: 1, tipo: "general" });
    const without = withInputs(vat, [vat.inputs[1] as never], [1]);
    expect(without.tests[0]?.inputs).toEqual({ tipo: "general" });
    // Written over letter by letter, it passes through the other's name, and neither loses what it was given.
    const both: FunctionDoc = {
      ...vat,
      inputs: [
        { name: "importe", type: "number" },
        { name: "x", type: "number" },
      ],
      tests: [{ name: "", inputs: { importe: 100, x: 5 }, gives: 1 }],
    };
    const names = (fn: FunctionDoc, second: string) =>
      withInputs(fn, [fn.inputs[0] as never, { name: second, type: "number" }]);
    const through = names(names(both, "importe"), "importe2");
    expect(through.tests[0]?.inputs).toEqual({ importe: 100, importe2: 5 });
    expect(names(names(both, ""), "y").tests[0]?.inputs).toEqual({ importe: 100, y: 5 });
    // A type changed: what it was given no longer fits.
    const other = withInputs(vat, [{ name: "importe", type: "text" }, vat.inputs[1] as never]);
    expect(other.tests[0]?.inputs).toEqual({ tipo: "general" });
  });

  it("AU-147: says what is not finished, and how it is called", () => {
    expect(unfinished(blankFunction(), [])).toEqual({ name: "empty", inputs: [], code: true });
    expect(unfinished(vat, ["iva"])?.name).toBe("repeated");
    expect(unfinished(vat, ["otra"])).toBeNull();
    expect(callOf(vat)).toBe("$fn('iva', { importe: …, tipo: … })");
    expect(callOf({ name: "hoy", inputs: [] })).toBe("$fn('hoy')");
  });

  it("AU-147: a function changed since is a change to publish; with the functions not known it is not said", () => {
    const { about: _a, tests: _t, ...run } = vat;
    const draft: Automation = {
      format: 1,
      id: "a_1",
      version: 0,
      name: "Gastos",
      steps: [
        {
          id: "s_1",
          name: "Código",
          type: "code",
          params: { source: "return [{ a: $fn('iva', { importe: 1, tipo: 'x' }) }];" },
        },
      ],
      arrows: [],
      settings: {},
    } as Automation;
    const published = { running: 1, enabled: true, doc: { ...draft, functions: [run] } };
    expect(publishWord(draft, published, [vat])).toBe("running");
    expect(publishWord(draft, published, [{ ...vat, code: "return 2;" }])).toBe("changes");
    expect(publishWord(draft, published, null)).toBe("running");
    expect(comparable(published.doc, draft, null)[0]).not.toHaveProperty("functions");
  });
});
