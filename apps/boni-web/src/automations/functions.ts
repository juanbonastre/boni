/**
 * «Funciones» in the app, as data (docs/automatizaciones.md AU-147): what the server lists, read before it is used;
 * a function while it is being written; and a test's values as they are typed. Pure: the screen
 * (AutomationFunctions.tsx) paints it, and what a function may name is `functionProblems`, the server's own.
 */
import {
  AGENT_TOOLS,
  type Automation,
  type Cell,
  type FunctionDoc,
  type FunctionTest,
  functionNameProblem,
  type NameProblem,
  parseFunctionDoc,
  type SavedFunction,
  withFunctions,
  withoutFunctions,
} from "@boni/automations";
import { parseNumber } from "../core/answers.ts";

/** An automation that calls it; `behind`: what runs of it carries a copy that is not the function of now. */
export interface FunctionUser {
  id: string;
  name: string;
  behind: boolean;
}
export interface FunctionView {
  id: string;
  rev: number;
  fn: FunctionDoc;
  usedBy: FunctionUser[];
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);

/** `GET automations/functions`: what does not read as a function is left out. */
export function functionListOf(x: unknown): FunctionView[] {
  const list = isObj(x) && Array.isArray(x.functions) ? x.functions : [];
  return list.flatMap((f) => {
    if (!isObj(f) || typeof f.id !== "string" || typeof f.rev !== "number") return [];
    const fn = parseFunctionDoc(f.fn);
    if (!fn) return [];
    const usedBy = (Array.isArray(f.usedBy) ? f.usedBy : []).flatMap((u) =>
      isObj(u) && typeof u.id === "string" && typeof u.name === "string"
        ? [{ id: u.id, name: u.name, behind: u.behind === true }]
        : [],
    );
    return [{ id: f.id, rev: f.rev, fn, usedBy }];
  });
}

/**
 * A draft as it would be published, with the functions it calls as they are now; one of a version brings its own, and
 * with `library` not known (still asked, a server before it) it goes without.
 */
export const wholeDraft = (draft: Automation, library: readonly SavedFunction[] | null) =>
  draft.functions || !library ? draft : withFunctions(draft, library);

/** The two sides of «Con cambios» (AU-95): with the functions when they are known, without any when they are not. */
export const comparable = (
  published: Automation,
  draft: Automation,
  library: readonly SavedFunction[] | null,
): [Automation, Automation] =>
  library
    ? [published, wholeDraft(draft, library)]
    : [withoutFunctions(published), withoutFunctions(draft)];

/** «Nueva función»: nothing written. */
export const blankFunction = (): FunctionDoc => ({
  name: "",
  inputs: [],
  code: "",
  about: "",
  tests: [],
});

/**
 * The name a test keeps the value of input `i` by: the input's own; while two are called the same (one being written
 * passes through the other's name, or both are empty), the later one's apart, so neither takes the other's.
 */
export const inputKey = (inputs: SavedFunction["inputs"], i: number): string => {
  const name = inputs[i]?.name ?? "";
  return inputs.findIndex((x) => x.name === name) === i ? name : `${name}\u0000${i}`;
};

/**
 * The function with other inputs, `was` saying where each one was (none: a new one): its tests keep what they give
 * each, under its name of now, and lose what they gave one that is gone.
 */
export function withInputs(
  fn: FunctionDoc,
  inputs: SavedFunction["inputs"],
  was: readonly (number | null)[] = inputs.map((_, i) => (i < fn.inputs.length ? i : null)),
): FunctionDoc {
  const tests = fn.tests.map((t) => {
    const given: Record<string, Cell> = {};
    for (const [i, input] of inputs.entries()) {
      const from = was[i] ?? null;
      const before = from === null ? undefined : fn.inputs[from];
      const value = from === null ? undefined : t.inputs[inputKey(fn.inputs, from)];
      if (value !== undefined && before?.type === input.type) given[inputKey(inputs, i)] = value;
    }
    return { ...t, inputs: given };
  });
  return { ...fn, inputs, tests };
}

export const blankTest = (): FunctionTest => ({ name: "", inputs: {}, gives: null });

/** What stops keeping one before its code is read: its name, each input's and an empty code. */
export function unfinished(
  fn: FunctionDoc,
  others: readonly string[],
): { name: NameProblem | null; inputs: (NameProblem | null)[]; code: boolean } | null {
  const name = functionNameProblem(fn.name, others, "function");
  const inputs = fn.inputs.map((x, i) =>
    functionNameProblem(
      x.name,
      fn.inputs.filter((_, j) => j !== i).map((y) => y.name),
      "input",
    ),
  );
  const code = !fn.code.trim();
  return name || code || inputs.some(Boolean) ? { name, inputs, code } : null;
}

/** How it is called: `$fn('iva', { importe: … })`. */
export const callOf = (fn: Pick<SavedFunction, "name" | "inputs">): string =>
  fn.inputs.length
    ? `$fn('${fn.name}', { ${fn.inputs.map((i) => `${i.name}: …`).join(", ")} })`
    : `$fn('${fn.name}')`;

/**
 * A value as it is typed: a number as his language writes it («1.234,5»), then «true», a list or a text between quotes
 * as JSON says; anything else is the text itself. Empty is no value.
 */
export function cellOf(text: string, lang = "es"): Cell {
  if (!text.trim()) return null;
  const number = parseNumber(text, lang);
  if (number !== null) return number;
  try {
    return JSON.parse(text) as Cell;
  } catch {
    return text;
  }
}
/** The other way: a text is shown bare unless it would read as something else. */
export function textOf(cell: Cell, lang = "es"): string {
  if (cell === null) return "";
  if (typeof cell === "number" && lang !== "en") return String(cell).replace(".", ",");
  if (typeof cell !== "string") return JSON.stringify(cell);
  return cellOf(cell, lang) === cell ? cell : JSON.stringify(cell);
}

export const INPUT_TYPES = AGENT_TOOLS.types;
