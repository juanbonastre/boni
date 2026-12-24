/**
 * What the editor of a «Código» step needs from the core, as data (docs/automatizaciones.md AU-25, AU-30, AU-31,
 * AU-33, AU-36): the same `CodeContext` the server reads code with, built from what the app holds; the marks of its
 * source, which are `codeProblems` at their place and nothing else; the collections to connect; and its console as
 * the last test kept it, checked before it is painted, since it is the code's text (A-01).
 */
import {
  AGENT_PARAMS,
  AGENT_TOOLS,
  type Automation,
  CODE_MODES,
  CODE_PARAMS,
  CODE_TYPE,
  type CodeContext,
  type CodeMode,
  type ConsoleLine,
  codeProblems,
  FORMAT,
  functionNameProblem,
  functionProblems,
  type KeptNames,
  type NameProblem,
  newConnection,
  SAVED_TOOL,
  type SavedFunction,
  type Step,
} from "@boni/automations";
import type { FieldType } from "@boni/entities";
import type { DataType } from "../core/agent.ts";
import type { StepTest } from "./client.ts";
import type { ConditionField } from "./panel.ts";

export const isCode = (step: Step) => step.type === CODE_TYPE;

/** «Se ejecuta» (AU-30): absent is the first, «Una vez con todas las filas». */
export const modeOf = (step: Step): CodeMode => {
  const m = step.params[CODE_PARAMS.mode];
  return (CODE_MODES as readonly unknown[]).includes(m) ? (m as CodeMode) : "all";
};
export const sourceOf = (step: Step): string => {
  const s = step.params[CODE_PARAMS.source];
  return typeof s === "string" ? s : "";
};

/**
 * The server's context, as the app knows it: a collection by its key and by its name (unique, as the server's
 * `collectionNamed`), and the fields a step's last test gave, by key with their names (AU-36). A step not tested, or
 * whose fields are not known, gives none: nothing is marked of it. `kept`: the names the version that runs kept
 * (AU-192), as the server's «Publicar» reads them: a citation by a name its collection no longer has is
 * `code.collectionRenamed`, with today's name. `library`: his saved functions (AU-147), null while they are not known.
 */
export function codeContextOf(
  collections: readonly DataType[],
  draft: Automation,
  tests: Readonly<Record<string, StepTest>>,
  fieldsOut: (step: string) => readonly ConditionField[],
  kept?: KeptNames | null,
  library?: readonly SavedFunction[] | null,
): CodeContext {
  const byKey = new Map<string, DataType>();
  for (const c of collections) if (c.key) byKey.set(c.key, c);
  return {
    collection: (key) => {
      const c = byKey.get(key);
      return c
        ? {
            key,
            fields: c.fields.map((f) => ({
              key: f.key ?? f.id,
              type: f.type as FieldType,
              ...(f.relation ? { target: f.relation.target } : {}),
            })),
          }
        : undefined;
    },
    collectionNamed: (name) => {
      const found = collections.filter((c) => c.name === name && c.key);
      return found.length === 1 ? found[0]?.key : undefined;
    },
    collectionName: (key) => byKey.get(key)?.name,
    ...(kept ? { keptKey: (step: string, name: string) => kept[step]?.[name] } : {}),
    ...(library ? { savedFunctions: () => library } : {}),
    testedFields: (name) => {
      const step = draft.steps.find((s) => s.name === name);
      const test = step ? tests[step.id] : undefined;
      if (!step || !test || test.state !== "done") return undefined;
      const fields = fieldsOut(step.id);
      return fields.length ? fields.map((f) => ({ key: f.key, name: f.name })) : undefined;
    },
  };
}

/** One problem of the source at its place, with what the screen says of it. */
export interface SourceProblem {
  code: string;
  severity: "error" | "warning";
  detail: Record<string, string | number>;
  from: number;
  to: number;
}

/**
 * One piece of JavaScript of a step that the code editor writes: a «Código»'s source, an «Agente»'s «Las hace este
 * código» (AU-51) or one of its code tools (AU-58). `step` is the step validation reads it in, `param` its place there.
 */
