/**
 * «Funciones» on the server (docs/automatizaciones.md AU-147, phase F19): the owner's saved functions listed with who
 * uses each, kept, deleted and tried with their own tests. Changing one is from a personal device, as publishing is
 * (decision 13): it changes what his drafts would do. It never changes what already runs, since a published version
 * carries its own copy (library.ts attaches it to a draft; publish.ts writes it into the version).
 *
 * A function is kept whole, by «Guardar»: one with a problem in its code (`functionProblems`) is refused, a save over
 * a newer one too (`stale`), and so is a name another one has. Deleting one that is used is allowed: its versions go
 * on with their copy and its drafts are marked until it comes back or the call goes.
 *
 * Its tests run as «Probar» runs a step: the function called by a «Código» of an automation kept nowhere, in the box,
 * behind the policy, writing nothing (AU-90). One that reads collections is given, only for its test, connections that
 * read the ones it names, as the step that calls it would have. So trying one is from a personal device too: its code
 * comes with the request, while «Probar» of an automation runs the draft the store keeps.
 */
import type { Trust } from "@boni/agent";
import {
  type Automation,
  type Box,
  type Cell,
  CODE_PARAMS,
  CODE_TYPE,
  type CodeProblem,
  canonical,
  FORMAT,
  FUNCTION_LIMITS,
  type FunctionDoc,
  functionProblems,
  functionReads,
  functionsNamed,
  MAIN,
  newConnection,
  parseAutomation,
  parseFunctionDoc,
  type StepError,
  withFunctions,
} from "@boni/automations";
import { newId } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { sandboxBox } from "./box.ts";
import { collectionNamed } from "./collections.ts";
import { functionOf, mayCall } from "./library.ts";
import { BAD, type Hand, NOT_FOUND, type ServiceError, tryDocument } from "./service.ts";

/** One automation that calls a function, in its draft or in the version that runs. */
export interface FunctionUser {
  id: string;
  name: string;
  /** The version that runs carries a copy that is not the function of now: publishing it again brings it. */
  behind: boolean;
}

/** A function as «Funciones» shows it. */
export interface FunctionView {
  id: string;
  rev: number;
  fn: FunctionDoc;
  updated: number;
  usedBy: FunctionUser[];
}

export type FunctionRefusal =
  | { refused: "not-personal" }
  /** Another one has that name. */
  | { refused: "taken" }
  /** It changed since the screen read it, or it is deleted. */
  | { refused: "stale" }
  /** `FUNCTION_LIMITS.functions` already. */
  | { refused: "full"; max: number }
  /** Its code has a problem. */
  | { refused: "blocked"; problems: CodeProblem[] };

/** The names of the saved functions a document names: called by its code, or a code tool of an «Agente». */
const namesIn = (a: Automation): Set<string> => new Set(a.steps.flatMap(functionsNamed));

/** «Funciones»: every living one, with the automations that call it. A read of the owner's hand. */
export function functionsView(store: UserStore): { functions: FunctionView[] } {
  const rows = store.journal.savedFunctions();
  const library = rows.flatMap((r) => functionOf(r.doc) ?? []);
  const users = new Map<string, FunctionUser[]>();
  if (library.length)
    for (const row of store.journal.automations()) {
      const draft = store.journal.automationDraft(row.id)?.doc ?? "";
      const running =
        row.published === null
          ? ""
          : (store.journal.automationVersion(row.id, row.published)?.doc ?? "");
      const [mine, runs] = [draft, running].map((doc) =>
        mayCall(doc) ? parseAutomation(JSON.parse(doc)) : null,
      );
      const names = new Set([...(mine ? namesIn(mine) : []), ...(runs ? namesIn(runs) : [])]);
      if (!names.size) continue;
      for (const f of library) {
        if (!names.has(f.name)) continue;
        const behind =
          !!runs &&
          namesIn(runs).has(f.name) &&
          canonical(
            withFunctions(runs, [f, ...(runs.functions ?? []).filter((x) => x.name !== f.name)]),
          ) !== canonical(runs);
        users.set(f.name, [...(users.get(f.name) ?? []), { id: row.id, name: row.name, behind }]);
      }
    }
  return {
    functions: rows.flatMap((r) => {
      const fn = functionOf(r.doc);
      if (!fn) return [];
      return [{ id: r.id, rev: r.rev, fn, updated: r.updated, usedBy: users.get(fn.name) ?? [] }];
    }),
  };
}

