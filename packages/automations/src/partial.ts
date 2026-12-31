/**
 * A test of a draft and what it keeps (docs/automatizaciones.md §5.8: AU-90, AU-91, AU-92; phase F14b). «Probar» is
 * `run` with `test: true` (engine.ts): the whole draft from one trigger, reading for real and writing nothing.
 * «Probar paso» is `runTest` with `step`: that step and only what it lacks of the steps before it.
 *
 * What makes a step «changed» is its **print**: one digest per step, the same for a step that would do the same with
 * the same input. A step's print is made of
 * - its type, its action, its parameters, its connections (F14c) and its settings but `note` (a setting it does not
 *   hold counts as its default), each citation counted by the id of the step it cites and never by that step's
 *   name, in its JavaScript too (`$('…')`, in a `{{ }}` or a «Código»);
 * - the print of every step an arrow reaches it from, with the arrow's output and input, in the order of
 *   `arrowsInto`, and the print of every step it cites;
 * - for a trigger, the fields it was last tested with (`tested`), or nothing when it never was.
 * Nothing else: not its name, not where its box is (AU-05), not the automation's name, id or version, not the order
 * its steps and arrows were saved in (AU-12), and not what the collections hold now (the output says when it was
 * tested: AU-72).
 *
 * The server keeps, per automation, the last test of each step (`Kept`), and decides with the prints what a test
 * reuses and what is «puede estar vieja» (AU-92). The app never computes a print.
 */

import { BATCH_TYPE } from "./calls.ts";
import { actionOf, inputsOf, isTrigger } from "./catalogue.ts";
import { CODE_PARAMS, CODE_TYPE } from "./code.ts";
import { agentFixed } from "./connections.ts";
import {
  CannotRun,
  checkTriggerRow,
  type Execution,
  javascriptOf,
  type RunDeps,
  type RunInput,
  runPlanned,
  type StepRecord,
  validationOf,
} from "./engine.ts";
import { type Citation, citationsIn, parseExpression } from "./expression.ts";
import { type Automation, SETTINGS_DEFAULTS, type Step } from "./format.ts";
import { arrowsInto, byCodeUnit, downstream, executionOrder } from "./graph.ts";
import { readCode, renameInCode } from "./javascript.ts";
import { isExpr, type ParamValue } from "./paramValue.ts";
import type { Cell } from "./rows.ts";
import { functionsOf } from "./savedFunctions.ts";
import { canonical } from "./steps.ts";
import { canRun, type ValidationContext, validate } from "./validate.ts";
import { OF_THE_WEB, stopsRun } from "./versions.ts";

/** A step's print: a digest, compared only for equality. */
export type Print = string;

/** What is kept of the last test of a step: the record as the engine gave it, rows and lineage included. */
export interface Kept {
  print: Print;
  record: StepRecord;
  /** When that test ran (epoch ms): «probado hace 2 min». */
  at: number;
  /**
   * The instant and the seed its JavaScript ran with (AU-34, F14c): what a preview of one of its expressions is
   * calculated with, so it shows what the test gave (AU-27). Absent on a step kept before F14c's engine.
   */
  clock?: { now: number; seed: number };
}

/**
 * What a test keeps of one step it decided and did not reuse: its record and print, when it ran, and the instant
 * and seed its JavaScript saw (AU-34), when it had any. Undefined for a step the test did not run.
 */
export function keep(execution: TestExecution, step: string, print: Print): Kept | undefined {
  const record = execution.steps[step];
  if (!record || !execution.ran.includes(step)) return undefined;
  return {
    print,
    record,
    at: execution.started,
    ...(execution.seed === undefined
      ? {}
      : { clock: { now: execution.started, seed: execution.seed } }),
  };
}