export interface Source {
  step: Step;
  param: string;
  text: string;
  /** How a field let go on it is cited (AU-25): of a current row, of the first, or by its step's name (a tool). */
  mode: CodeMode | "step";
  /** A code tool's inputs, what its `$json` holds; absent for the others. */
  inputs?: { key: string }[];
  /** A saved function's own code (AU-147), which is read by itself (`functionProblems`) and not as a step's. */
  saved?: Pick<SavedFunction, "name" | "inputs">;
}

/** The step a function's code is completed in: one that reads every collection, since who calls it connects them. */
const FUNCTION_STEP: Omit<Step, "connections"> = {
  id: "s_fn",
  name: "",
  type: CODE_TYPE,
  params: {},
};
/** «Funciones» has no automation around the code it writes. */
export const NO_DRAFT: Automation = {
  format: FORMAT,
  id: "",
  version: 0,
  name: "",
  steps: [],
  arrows: [],
  settings: {},
};
export const functionSource = (
  fn: Pick<SavedFunction, "name" | "inputs" | "code">,
  collections: readonly DataType[],
): Source => ({
  step: {
    ...FUNCTION_STEP,
    connections: collections.flatMap((c) => (c.key ? [newConnection(c.key)] : [])),
  },
  param: "",
  text: fn.code,
  mode: "step",
  inputs: fn.inputs.filter((i) => i.name).map((i) => ({ key: i.name })),
  saved: { name: fn.name, inputs: fn.inputs },
});
/** What completes a function's code: not what `functionProblems` would then mark. */
const NOT_A_FUNCTIONS: readonly string[] = ["$input", "$", "$fn", "$page"];
export const completesIn = (source: Source, o: { insert: string; kind: string }): boolean =>
  !source.saved ||
  (o.kind !== "step" && o.kind !== "function" && !NOT_A_FUNCTIONS.includes(o.insert));

export const codeSource = (step: Step): Source => ({
  step,
  param: CODE_PARAMS.source,
  text: sourceOf(step),
  mode: modeOf(step),
});

const textIn = (v: unknown): string => (typeof v === "string" ? v : "");

/** «Las hace este código»: it runs once over all the rows of a unit, so it has no current row (AU-51). */
export const readsSource = (step: Step): Source => ({
  step,
  param: AGENT_PARAMS.code,
  text: textIn(step.params[AGENT_PARAMS.code]),
  mode: "all",
});

/** An «Agente»'s code tools as its step keeps them while they are being written: any of its parts may be missing. */
export interface ToolDraft {
  name: string;
  inputs: { name: string; type: string }[];
  code: string;
  /** One of «Funciones» (AU-147): shown, and changed only there. */
  saved?: true;
}
export const toolDrafts = (step: Step): ToolDraft[] => {
  const list = step.params[AGENT_PARAMS.tools];
  return (Array.isArray(list) ? list : []).map((x) => {
    const o = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    return {
      name: textIn(o.name),
      inputs: (Array.isArray(o.inputs) ? o.inputs : []).map((i) => {
        const n = (typeof i === "object" && i !== null ? i : {}) as Record<string, unknown>;
        return { name: textIn(n.name), type: textIn(n.type) || AGENT_TOOLS.types[0] };
      }),
      code: textIn(o.code),
      ...(o[SAVED_TOOL] === true ? { saved: true as const } : {}),
    };
  });
};

/**
 * A code tool's source (AU-58): validation reads it as the only one of its step, so what is missing in another (a
 * name not written yet) hides none of its marks.
 */
export const toolSource = (step: Step, tool: ToolDraft): Source => ({
  step: {
    ...step,
    params: {
      [AGENT_PARAMS.tools]: [
        tool.saved
          ? { name: tool.name, inputs: [], code: tool.code, [SAVED_TOOL]: true }
          : { name: "herramienta", inputs: [], code: tool.code },
      ],
    },
  },
  param: `${AGENT_PARAMS.tools}.0.code`,
  text: tool.code,
  mode: "step",
  inputs: tool.inputs.filter((i) => i.name).map((i) => ({ key: i.name })),
});

