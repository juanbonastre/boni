/**
 * The functions saved in «Funciones» (docs/automatizaciones.md AU-147): code with a name, inputs it declares and tests
 * of its own, that a «Código», an expression or an «Agente»'s code calls as `$fn('iva', { importe: 100 })`, and that an
 * «Agente» may have as a code tool (AU-58). Everything here is pure: what one may name (`functionProblems`), which ones
 * a step calls (`functionsCalled`) and the copy an automation runs with (`withFunctions`).
 *
 * A function only calculates and reads: its inputs are its `$json`, and it reads collections by the connections of the
 * step that calls it, never by others. It does not save (who calls it does, with its own permission, so a «Sí» never
 * covers code the step does not show) nor call another saved one, so what a step runs is what it names.
 */

import { AGENT_PARAMS, AGENT_TOOLS, agentSources, SAVED_TOOL } from "./agent.ts";
import { AGENT_TYPE, CODE_LIMITS, CODE_PARAMS, CODE_TYPE, type CodeProblem } from "./code.ts";
import { agentFixed } from "./connections.ts";
import { codeParts } from "./expression.ts";
import { type Automation, parseSavedFunction, type SavedFunction, type Step } from "./format.ts";
import { byCodeUnit } from "./graph.ts";
import { type CodeReading, placeIn, readCode } from "./javascript.ts";
import { isExpr, type ParamValue } from "./paramValue.ts";
import type { Cell } from "./rows.ts";

/** One test of a function: what it is given and what it must give back, each as JSON. */
export interface FunctionTest {
  name: string;
  inputs: Record<string, Cell>;
  gives: Cell;
}

/** A function as «Funciones» keeps it: what runs, what it is for, and its tests. */
export interface FunctionDoc extends SavedFunction {
  about: string;
  tests: FunctionTest[];
}

/** The limits of «Funciones», each said where it is passed. */
export const FUNCTION_LIMITS = {
  /** Functions an account keeps: the editor reads them whole to complete and mark. */
  functions: 200,
  inputs: AGENT_TOOLS.inputs,
  nameChars: 40,
  aboutChars: 300,
  tests: 20,
  testNameChars: 80,
  /** Characters of the JSON of a test's inputs, and of what it must give. */
  testChars: 5_000,
} as const;

/** What is wrong with a function's name or an input's, as `AGENT_TOOLS` takes them, so any function may be a tool. */
export type NameProblem = "empty" | "shape" | "taken" | "repeated";
export function functionNameProblem(
  name: string,
  others: readonly string[],
  of: "function" | "input",
): NameProblem | null {
  if (!name) return "empty";
  if (!AGENT_TOOLS.name.test(name)) return "shape";
  if (of === "function" && (AGENT_TOOLS.taken as readonly string[]).includes(name)) return "taken";
  return others.includes(name) ? "repeated" : null;
}

/** The names a function's code may not have: they are of the step that calls it. */
const NOT_ITS: Readonly<
  Record<string, (r: CodeReading) => readonly { from: number; to: number }[]>
> = {
  "$('…')": (r) => r.steps.flatMap((s) => s.at),
  $fn: (r) => r.functions.map((f) => f.at),
};

/**
 * What is wrong with a function's code, each problem with its place, as `codeProblems` gives a step's: its syntax and
 * its size, a name it may not use, an input it does not declare, a call that saves and, with `collectionNamed`, a
 * collection that does not exist. One with any of them is neither saved nor published.
 */