/**
 * The print of every step of an automation, by step id. `tested`: by trigger id, the fields that trigger was last
 * tested with. `digest` turns a text of any length into a short one (the server's SHA-256; the package stays pure).
 * The same automation with its steps and arrows saved in another order, a step moved or renamed (its citations
 * rewritten by `renameStep`), or a note changed, gives the same prints. A draft with a cycle still has a print per
 * step (a step in the cycle counts the steps it hangs from by their ids): it cannot be tested, but it is kept.
 */
export function stepPrints(
  automation: Automation,
  tested: Readonly<Record<string, Readonly<Record<string, Cell>>>>,
  digest: (text: string) => string,
): Record<string, Print> {
  const byId = new Map(automation.steps.map((s) => [s.id, s]));
  const idOf = new Map(automation.steps.map((s) => [s.name, s.id]));
  // What each step hangs from: the steps its arrows come from and the steps it cites.
  const from = new Map<string, Set<string>>();
  for (const s of automation.steps) {
    const set = new Set<string>();
    if (!isTrigger(s)) {
      for (const a of automation.arrows)
        if (a.to.step === s.id && byId.has(a.from.step)) set.add(a.from.step);
      for (const name of citedBy(s)) {
        const id = idOf.get(name);
        if (id && id !== s.id) set.add(id);
      }
    }
    from.set(s.id, set);
  }
  const order = topological([...byId.keys()], from);
  const prints: Record<string, Print> = {};
  for (const id of order) {
    const s = byId.get(id) as Step;
    const printOf = (other: string) => prints[other] ?? `cycle:${other}`;
    const arrows = inputsOf(s).flatMap((input) =>
      arrowsInto(automation, order, id, input).map((a) => [
        printOf(a.from.step),
        a.from.output,
        input,
      ]),
    );
    const cited = [...(from.get(id) ?? [])]
      .filter((other) => !automation.arrows.some((a) => a.to.step === id && a.from.step === other))
      .sort(byCodeUnit)
      .map(printOf);
    const { note: _note, ...settings } = { ...SETTINGS_DEFAULTS, ...(s.settings ?? {}) };
    prints[id] = digest(
      canonical({
        type: s.type,
        action: actionOf(s)?.key ?? null,
        params:
          s.type === CODE_TYPE
            ? { ...(byIds(s.params, idOf) as object), [CODE_PARAMS.source]: sourceById(s, idOf) }
            : byIds(s.params, idOf),
        // Only when it has some: the print of every step kept before F14c stays the same.
        ...(s.connections?.length
          ? { connections: byIds(s.connections as unknown as ParamValue, idOf) }
          : {}),
        // The saved functions it calls, as they are (AU-147): changing one makes its callers' tests old.
        ...(automation.functions?.length && functionsOf(s, automation).length
          ? { functions: functionsOf(s, automation) }
          : {}),
        settings,
        arrows,
        cited,
        tested: isTrigger(s) ? (tested[id] ?? null) : null,
      }),
    );
  }
  return prints;
}

/** Every step: one comes after every step it hangs from, ties by id; the steps of a cycle last, by id. */
function topological(
  ids: readonly string[],
  from: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const left = new Map(ids.map((id) => [id, new Set(from.get(id))]));
  const order: string[] = [];
  for (;;) {
    const ready = [...left.entries()].filter(([, f]) => !f.size).map(([id]) => id);
    if (!ready.length) break;
    const next = ready.sort(byCodeUnit)[0] as string;
    order.push(next);
    left.delete(next);
    for (const f of left.values()) f.delete(next);
  }
  return [...order, ...[...left.keys()].sort(byCodeUnit)];
}

/** The names of the steps a step cites: in its simple citations and in its JavaScript (AU-163). */
export function citedBy(step: Step): string[] {
  const names = new Set<string>();
  for (const c of citationsIn([step.params, ...agentFixed(step).map(([, v]) => v)]))
    if (c.step !== null) names.add(c.step);
  const js = javascriptOf(step);
  for (const source of js?.sources ?? [])
    for (const c of readCode(source, js?.kind === "code" ? "code" : "expression").steps)
      names.add(c.name);
  return [...names];
}