/** What is wrong with a name of a code tool or of one of its inputs (AU-58), as validation takes them, or null. */
export const toolNameProblem = (
  name: string,
  others: readonly string[],
  tool: boolean,
): NameProblem | null => functionNameProblem(name, others, tool ? "function" : "input");

/**
 * What is wrong with a piece of code, as validation says it (`codeProblems`, the server's own function): the ones
 * with a place are marks in the editor; the rest (too long, a limit) are said under it. `notConnected`, the
 * collections it cites and is not connected to; `renamed`, each name of before it cites a collection by, with the
 * name of today (AU-192): what their buttons do.
 */
export function sourceProblems(
  source: Source,
  draft: Automation,
  context: CodeContext,
): {
  marks: SourceProblem[];
  whole: SourceProblem[];
  notConnected: string[];
  renamed: { name: string; now: string }[];
} {
  const marks: SourceProblem[] = [];
  const whole: SourceProblem[] = [];
  const notConnected: string[] = [];
  const renamed: { name: string; now: string }[] = [];
  const length = source.text.length;
  const found = source.saved
    ? functionProblems({ ...source.saved, code: source.text }, context.collectionNamed)
    : codeProblems(source.step, draft, context).filter((p) => p.param === source.param);
  for (const p of found) {
    // While his functions are not known (still asked, a server before them) none is said not to exist.
    if (p.code === "code.unknownFunction" && !context.savedFunctions) continue;
    const detail = (p.detail ?? {}) as Record<string, string | number>;
    const placed = typeof detail.from === "number" && typeof detail.to === "number";
    const one: SourceProblem = {
      code: p.code,
      severity: p.severity,
      detail,
      from: placed ? (detail.from as number) : 0,
      to: placed ? (detail.to as number) : length,
    };
    (placed ? marks : whole).push(one);
    if (p.code === "code.notConnected" && typeof detail.collection === "string")
      if (!notConnected.includes(detail.collection)) notConnected.push(detail.collection);
    if (
      p.code === "code.collectionRenamed" &&
      typeof detail.name === "string" &&
      typeof detail.now === "string" &&
      !renamed.some((r) => r.name === detail.name)
    )
      renamed.push({ name: detail.name, now: detail.now });
  }
  return { marks, whole, notConnected, renamed };
}

/**
 * Why «Probar paso» waits (AU-31, AU-36): an empty source, or an error of validation in it, in a «Código» or in any
 * code of an «Agente» (AU-51, AU-58). A warning (a field the last test did not give) never stops it.
 */
export function codeBlocked(
  step: Step,
  draft: Automation,
  context: CodeContext,
): "empty" | "errors" | null {
  const sources = isCode(step)
    ? [codeSource(step)]
    : [
        ...(step.params[AGENT_PARAMS.reads] === "code" ? [readsSource(step)] : []),
        ...toolDrafts(step).map((x) => toolSource(step, x)),
      ];
  if (sources.some((s) => !s.text.trim())) return "empty";
  const wrong = sources.some((s) => {
    const { marks, whole } = sourceProblems(s, draft, context);
    return [...marks, ...whole].some((p) => p.severity === "error");
  });
  return wrong ? "errors" : null;
}

/** «Consola» as the last test kept it, each line checked: anything else is left out, never painted (A-01). */
export function consoleOf(test: { console?: unknown } | undefined): {
  lines: ConsoleLine[];
  dropped: number;
} {
  const c = test?.console;
  if (!c || typeof c !== "object") return { lines: [], dropped: 0 };
  const raw = (c as { lines?: unknown }).lines;
  const dropped = (c as { dropped?: unknown }).dropped;
  const lines: ConsoleLine[] = [];
  for (const l of Array.isArray(raw) ? raw : []) {
    if (!l || typeof l !== "object") continue;
    const { level, text, line, row } = l as Record<string, unknown>;
    if (typeof text !== "string") continue;
    lines.push({
      level: level === "info" || level === "warn" || level === "error" ? level : "log",
      text,
      ...(typeof line === "number" ? { line } : {}),
      ...(typeof row === "number" ? { row } : {}),
    });
  }
  return { lines, dropped: typeof dropped === "number" && dropped > 0 ? dropped : 0 };
}