export function functionProblems(
  fn: Pick<SavedFunction, "name" | "inputs" | "code">,
  collectionNamed?: (name: string) => string | undefined,
): CodeProblem[] {
  const out: CodeProblem[] = [];
  const add = (
    code: CodeProblem["code"],
    at: { from: number; to: number } | undefined,
    detail: Record<string, string | number>,
  ) =>
    out.push({
      code,
      severity: "error",
      detail: { ...detail, ...(at ? placeIn(fn.code, 0, at) : {}) },
    });
  if (fn.code.length > CODE_LIMITS.sourceChars) {
    add("code.long", undefined, { max: CODE_LIMITS.sourceChars, got: fn.code.length });
    return out;
  }
  const reading = readCode(fn.code, "code");
  out.push(...reading.problems);
  if (reading.input) {
    const own = reading.input.at.filter((s) => fn.code.slice(s.from, s.to) !== "$json");
    for (const at of own) add("code.functionScope", at, { name: "$input" });
    if (reading.input.fields !== "all" && own.length === 0)
      for (const input of reading.input.fields)
        if (!fn.inputs.some((i) => i.name === input))
          add("code.functionInput", reading.input.at[0], { name: fn.name, input, why: "unknown" });
  }
  if (reading.uses.page) add("code.functionScope", undefined, { name: "$page" });
  for (const [name, placesOf] of Object.entries(NOT_ITS))
    for (const at of placesOf(reading)) add("code.functionScope", at, { name });
  for (const w of reading.writes)
    add("code.functionWrite", w.at, { name: w.name, action: w.action });
  if (collectionNamed)
    for (const c of reading.collections)
      if (collectionNamed(c.name) === undefined)
        add("code.unknownCollection", c.at[0], { name: c.name });
  return out;
}

/** The names of the collections a function reads, as it writes them. */
export const functionReads = (fn: Pick<SavedFunction, "code">): string[] =>
  readCode(fn.code, "code").collections.map((c) => c.name);

/** Every piece of JavaScript of a step that may call one, with how it is read. */
function sourcesOf(step: Step): { source: string; as: "expression" | "code" }[] {
  const out: { source: string; as: "expression" | "code" }[] = [];
  const walk = (v: ParamValue) => {
    if (isExpr(v))
      for (const p of codeParts(v.expr).parts) out.push({ source: p.source, as: "expression" });
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (typeof v === "object" && v !== null) for (const x of Object.values(v)) walk(x);
  };
  if (step.type === CODE_TYPE) {
    const source = step.params[CODE_PARAMS.source];
    if (typeof source === "string") out.push({ source, as: "code" });
    return out;
  }
  for (const v of [...Object.values(step.params), ...agentFixed(step).map(([, x]) => x)]) walk(v);
  if (step.type === AGENT_TYPE)
    for (const source of agentSources(step)) out.push({ source, as: "code" });
  return out;
}

/** The names of an «Agente»'s code tools that are functions of «Funciones». */
const toolsSaved = (step: Step): string[] => {
  const tools = step.type === AGENT_TYPE ? step.params[AGENT_PARAMS.tools] : undefined;
  return Array.isArray(tools) ? tools.filter(isSavedTool).map((t) => t.name) : [];
};
/** The names of the saved functions a step has: those its code calls and those that are its code tools. */
export const functionsNamed = (step: Step): string[] => [
  ...functionsCalled(step),
  ...toolsSaved(step),
];

/** The names of the saved functions a step's code calls, sorted, each once. */
export function functionsCalled(step: Step): string[] {
  const names = new Set<string>();
  // Most code calls none: its tree is read only when it may.
  for (const { source, as } of sourcesOf(step))
    if (source.includes("$fn")) for (const f of readCode(source, as).functions) names.add(f.name);
  return [...names].sort(byCodeUnit);
}

/** Those of them the automation carries: what the step runs with. */
export const functionsOf = (
  step: Step,
  automation: Pick<Automation, "functions">,
): SavedFunction[] => {
  if (!automation.functions?.length) return [];
  const names = functionsCalled(step);
  return automation.functions.filter((f) => names.includes(f.name));
};

const bare = ({ name, inputs, code }: SavedFunction): SavedFunction => ({
  name,
  inputs: inputs.map((i) => ({ name: i.name, type: i.type })),
  code,
});

const isSavedTool = (v: ParamValue): v is { [key: string]: ParamValue } & { name: string } =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  !isExpr(v) &&
  v[SAVED_TOOL] === true &&
  typeof v.name === "string";