/** JavaScript with every `$('Name')` of a step that exists written as its id: what a rename does not change. */
function codeById(
  source: string,
  as: "expression" | "code",
  idOf: ReadonlyMap<string, string>,
): string {
  let out = source;
  for (const c of readCode(source, as).steps) {
    const id = idOf.get(c.name);
    if (id) out = renameInCode(out, c.name, `#${id}`);
  }
  return out;
}

const sourceById = (s: Step, idOf: ReadonlyMap<string, string>): unknown => {
  const source = s.params[CODE_PARAMS.source];
  return typeof source === "string" ? codeById(source, "code", idOf) : source;
};

/** A parameter's value with every citation naming the step it cites by id, never by name. */
function byIds(value: ParamValue, idOf: ReadonlyMap<string, string>): unknown {
  if (isExpr(value))
    return {
      expr: parseExpression(value.expr).map((p) =>
        p.kind === "cite"
          ? { cite: citeById(p.cite, idOf) }
          : p.kind === "text"
            ? { text: p.text }
            : { code: codeById(p.source, "expression", idOf) },
      ),
    };
  if (Array.isArray(value)) return value.map((v) => byIds(v, idOf));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, byIds(v, idOf)]));
  return value;
}

const citeById = (c: Citation, idOf: ReadonlyMap<string, string>) => ({
  step: c.step === null ? null : (idOf.get(c.step) ?? { unknown: c.step }),
  pick: c.pick,
  path: c.path,
});

/**
 * The steps whose kept test no longer stands for them (AU-92): kept with another print than the step has now, in
 * the order of their ids. A step that is no longer in the automation is not one: it has no print.
 */
export function staleSteps(
  prints: Readonly<Record<string, Print>>,
  kept: Readonly<Record<string, Pick<Kept, "print">>>,
): string[] {
  return Object.keys(kept)
    .filter((id) => prints[id] !== undefined && kept[id]?.print !== prints[id])
    .sort(byCodeUnit);
}

export interface TestInput extends Omit<RunInput, "test"> {
  /**
   * «Probar paso»: the id of the step to test. Only that step and the steps it hangs from, back to `trigger`, are
   * decided: nothing after it and nothing on another branch has a record. Absent: «Probar», the whole draft
   * from `trigger`, with nothing reused.
   */
  step?: string;
  /** With `step`: the last test of each step, as the server kept it. */
  kept?: Readonly<Record<string, Kept>>;
  /** The prints of the automation as it is now (`stepPrints`). */
  prints: Readonly<Record<string, Print>>;
  /**
   * «Fijar» (AU-93): by step id, the output pinned on the draft. A pinned step the test decides does not run (no box,
   * no read, no model): its pinned rows are its output, each with the label it had, whatever its print says now (the
   * screen says «puede estar vieja» from the prints). It counts as reused, so «Probar paso» may reuse what hangs from
   * it. A real run never has one: `run` takes no pins.
   */
  pinned?: Readonly<Record<string, StepRecord>>;
  /** The document is a published version, tested as it runs: what does not stop its run (`stopsRun`) stops nothing. */
  published?: boolean;
}

export interface TestExecution extends Execution {
  /**
   * The steps decided in this test and not reused, in order (one skipped or stopped included). With `step`, it is
   * always among them, unless it is pinned (AU-93): «Probar paso» runs it again.
   */
  ran: string[];
  /**
   * The steps before `step` that did not run: their kept record was `done`, their print is the one they have now,
   * and every step they hang from or cite was reused too, so their rows (with their lineage: `.item` still finds its
   * own across them) were taken as they were. A step before `step` with no kept record, a stale one, one that did
   * not end `done`, or one after a step that runs again, runs. The pinned steps the test decided are here too.
   */
  reused: string[];
  /** Of `reused`, the steps that gave their pinned output (AU-93), in order. */
  pinned: string[];
}