/** «Guardar»: a new one without `id`, else over the `rev` the screen read. */
export function keepFunction(
  store: UserStore,
  request: { id?: string; rev?: number; fn: unknown },
  hand: Hand & { trust: Trust },
): { id: string; rev: number } | FunctionRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const fn = parseFunctionDoc(request.fn);
  if (!fn) return BAD;
  const problems = functionProblems(fn, collectionNamed(store)).filter(
    (p) => p.severity === "error",
  );
  if (problems.length) return { refused: "blocked", problems };
  const all = store.journal.savedFunctions();
  const before = request.id === undefined ? null : store.journal.savedFunction(request.id);
  if (request.id !== undefined && !before) return NOT_FOUND;
  if (all.some((f) => f.name === fn.name && f.id !== request.id)) return { refused: "taken" };
  if (!before && all.length >= FUNCTION_LIMITS.functions)
    return { refused: "full", max: FUNCTION_LIMITS.functions };
  if (before && !Number.isInteger(request.rev)) return BAD;
  const id = before?.id ?? `n_${newId("e").slice(2)}`;
  const kept = store.journal.keepSavedFunction(
    { id, name: fn.name, doc: JSON.stringify(fn), device: hand.device, updated: hand.now },
    before ? (request.rev as number) : null,
  );
  return kept ? { id, rev: before ? before.rev + 1 : 1 } : { refused: "stale" };
}

/** «Eliminar» and its «Deshacer»: one whose name or whose place another took meanwhile does not come back. */
export function setFunctionDeleted(
  store: UserStore,
  id: string,
  deleted: boolean,
  hand: { trust: Trust },
): { ok: true } | FunctionRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const f = store.journal.savedFunction(id);
  if (!f) return NOT_FOUND;
  if (!deleted && f.deleted) {
    const all = store.journal.savedFunctions();
    if (all.some((x) => x.name === f.name)) return { refused: "taken" };
    if (all.length >= FUNCTION_LIMITS.functions)
      return { refused: "full", max: FUNCTION_LIMITS.functions };
  }
  store.journal.setSavedFunctionDeleted(id, deleted);
  return { ok: true };
}

/** How one test of a function went. */
export interface FunctionTestResult {
  ok: boolean;
  /** What it gave, when it ended. */
  got?: Cell;
  /** Why it did not: the engine's, with the line of the function's code in its message. */
  error?: StepError;
}

/** Its failure without the place of the call, which is of a line nobody wrote: the message says the function's own. */
function ofFunction(e: StepError): StepError {
  if (!e.why?.detail) return e;
  const { line: _l, column: _c, ...detail } = e.why.detail;
  return { ...e, why: { ...e.why, detail } };
}

/** The automation, kept nowhere, that calls a function with a test's inputs. */
function caller(fn: FunctionDoc, inputs: Record<string, Cell>, reads: string[]): Automation {
  const [start, code] = ["s_inicio", "s_codigo"];
  // An input the test does not give is null, as an empty field of a row is.
  const given = Object.fromEntries(fn.inputs.map((i) => [i.name, inputs[i.name] ?? null]));
  return withFunctions(
    {
      format: FORMAT,
      id: "a_funcion",
      version: 0,
      name: fn.name,
      steps: [
        { id: start, name: "Inicio", type: "manual", params: { fields: [] } },
        {
          id: code,
          name: "Código",
          type: CODE_TYPE,
          params: {
            [CODE_PARAMS.mode]: "all",
            [CODE_PARAMS.source]: `return [{ resultado: $fn('${fn.name}', ${JSON.stringify(given)}) }];`,
          },
          ...(reads.length ? { connections: reads.map((key) => newConnection(key)) } : {}),
        },
      ],
      arrows: [{ from: { step: start, output: MAIN }, to: { step: code, input: MAIN } }],
      settings: {},
    },
    [fn],
  );
}

/** «Probar»: the function as the screen has it, saved or not, with each of its tests, in their order. It keeps nothing. */
export async function testFunction(
  store: UserStore,
  fn: unknown,
  hand: Hand & { trust: Trust; zone: string },
  box: Box = sandboxBox(),
): Promise<{ results: FunctionTestResult[] } | FunctionRefusal | ServiceError> {
  const f = parseFunctionDoc(fn);
  if (hand.trust !== "personal") return { refused: "not-personal" };
  if (!f) return BAD;
  const named = collectionNamed(store);
  const problems = functionProblems(f, named).filter((p) => p.severity === "error");
  if (problems.length) return { refused: "blocked", problems };
  const reads = [...new Set(functionReads(f).flatMap((name) => named(name) ?? []))];
  const results: FunctionTestResult[] = [];
  for (const t of f.tests) {
    const e = await tryDocument(store, caller(f, t.inputs, reads), "s_inicio", hand, box);
    const step = e.steps.s_codigo;
    if (step?.state !== "done") {
      results.push({ ok: false, ...(e.error ? { error: ofFunction(e.error) } : {}) });
      continue;
    }
    const got = (step.out[MAIN]?.[0]?.json.resultado ?? null) as Cell;
    results.push({ ok: canonical(got) === canonical(t.gives), got });
  }
  return { results };
}