/** A saved function as a code tool of an «Agente» (AU-58): a copy that `withFunctions` brings up to date. */
export const savedTool = (fn: SavedFunction): ParamValue => {
  const { name, inputs, code } = bare(fn);
  return { name, inputs: inputs.map((i) => ({ ...i })), code, [SAVED_TOOL]: true };
};

/**
 * The automation with the functions of `library` that it calls, as they are now (AU-147): what a draft is tested,
 * validated, compared and published as. An «Agente»'s tool that is a saved function takes its inputs and code of now
 * too; one no longer in «Funciones» keeps the last it had, to be looked at: the copy lacks it, so it is marked and not
 * published. One that calls none comes back as it is.
 */
export function withFunctions(
  automation: Automation,
  library: readonly SavedFunction[],
): Automation {
  const { functions: had, ...rest } = automation;
  const byName = new Map(library.map((f) => [f.name, f]));
  let touched = had !== undefined;
  const steps = automation.steps.map((step) => {
    const tools = step.type === AGENT_TYPE ? step.params[AGENT_PARAMS.tools] : undefined;
    if (!Array.isArray(tools) || !tools.some(isSavedTool)) return step;
    touched = true;
    const now = tools.map((t) => {
      const fn = isSavedTool(t) ? byName.get(t.name) : undefined;
      return fn ? savedTool(fn) : t;
    });
    return { ...step, params: { ...step.params, [AGENT_PARAMS.tools]: now } };
  });
  const names = new Set(steps.flatMap(functionsNamed));
  const functions = [...names].sort(byCodeUnit).flatMap((n) => {
    const fn = byName.get(n);
    return fn ? [bare(fn)] : [];
  });
  if (!touched && !functions.length) return automation;
  return { ...rest, steps, ...(functions.length ? { functions } : {}) };
}

/** The automation without the copy: what the editor holds and what a draft is kept as. */
export function withoutFunctions(automation: Automation): Automation {
  if (automation.functions === undefined) return automation;
  const { functions: _copy, ...rest } = automation;
  return rest;
}

const isCell = (v: unknown): v is Cell => {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isCell);
  return typeof v === "object" && Object.values(v as object).every(isCell);
};

/**
 * A function as it arrives to be kept, or null when it is not one: its closed shape, its names and its limits. Its
 * code is `functionProblems`', and whether its name is taken, the store's. A test gives only the inputs declared.
 */
export function parseFunctionDoc(v: unknown): FunctionDoc | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { about, tests, ...run } = v as Record<string, unknown>;
  let fn: SavedFunction;
  try {
    fn = parseSavedFunction(run, "");
  } catch {
    return null;
  }
  const names = fn.inputs.map((i) => i.name);
  if (
    functionNameProblem(fn.name, [], "function") ||
    names.length > FUNCTION_LIMITS.inputs ||
    names.some((n, i) => functionNameProblem(n, names.slice(0, i), "input")) ||
    !fn.code.trim() ||
    typeof about !== "string" ||
    about.length > FUNCTION_LIMITS.aboutChars ||
    !Array.isArray(tests) ||
    tests.length > FUNCTION_LIMITS.tests
  )
    return null;
  const kept: FunctionTest[] = [];
  for (const t of tests as unknown[]) {
    if (typeof t !== "object" || t === null || Array.isArray(t)) return null;
    const { name, inputs, gives, ...more } = t as Record<string, unknown>;
    if (
      Object.keys(more).length ||
      typeof name !== "string" ||
      name.length > FUNCTION_LIMITS.testNameChars ||
      typeof inputs !== "object" ||
      inputs === null ||
      Array.isArray(inputs) ||
      !isCell(inputs) ||
      !isCell(gives) ||
      JSON.stringify([inputs, gives]).length > FUNCTION_LIMITS.testChars ||
      Object.keys(inputs).some((k) => !names.includes(k))
    )
      return null;
    kept.push({ name, inputs: inputs as Record<string, Cell>, gives });
  }
  return { ...bare(fn), about, tests: kept };
}