/**
 * A test (AU-90, AU-91): `run` with `test: true`, so every read asks the policy and no write is done, and with
 * `step` only what «Probar paso» needs. Validation is the same as `run`'s for the steps it decides: a problem in a
 * step after `step`, or on another branch, does not stop it. Throws `CannotRun` like `run`, and when `step` does not
 * hang from `trigger`.
 */
export async function runTest(input: TestInput, deps: RunDeps): Promise<TestExecution> {
  const { automation, trigger, step } = input;
  const start = automation.steps.find((s) => s.id === trigger);
  if (!start || !isTrigger(start))
    throw new CannotRun(`${trigger} is not a trigger of the automation`);
  let order: string[];
  try {
    order = executionOrder(automation, trigger);
  } catch {
    throw new CannotRun("the automation has a cycle");
  }
  if (step !== undefined) {
    if (!order.includes(step)) throw new CannotRun(`${step} does not hang from ${trigger}`);
    const before = ancestors(automation, step);
    order = order.filter((id) => before.has(id));
  }
  const decided = new Set(order);
  const problems = validate(automation, validationOf(deps) as ValidationContext).filter((p) => {
    if (p.step !== undefined && !decided.has(p.step)) return false;
    const arrow = p.arrow === undefined ? undefined : automation.arrows[p.arrow];
    return !arrow || decided.has(arrow.to.step);
  });
  // A web with no permission yet is said by its own step, so the ones beside it can be tried (IN-07).
  const stops = problems.filter(input.published ? stopsRun : (p) => !OF_THE_WEB.has(p.code));
  if (!canRun(stops)) throw new CannotRun("the automation has errors", problems);
  checkTriggerRow(start, input.fields);

  const reuse = new Map<string, StepRecord>();
  for (const id of order) {
    const pin = input.pinned?.[id];
    if (pin) reuse.set(id, pin);
  }
  // What a «Por tandas» and the steps inside it kept is all its groups together: it runs again, group by group (AU-119).
  const batches = automation.steps.filter((s) => s.type === BATCH_TYPE).map((s) => s.id);
  const down = batches.length ? downstream(automation) : undefined;
  const byGroups = new Set(batches.flatMap((b) => [b, ...(down?.get(b) ?? [])]));
  if (step !== undefined) {
    const byId = new Map(automation.steps.map((s) => [s.id, s]));
    const idOf = new Map(automation.steps.map((s) => [s.name, s.id]));
    for (const id of order) {
      if (id === step || reuse.has(id) || byGroups.has(id)) continue;
      const k = input.kept?.[id];
      if (k?.record.state !== "done" || k.print !== input.prints[id]) continue;
      const s = byId.get(id) as Step;
      const hangs = [
        ...automation.arrows.filter((a) => a.to.step === id).map((a) => a.from.step),
        ...citedBy(s).map((name) => idOf.get(name) ?? ""),
      ].filter((other) => decided.has(other));
      if (hangs.every((other) => reuse.has(other))) reuse.set(id, k.record);
    }
  }
  const { step: _step, kept: _kept, prints: _prints, pinned: _pinned, ...rest } = input;
  const execution = await runPlanned({ ...rest, test: true }, deps, start, { order, reuse });
  return {
    ...execution,
    ran: order.filter((id) => !reuse.has(id)),
    reused: order.filter((id) => reuse.has(id)),
    pinned: order.filter((id) => input.pinned?.[id] !== undefined),
  };
}

/** A step and every step an arrow path reaches it from. */
function ancestors(automation: Automation, step: string): Set<string> {
  const seen = new Set([step]);
  const queue = [step];
  while (queue.length) {
    const id = queue.pop() as string;
    for (const a of automation.arrows)
      if (a.to.step === id && !seen.has(a.from.step)) {
        seen.add(a.from.step);
        queue.push(a.from.step);
      }
  }
  return seen;
}
