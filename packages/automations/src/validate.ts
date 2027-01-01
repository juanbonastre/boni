/**
 * Validation: whether an automation makes sense, said as a list of problems that each point at their step and their
 * parameter (docs/automatizaciones.md §5.1, §5.3, §5.10). The canvas paints them on the box and on the control
 * (F14b), publishing refuses an automation with an error (F14d), and the engine refuses to run one. A draft with
 * problems is still an automation: it is read, saved and edited.
 *
 * It needs no run and no data: only the automation, the catalogue and the shape of the collections it names.
 */

import { isDay } from "@boni/entities";
import { FILTER_OPS } from "@boni/views";
import {
  AGENT_EXAMPLES,
  AGENT_PARAMS,
  AGENT_ROUNDS,
  AGENT_TOOLS,
  codeToolsOf,
  SAVED_TOOL,
} from "./agent.ts";
import {
  AI_RETRY,
  fieldsOf,
  isModelValue,
  isReaderType,
  READER_PARAMS,
  RETRY_PARAM,
} from "./ai.ts";
import { type ArrivingFields, arrivingFields } from "./arriving.ts";
import {
  BONI_ACTION_TYPE,
  BONI_LIMITS,
  BONI_PARAMS,
  BONI_TRIGGERS,
  type BoniAutomation,
  boniOwner,
  boniPiece,
  isBoniTrigger,
  isBoniType,
} from "./boni.ts";
import {
  BATCH_LIMITS,
  BATCH_PARAMS,
  BATCH_TYPE,
  CALL_LIMITS,
  CALL_PARAMS,
  CALL_TYPE,
  type CalledShape,
  FAILURE_PARAMS,
  FAILURE_TYPE,
  WAIT_LIMITS,
  WAIT_PARAMS,
  WAIT_TYPE,
  type WaitUnit,
  waitMs,
} from "./calls.ts";
import {
  actionOf,
  BRANCH_END,
  BRANCH_END_TYPE,
  type FieldsOf,
  flowStep,
  inputsOf,
  isTrigger,
  OUTPUT_BRANCHES,
  outputsOf,
  type ParamSpec,
  pageStep,
  paramsOf,
  peopleStep,
  ROW_FIELD,
  readerStep,
  resultName,
  stepType,
  TIME_OF_DAY,
} from "./catalogue.ts";
import {
  CHANGE_PARAMS,
  isChangeType,
  UPLOAD_PARAMS,
  UPLOAD_TYPE,
  watchedFields,
} from "./changes.ts";
import { chatPageProblems, chatYesProblems, memoryFits } from "./chat.ts";
import {
  AGENT_TYPE,
  CODE_LIMITS,
  CODE_MODES,
  CODE_PARAMS,
  CODE_TYPE,
  CODE_WARNINGS,
  type CodeProblem,
} from "./code.ts";
import { agentFixed, connectionProblems } from "./connections.ts";
import type { CollectionShape, FieldShape } from "./effects.ts";
import {
  type Citation,
  codeParts,
  insideJson,
  parseExpression,
  printCitation,
} from "./expression.ts";
import {
  AUTOMATION_LIMITS,
  type Automation,
  MAIN,
  MAX_RETRIES,
  OUT,
  RUN_LIMIT_KEYS,
  type Step,
} from "./format.ts";
import { byCodeUnit, downstream, findCycle } from "./graph.ts";
import {
  type CodeContext,
  inputFields,
  isCodeContext,
  placeIn,
  readCode,
  type Span,
} from "./javascript.ts";
import { mailReplyFaults } from "./mailReply.ts";
import { CONTROL_PARAMS } from "./pageControls.ts";
import { type PageTarget, SHOW_PARAMS } from "./pageShow.ts";
import { isExpr, type ParamValue } from "./paramValue.ts";
import { ASK_LIMITS, ASK_PARAMS, ASK_TYPE } from "./people.ts";
import { asksByCall, callFaults } from "./phoneCall.ts";
import type { Cell } from "./rows.ts";
import { functionReads } from "./savedFunctions.ts";
import {
  SITUATION_PARAMS,
  SITUATION_TYPE,
  situationHoursWrong,
  situationsIn,
} from "./situation.ts";
import { SITUATION_SET_TYPE } from "./situationSet.ts";
import {
  aboveWeb,
  addressFault,
  addressOf,
  keyOf,
  WEB_LIMITS,
  WEB_PARAMS,
  WEB_TYPE,
  webAllowed,
  webHost,
  webParts,
} from "./web.ts";
import { notAllowed, writesOf } from "./writes.ts";

/**
 * Every problem there is. A code is a key: each app says it to the owner in its `i18n.ts`, with what `detail` carries.
 * Adding one is a change of the contract: the canvas has a text for each.
 */
export const PROBLEMS = [
  // The automation
  "trigger.none", // no step is a trigger
  // A step
  "step.duplicateId",
  "step.emptyName",
  "step.duplicateName", // names are what expressions cite (AU-02). detail: name
  "step.unknownType", // not in the catalogue (AU-08). detail: type
  "step.settings", // a setting out of range (more than MAX_RETRIES tries, a negative wait). param: the setting
  // An arrow (`arrow` is its index)
  "arrow.unknownStep",
  "arrow.unknownOutput", // the step has no such output as it is now (AU-03). detail: output
  "arrow.unknownInput", // detail: input
  "arrow.intoTrigger", // a trigger has no input
  "arrow.duplicate",
  "arrow.cycle", // AU-07: on every arrow of the cycle
  // A parameter (`param` is its key, or the path to the value inside it)
  "param.required",
  "param.unknown", // a key its type's action does not declare, or one whose `when` does not hold (AU-126)
  "param.shape", // a `shape` parameter holds an expression (AU-26)
  "param.value", // not what its control takes: not one of the options, not a number, a list with too few rows. detail, for a value that is not an option of its field: option, field
  "param.condition", // «Las que cumplan…» with no condition (AU-121)
  "param.sameName", // two results of «Agrupar» or «Contar o sumar» get one name, or one is named like a field it groups by (AU-120). detail: name
  // An expression (`param` is the path to it)
  "expr.code", // not a simple citation, and the run has no box: validated with a `CodeContext`, JavaScript is read (AU-22)
  "expr.unknownStep", // cites a name no step has. detail: name
  "expr.notBefore", // cites a step that does not always run before this one. detail: name
  "expr.cannotPair", // `.item` across a step that remakes the rows (AU-13). detail: name, by (the step between), first and all (the citations it proposes instead)
  "expr.noCurrentRow", // `$json` or `.item` in a parameter of a step that works with all the rows
  // The automation's settings
  "limit.over", // a run limit above its ceiling (AU-17): never cut down. param: «limits.<key>»; detail: limit, max, got
  // The collections
  "collection.unknown", // detail: collection
  "collection.noFile", // «Al subir un archivo» on a collection with no field of files (AU-117)
  // His pages (AU-134)
  "page.unknown", // the page is not there, or is in the trash
  "block.unknown", // the page has no such block, or it shows something else now than when it was chosen
  "control.unknown", // the page has no such control
  // His other automations (calls.ts, AU-112, AU-119)
  "automation.unknown", // none of his has that id, or it was never published
  "automation.closed", // it does not let other automations start it
  "automation.cycle", // it comes back to this one
  "automation.field", // a field it does not ask for, or a fixed value of another type. detail: field
  "automation.deep", // the chain of calls passes its depth. detail: max
  "batch.waits", // it may wait, inside a «Por tandas»
  "batch.mixed", // it hangs from two «Por tandas», neither inside the other
  // «Consultar una web» (web.ts, IN-02 to IN-10)
  "web.address", // there is none, or one that may not be asked. detail: why
  "web.permission", // the owner has not allowed this address
  "web.key", // its key is not there any more, or is of another site. detail: why («gone», «site»), host
  "web.place", // something besides a «Programada» or a «Disparado por el usuario» reaches it. detail: name
  "web.many", // more than `WEB_LIMITS.steps` in the automation. detail: max
  "field.unknown", // a field its collection does not have or, with input, no row that arrives by it brings. detail: field, input
  // «Llamada» in the «Por dónde» of a «Preguntar» (phoneCall.ts, D-127)
  "situation.hours", // «Cuando empieza o acaba una situación» ends before it begins. param
  "situation.outside", // «Empezar o acabar una situación» after a mail, a file or a web: it would always be refused (D-180)
  "situation.unknown", // he has none with that id (any more). param; detail: gone, how many of several
  "call.start", // something besides a «Programada», a situation or his own hand may start it. detail: name
  "call.situation", // a situation that starts it has a sign that others may write (D-179). param
  "call.fixed", // what it says aloud holds an expression. param
  "call.long", // too long to be said, or to be shown as its name. param
  "call.answer", // an answer that is not given by voice. param
  "call.options", // more options than are remembered. detail: max
  "call.once", // «Una vez por fila»: a call asks once. param
  "call.personal", // «Solo desde un dispositivo personal»: anyone may pick up a phone. param
  // «Preparar respuesta» (mailReply.ts, IN-25)
  "mailReply.start", // something besides «Llega un correo» may start it. param. detail: name
  "mailReply.long", // what to answer is over its letters. param. detail: max
  // Warnings: it runs, and something is probably missing
  "step.unreachable", // no trigger reaches it
  "output.unconnected", // «sí» or «no» of a «Si», or a rule of «Elegir rama», goes nowhere. detail: output
] as const;
export type ProblemCode = (typeof PROBLEMS)[number];

/** The codes that are only warnings; every other is an error. */
export const WARNINGS: readonly ProblemCode[] = ["step.unreachable", "output.unconnected"];

export interface Problem {
  code: ProblemCode;
  /** An error stops publishing and running; a warning does neither. */
  severity: "error" | "warning";
  /** The id of the step it is about: the box the canvas marks. Absent for a problem of the automation as a whole. */
  step?: string;
  /**
   * Where in the step: a parameter's key («where»), or the path to the value inside it with dots («rules.2.where.0.
   * value», «fields.3.value»): the control the canvas marks. For `step.settings`, the setting's key.
   */
  param?: string;
  /** The index of the arrow it is about, in `automation.arrows`. With `step`, the step the arrow leaves from. */
  arrow?: number;
  /** What the message needs, by fixed keys (the ones each code lists above). Never text for a person. */
  detail?: Record<string, string | number>;
}

/** What validation may ask about the data: the shape of a collection by its key, or undefined when there is none. */
export interface ValidationContext {
  collection(key: string): CollectionShape | undefined;
  /**
   * A model can be called (`RunDeps.ai`, F15): the four reader steps (AU-57) are step types. Without it they are
   * `step.unknownType`, as «Código» is without a box.
   */
  ai?: boolean;
  /**
   * The owner can be asked and told (`RunDeps.people`, F15 E4): «Preguntar», «Avisar» and «Responder» are step types.
   * Without it they are `step.unknownType`.
   */
  people?: boolean;
  /**
   * His pages can be reached (`RunDeps.pages`, F17): «Mostrar en un bloque» is a step type. The blocks of a page that take
   * a result; undefined when there is no such page, null while it is not known yet (the editor is still asking).
   */
  pages?(page: string): readonly PageTarget[] | undefined | null;
  /** The ids of a page's controls, known as `pages` is; without it a control is not checked (a server of before). */
  controls?(page: string): readonly string[] | undefined | null;
  /**
   * Boni's code can be reached (`RunDeps.boni`, F16): «Acción de Boni», «Lector de Boni», «Llega un correo» and
   * «Mensaje de chat» are step types, and in Boni's automation `automation` (as the server knows it from where the
   * automation is stored, never from the document) so are its pieces and its trigger (AU-127, AU-220). Without it, or
   * in another automation, they are `step.unknownType`: a copy loses them, and says so.
   */
  boni?: { automation?: BoniAutomation };
  /**
   * Other automations can be called (`RunDeps.calls`, F18): «Llamar automatización» is a step type. What each is to this
   * one; undefined when there is none with that id, null while it is not known yet (the editor is still asking).
   */
  calls?(automation: string): CalledShape | undefined | null;
  /** The internet can be asked (`RunDeps.web`, F20): «Consultar una web» is a step type. */
  web?: boolean;
  /** The site of a key of his (IN-30); undefined when he has none with that id, null while it is not known. Unchecked without it. */
  webKey?(id: string): string | null | undefined;
  /** Whether he has that situation (D-127); null while it is not known yet, and unchecked without it. */
  situation?(id: string): boolean | null;
  /** Whether all that begins that situation may make his phone ring; unchecked without it. */
  rings?(id: string): boolean | null;
  /**
   * The automation is a turn's, made by the translator (`RunDeps.turn`, AU-258): «Fin de rama» is a step type.
   * Without it, it is `step.unknownType`: no saved automation has one.
   */
  turn?: boolean;
}

/** Whether a Boni type is a step type here: there is a way to Boni's code and, for an owned one, its automation. */
export function boniTyped(type: string, context: Pick<ValidationContext, "boni">): boolean {
  if (!context.boni || !isBoniType(type)) return false;
  const owner = boniOwner(type);
  return owner === undefined || owner === context.boni.automation;
}

/** Whether a trigger waits for a situation that may not make his phone ring. */
const ringless = (s: Step, context: ValidationContext): boolean =>
  // One that is not there is said by itself.
  situationsIn(s).some((id) => context.situation?.(id) && context.rings?.(id) === false);

/**
 * Every problem of an automation, in a fixed order (the automation's, then each step's in the steps' id order with
 * its parameters in the catalogue's order, then the arrows' by index), the same for the same automation whatever
 * the order its steps were saved in. Empty when it can be published. Never throws on an automation `parseAutomation`
 * gave.
 *
 * With a `CodeContext` (a run that has the box) JavaScript is read: «Código» is a step type, a `{{ }}` that is not a
 * simple citation is checked instead of being `expr.code`, and `codeProblems` adds what is wrong with each step's code
 * and connections. Without one, every step's connections are still checked (`connection.*`), and only that.
 */
export function validate(automation: Automation, context: CodeContext): (Problem | CodeProblem)[];
export function validate(automation: Automation, context: ValidationContext): Problem[];
export function validate(
  automation: Automation,
  context: ValidationContext,
): (Problem | CodeProblem)[] {
  const problems: (Problem | CodeProblem)[] = [];
  const code = isCodeContext(context) ? context : undefined;
  /** A type it knows besides «Código»: the catalogue's, and the readers' when a model can be called. */
  const typed = (s: Step) =>
    !!stepType(s.type) ||
    (!!context.ai && (!!readerStep(s.type) || s.type === AGENT_TYPE)) ||
    (!!context.people && !!peopleStep(s.type)) ||
    (!!context.pages && !!pageStep(s.type)) ||
    (!!flowStep(s.type) && (s.type !== CALL_TYPE || !!context.calls)) ||
    (!!context.turn && s.type === BRANCH_END_TYPE) ||
    (!!context.web && s.type === WEB_TYPE) ||
    boniTyped(s.type, context);
  const add = (code: ProblemCode, at: Omit<Problem, "code" | "severity"> = {}) =>
    problems.push({ code, severity: WARNINGS.includes(code) ? "warning" : "error", ...at });

  // The steps in id order; two saved with one id, in a fixed order too.
  const steps = [...automation.steps].sort(
    (a, b) => byCodeUnit(a.id, b.id) || byCodeUnit(JSON.stringify(a), JSON.stringify(b)),
  );
  const byId = new Map<string, Step>();
  const byName = new Map<string, Step[]>();
  for (const s of steps) {
    if (!byId.has(s.id)) byId.set(s.id, s);
    byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
  }
  const down = downstream(automation);
  const arriving = arrivingFields(automation, (key) => context.collection(key), context.controls);
  const reached = new Set<string>();
  for (const s of byId.values())
    if (isTrigger(s)) for (const id of [s.id, ...(down.get(s.id) ?? [])]) reached.add(id);

  if (!steps.some(isTrigger)) add("trigger.none");
  for (const limit of RUN_LIMIT_KEYS) {
    const got = automation.settings?.limits?.[limit];
    const max = AUTOMATION_LIMITS[limit].ceiling;
    if (got !== undefined && got > max)
      add("limit.over", { param: `limits.${limit}`, detail: { limit, max, got } });
  }

  const done = new Set<string>();
  for (const step of steps) {
    if (done.has(step.id)) {
      if (
        byId.get(step.id) !== step &&
        !problems.some((p) => p.code === "step.duplicateId" && p.step === step.id)
      )
        add("step.duplicateId", { step: step.id });
      continue;
    }
    done.add(step.id);
    const at = { step: step.id };
    if (!step.name.trim()) add("step.emptyName", at);
    else if ((byName.get(step.name)?.length ?? 0) > 1)
      add("step.duplicateName", { ...at, detail: { name: step.name } });
    const isCode = code !== undefined && step.type === CODE_TYPE;
    if (!isCode && !typed(step)) {
      add("step.unknownType", { ...at, detail: { type: step.type } });
      problems.push(...connectionProblems(step, context));
      continue;
    }
    const retry = step.settings?.retry;
    if (
      retry &&
      (!Number.isInteger(retry.times) ||
        retry.times < 0 ||
        retry.times > MAX_RETRIES ||
        retry.waitMs < 0)
    )
      add("step.settings", { ...at, param: "retry" });
    if (!isTrigger(step) && !reached.has(step.id)) add("step.unreachable", at);
    if (isCode) {
      codeParams(step, add);
      problems.push(...codeProblems(step, automation, code));
      continue;
    }
    new StepCheck(step, context, byId, byName, down, add, arriving, code !== undefined).run();
    if (step.type === AGENT_TYPE) agentParams(step, add, code !== undefined);
    if (step.type === AGENT_TYPE || isReaderType(step.type)) retryParam(step, add);
    if (step.type === ASK_TYPE) askParams(step, add);
    for (const { code, ...where } of callFaults(automation, step)) add(code, { ...at, ...where });
    if (asksByCall(step) && automation.steps.some((s) => ringless(s, context)))
      add("call.situation", { ...at, param: ASK_PARAMS.via });
    if (step.type === CALL_TYPE) callParams(step, context, add);
    if (step.type === WAIT_TYPE) waitParams(step, add);
    if (step.type === BATCH_TYPE) batchSize(step, add);
    if (step.type === WEB_TYPE) webProblems(step, automation, byId, add, context);
    if (step.type === FAILURE_TYPE) failureParams(step, automation, add);
    if (isChangeType(step.type)) changeParams(step, context, add);
    if (step.type === SITUATION_TYPE && situationHoursWrong(step))
      add("situation.hours", { ...at, param: SITUATION_PARAMS.to });
    if (onlyAfterOutside(automation, step)) add("situation.outside", at);
    if (isBoniType(step.type)) boniParams(step, add);
    for (const { code, ...where } of mailReplyFaults(automation, step))
      add(code, { ...at, ...where });
    if (step.type === BRANCH_END_TYPE) branchEndShape(step, automation, byId, down, add);
    // «Modelo» takes nothing, a model's id or a tag (AU-238); what is no text at all is the control's own problem.
    if (
      (step.type === AGENT_TYPE || isReaderType(step.type) || isBoniType(step.type)) &&
      typeof step.params[READER_PARAMS.model] === "string" &&
      !isModelValue(step.params[READER_PARAMS.model])
    )
      add("param.value", { step: step.id, param: READER_PARAMS.model });
    problems.push(
      ...(code ? codeProblems(step, automation, code) : connectionProblems(step, context)),
    );
    for (const out of outputsOf(step))
      if (
        OUTPUT_BRANCHES.has(step.type) &&
        out !== "error" &&
        !automation.arrows.some((a) => a.from.step === step.id && a.from.output === out)
      )
        add("output.unconnected", { ...at, detail: { output: out } });
  }

  const cycle = findCycle(automation);
  const inCycle = (from: string, to: string) => {
    if (!cycle) return false;
    const i = cycle.indexOf(from);
    return i >= 0 && cycle[(i + 1) % cycle.length] === to;
  };
  const seen = new Set<string>();
  automation.arrows.forEach((arrow, i) => {
    const from = byId.get(arrow.from.step);
    const to = byId.get(arrow.to.step);
    if (!from || !to) {
      add("arrow.unknownStep", { arrow: i, ...(from ? { step: from.id } : {}) });
      return;
    }
    const at = { arrow: i, step: from.id };
    // A step of a type the catalogue lacks has no known outputs or inputs: its own problem says so, once.
    if (typed(from) && !outputsOf(from).includes(arrow.from.output))
      add("arrow.unknownOutput", { ...at, detail: { output: arrow.from.output } });
    if (isTrigger(to)) add("arrow.intoTrigger", at);
    else if (typed(to) && !inputsOf(to).includes(arrow.to.input))
      add("arrow.unknownInput", { ...at, detail: { input: arrow.to.input } });
    const key = JSON.stringify([arrow.from.step, arrow.from.output, arrow.to.step, arrow.to.input]);
    if (seen.has(key)) add("arrow.duplicate", at);
    seen.add(key);
    if (inCycle(from.id, to.id)) add("arrow.cycle", at);
  });
  batchProblems(steps, down, context, add);
  // Under a page's chat no write goes with a «Sí» (AU-137): publishing refuses one, whatever the editor offered.
  problems.push(...chatYesProblems(automation), ...chatPageProblems(automation));
  return problems;
}

type Add = (code: ProblemCode, at: Omit<Problem, "code" | "severity">) => void;

/**
 * What a «Consultar una web» asks beyond its controls (IN-02, IN-04, IN-05, IN-07, IN-10): an address that may be asked and
 * the owner allowed, only a trigger of his hand or of an hour above it, and few of them. «Reintentar» is not its own:
 * its two retries are the server's, before the run's steps start.
 */
function webProblems(
  step: Step,
  automation: Automation,
  byId: ReadonlyMap<string, Step>,
  add: Add,
  context: ValidationContext,
): void {
  const key = keyOf(step);
  const site = key === null ? null : context.webKey?.(key);
  const host = webHost(addressOf(step));
  if (key !== null && context.webKey && site === undefined)
    add("web.key", { step: step.id, param: WEB_PARAMS.key, detail: { why: "gone" } });
  else if (site && host && site !== host)
    add("web.key", { step: step.id, param: WEB_PARAMS.key, detail: { why: "site", host: site } });
  const at = { step: step.id, param: WEB_PARAMS.address };
  const why = addressFault(addressOf(step));
  if (why) add("web.address", { ...at, detail: { why } });
  else if (!webAllowed(step)) add("web.permission", at);
  const above = aboveWeb(automation, step.id);
  if (above !== undefined)
    add("web.place", { step: step.id, detail: { name: byId.get(above)?.name ?? "" } });
  if (step.settings?.retry?.times) add("step.settings", { step: step.id, param: "retry" });
  const all = automation.steps.filter((s) => s.type === WEB_TYPE).map((s) => s.id);
  if (all.sort(byCodeUnit).indexOf(step.id) >= WEB_LIMITS.steps)
    add("web.many", { step: step.id, detail: { max: WEB_LIMITS.steps } });
}

/**
 * What a «Llamar automatización» takes beyond its controls (AU-112): one of his published automations that lets others
 * start it, which does not come back to this one nor make the chain too deep; and in «Campos» only the ones that one asks
 * for, a fixed value of its type.
 */
function callParams(step: Step, context: ValidationContext, add: Add): void {
  const id = step.params[CALL_PARAMS.automation];
  if (typeof id !== "string" || !id) return;
  const at = { step: step.id, param: CALL_PARAMS.automation };
  const to = context.calls?.(id);
  // What closes the chain is said first: this one too, published or not.
  if (to?.chain === "cycle") {
    add("automation.cycle", at);
    return;
  }
  // The editor is still asking.
  if (to === null || !context.calls) return;
  if (!to?.published || !to.open) {
    add(to?.published ? "automation.closed" : "automation.unknown", at);
    return;
  }
  if (to.chain === "deep") add("automation.deep", { ...at, detail: { max: CALL_LIMITS.depth } });
  const fields = step.params[CALL_PARAMS.fields];
  for (const [i, f] of (Array.isArray(fields) ? fields : []).entries()) {
    if (typeof f !== "object" || f === null || Array.isArray(f) || isExpr(f)) continue;
    const asked = to.fields.find((x) => x.key === f.key);
    const param = `${CALL_PARAMS.fields}.${i}.value`;
    if (!asked || (f.value !== undefined && !isExpr(f.value) && !fieldFits(asked.type, f.value)))
      add("automation.field", { step: step.id, param, detail: { field: String(f.key) } });
  }
}

/** What a value of each type a trigger asks for may be («Campos que pide»). Null is no value. */
export const FIELD_VALUES: Readonly<Record<string, (v: unknown) => boolean>> = {
  text: (v) => typeof v === "string",
  number: (v) => typeof v === "number" && Number.isFinite(v),
  checkbox: (v) => typeof v === "boolean",
  date: isDay,
  datetime: (v) => typeof v === "number" && Number.isFinite(v),
  // The row's id (AU-138): whether it is there, and of that collection, is seen where the run starts.
  [ROW_FIELD]: (v) => typeof v === "string" && v !== "",
};
export const fieldFits = (type: string, v: unknown): boolean =>
  v === null || FIELD_VALUES[type]?.(v) === true;

/** An «Esperar»'s fixed amount: over nothing, and `WAIT_LIMITS.days` at most (AU-119). */
function waitParams(step: Step, add: Add): void {
  const { amount, unit, how } = step.params;
  if (how === "until" || typeof amount !== "number") return;
  const u = (typeof unit === "string" ? unit : "hours") as WaitUnit;
  if (!(amount > 0 && waitMs(amount, u) <= waitMs(WAIT_LIMITS.days, "days")))
    add("param.value", { step: step.id, param: WAIT_PARAMS.amount });
}

/** A «Por tandas»'s fixed size: a whole number of rows, from one. */
function batchSize(step: Step, add: Add): void {
  const n = step.params[BATCH_PARAMS.size];
  if (typeof n === "number" && !batchFits(n))
    add("param.value", { step: step.id, param: BATCH_PARAMS.size });
}
export const batchFits = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= BATCH_LIMITS.size.max;

/** The list of «Falla una automatización»: each one once, and never this one (AU-118: not by its own failure). */
function failureParams(step: Step, automation: Automation, add: Add): void {
  const list = step.params[FAILURE_PARAMS.automations];
  if (step.params[FAILURE_PARAMS.which] !== "some" || !Array.isArray(list)) return;
  const seen = new Set<unknown>([automation.id]);
  for (const [i, x] of list.entries()) {
    const id = (x as Record<string, ParamValue> | null)?.automation;
    if (seen.has(id))
      add("param.value", { step: step.id, param: `${FAILURE_PARAMS.automations}.${i}.automation` });
    seen.add(id);
  }
}

/**
 * «Cuando cambia una colección» and «Al subir un archivo» (AU-113, AU-117): the server reads their conditions with no
 * run under way, so their values are fixed; a field is chosen once; and a file goes to a collection that holds files.
 */
function changeParams(step: Step, context: ValidationContext, add: Add): void {
  const wrong = (code: ProblemCode, param: string) => add(code, { step: step.id, param });
  const fixed = (v: ParamValue | undefined, path: string): void => {
    if (isExpr(v)) wrong("param.shape", path);
    else if (Array.isArray(v)) for (const [i, x] of v.entries()) fixed(x, `${path}.${i}`);
    else if (typeof v === "object" && v !== null)
      for (const [k, x] of Object.entries(v)) fixed(x, `${path}.${k}`);
  };
  const where = step.params[CHANGE_PARAMS.where];
  if (Array.isArray(where)) fixed(where, CHANGE_PARAMS.where);
  const seen = new Set<string>();
  for (const [i, field] of (watchedFields(step) ?? []).entries()) {
    if (seen.has(field)) wrong("param.value", `${CHANGE_PARAMS.fields}.${i}.field`);
    seen.add(field);
  }
  const key = step.params[UPLOAD_PARAMS.collection];
  const shape = typeof key === "string" ? context.collection(key) : undefined;
  if (step.type === UPLOAD_TYPE && shape?.fields.length)
    if (!shape.fields.some((f) => f.type === "file"))
      wrong("collection.noFile", UPLOAD_PARAMS.collection);
}

/**
 * What hangs from a «Por tandas» (AU-119): nothing that may wait, since a run goes on from a step and never from the
 * middle of a group; and nothing that hangs from two of them, unless one is inside the other.
 */
function batchProblems(
  steps: readonly Step[],
  down: ReadonlyMap<string, ReadonlySet<string>>,
  context: ValidationContext,
  add: Add,
): void {
  const batches = steps.filter((s) => s.type === BATCH_TYPE && !s.settings?.off).map((s) => s.id);
  if (!batches.length) return;
  for (const step of steps) {
    const mine = batches.filter((b) => down.get(b)?.has(step.id));
    if (!mine.length || step.settings?.off) continue;
    const to = step.params[CALL_PARAMS.automation];
    if (
      step.type === ASK_TYPE ||
      step.type === WAIT_TYPE ||
      (step.type === CALL_TYPE && typeof to === "string" && context.calls?.(to)?.waits)
    )
      add("batch.waits", { step: step.id });
    if (mine.some((a) => mine.some((b) => a !== b && !down.get(a)?.has(b) && !down.get(b)?.has(a))))
      add("batch.mixed", { step: step.id });
  }
}

/**
 * A turn's «Fin de rama» (AU-258) closes the branch of the «Si» its `if` names, and nothing else: its `MAIN` rows come
 * from outside that branch, its `after` only from the «Si» or a step the «Si» reaches, and from both of the «Si»'s ways
 * (the branch taken and not), so it never runs before the branch has ended. Anything else is `param.value` on `if`:
 * only the translator writes one, and a wrong one is its mistake.
 */
function branchEndShape(
  step: Step,
  automation: Automation,
  byId: ReadonlyMap<string, Step>,
  down: ReadonlyMap<string, ReadonlySet<string>>,
  add: Add,
): void {
  const at = { step: step.id, param: BRANCH_END.if };
  const name = step.params[BRANCH_END.if];
  const branch = typeof name === "string" ? byId.get(name) : undefined;
  if (branch?.type !== "if") {
    add("param.value", at);
    return;
  }
  const from = down.get(branch.id) ?? new Set<string>();
  const into = (input: string) =>
    automation.arrows.filter((a) => a.to.step === step.id && a.to.input === input);
  const main = into(MAIN);
  const after = into(BRANCH_END.after);
  const way = (output: string) => {
    const reached = new Set<string>();
    for (const a of automation.arrows)
      if (a.from.step === branch.id && a.from.output === output) {
        reached.add(a.to.step);
        for (const id of down.get(a.to.step) ?? []) reached.add(id);
      }
    return after.some(
      (a) => (a.from.step === branch.id && a.from.output === output) || reached.has(a.from.step),
    );
  };
  if (
    !main.length ||
    main.some((a) => a.from.step === branch.id || from.has(a.from.step)) ||
    !after.length ||
    after.some((a) => a.from.step !== branch.id && !from.has(a.from.step)) ||
    !way(OUT.yes) ||
    !way(OUT.no)
  )
    add("param.value", at);
}

/**
 * «Reintentar si el modelo falla» (`AI_RETRY`, decision 28 of §10): a whole number of retries from 0 to `AI_RETRY.max`.
 */
function retryParam(step: Step, add: Add): void {
  const n = step.params[RETRY_PARAM];
  if (typeof n === "number" && !(Number.isInteger(n) && n >= 0 && n <= AI_RETRY.max))
    add("param.value", { step: step.id, param: RETRY_PARAM });
}

/**
 * What a «Preguntar» takes beyond its controls (AU-125): «Límite de espera» a whole number of days from 1 to
 * `ASK_LIMITS.waitDays.max`, and fixed options a list of distinct texts, at least one (an expression is checked when
 * the run resolves it).
 */
function askParams(step: Step, add: Add): void {
  const at = { step: step.id };
  const days = step.params[ASK_PARAMS.waitDays];
  if (
    typeof days === "number" &&
    !(Number.isInteger(days) && days >= 1 && days <= ASK_LIMITS.waitDays.max)
  )
    add("param.value", { ...at, param: ASK_PARAMS.waitDays });
  const answer = step.params[ASK_PARAMS.answer];
  const options = step.params[ASK_PARAMS.options];
  if (
    (answer === "one" || answer === "several") &&
    options !== undefined &&
    !isExpr(options) &&
    !optionsOk(options)
  )
    add("param.value", { ...at, param: ASK_PARAMS.options });
}

/** A key of «Acción de Boni»'s or «Lector de Boni»'s arguments, as the action list names them. */
const ARG_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
/** An action's name as the list of actions has it (`docs/sistema.md` §4.1): `entities.query`, `pages.create`. */
const ACTION_NAME = /^[a-z][A-Za-z0-9_]{0,40}(\.[a-z][A-Za-z0-9_]{0,40}){0,3}$/;

/**
 * The whole numbers of one of Boni's steps outside what its table allows (AU-127: «Cada cuántas decisiones» 10 to 500),
 * with the range in the detail. Its own function, as the editor says them while he types, before publishing.
 */
export function boniOutOfRange(step: Step): Problem[] {
  const piece = boniPiece(step.type)?.params;
  const keys = [
    ...(step.type === BONI_TRIGGERS.decisions ? (["every"] as const) : []),
    ...(["days", "mails"] as const).filter((k) => piece?.includes(k)),
  ];
  return keys.flatMap((k): Problem[] => {
    const v = step.params[BONI_PARAMS[k]];
    const { min, max } = BONI_LIMITS[k];
    if (typeof v !== "number" || (Number.isInteger(v) && v >= min && v <= max)) return [];
    const at = { step: step.id, param: BONI_PARAMS[k] };
    return [{ code: "param.value", severity: "error", ...at, detail: { min, max } }];
  });
}

/**
 * What a Boni step takes beyond its controls (AU-127, AU-137): what a piece lets change within its bounds
 * (`BONI_LIMITS`), the «Decisora»'s collections each once, «Mensaje de chat»'s texts within the chat's lengths, and the
 * arguments of «Acción de Boni» and «Lector de Boni» each with a key of their own. The bounds are the piece's code's,
 * never this parameter's: a value outside them is an error, not a wider bound.
 */
function boniParams(step: Step, add: Add): void {
  const at = { step: step.id };
  const p = step.params;
  const text = (v: unknown, max: number, param: string) => {
    if (typeof v === "string" && v.length > max) add("param.value", { ...at, param });
  };
  const rows = (v: unknown) =>
    (Array.isArray(v) ? v : []).map((r) =>
      r && typeof r === "object" && !Array.isArray(r) && !isExpr(r as ParamValue)
        ? (r as Record<string, unknown>)
        : {},
    );
  for (const r of boniOutOfRange(step)) add(r.code, { ...at, param: r.param, detail: r.detail });
  if (boniPiece(step.type)?.params.includes("collections")) {
    const keys = rows(p[BONI_PARAMS.collections]).map((r) => r.collection);
    if (new Set(keys).size !== keys.length)
      add("param.value", { ...at, param: BONI_PARAMS.collections });
  }
  // «Regla del remitente» (AU-249): a sender within a mail address's length; «A una colección» names one, «Saltar» none.
  if (boniPiece(step.type)?.params.includes("rules"))
    for (const [i, r] of rows(p[BONI_PARAMS.rules]).entries()) {
      text(r.sender, BONI_LIMITS.sender, `${BONI_PARAMS.rules}.${i}.sender`);
      const named = typeof r.collection === "string" && r.collection !== "";
      if ((r.do === "collection") !== named)
        add("param.value", { ...at, param: `${BONI_PARAMS.rules}.${i}.collection` });
    }
  // «Lectora» (AU-249, AU-255): its instructions and each example within the reader's own text.
  if (boniPiece(step.type)?.params.includes("instructions")) {
    if (!isExpr(p[BONI_PARAMS.instructions]))
      text(p[BONI_PARAMS.instructions], BONI_LIMITS.instructions, BONI_PARAMS.instructions);
    for (const [i, r] of rows(p[BONI_PARAMS.examples]).entries()) {
      text(r.mail, BONI_LIMITS.example, `${BONI_PARAMS.examples}.${i}.mail`);
      text(r.want, BONI_LIMITS.example, `${BONI_PARAMS.examples}.${i}.want`);
    }
  }
  if (step.type === BONI_TRIGGERS.chat) {
    text(p[BONI_PARAMS.welcome], BONI_LIMITS.welcome, BONI_PARAMS.welcome);
    for (const [i, b] of rows(p[BONI_PARAMS.buttons]).entries()) {
      text(b.label, BONI_LIMITS.label, `${BONI_PARAMS.buttons}.${i}.label`);
      text(b.text, BONI_LIMITS.text, `${BONI_PARAMS.buttons}.${i}.text`);
    }
  }
  if (step.type === BONI_ACTION_TYPE) {
    const name = p[BONI_PARAMS.action];
    if (typeof name === "string" && name !== "" && !ACTION_NAME.test(name))
      add("param.value", { ...at, param: BONI_PARAMS.action });
  }
  if (!isBoniTrigger(step.type)) {
    const why = p[BONI_PARAMS.why];
    if (!isExpr(why)) text(why, BONI_LIMITS.why, BONI_PARAMS.why);
    const seen = new Set<unknown>();
    for (const [i, r] of rows(p[BONI_PARAMS.args]).entries()) {
      if (typeof r.key === "string" && (!ARG_KEY.test(r.key) || seen.has(r.key)))
        add("param.value", { ...at, param: `${BONI_PARAMS.args}.${i}.key` });
      seen.add(r.key);
    }
  }
}

/** Fixed options of a question: distinct texts that are not blank, at least one. */
export const optionsOk = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.every((o) => typeof o === "string" && o.trim() !== "") &&
  new Set(v).size === v.length;

/**
 * What an «Agente» takes beyond its controls (AU-51, AU-53, AU-58): «Rondas máximas» a whole number from 1 to
 * `AGENT_ROUNDS.max`, «Campos» what AU-53 says (each key once, a known type, options for an «options» field), the code
 * of «Las hace este código» a text and never an expression, and «Herramientas de código» what `codeToolsOf` takes.
 * «Ejemplos» within its sizes (D-118). With no box (no `CodeContext`), its code is `expr.code`, as any JavaScript is.
 */
function agentParams(step: Step, add: Add, withBox: boolean): void {
  const at = { step: step.id };
  const code = step.params[AGENT_PARAMS.code];
  if (isExpr(code)) add("param.shape", { ...at, param: AGENT_PARAMS.code });
  else if (code !== undefined && typeof code !== "string")
    add("param.value", { ...at, param: AGENT_PARAMS.code });
  else if (step.params[AGENT_PARAMS.reads] === "code") {
    if (typeof code !== "string" || !code.trim())
      add("param.required", { ...at, param: AGENT_PARAMS.code });
    else if (!withBox) add("expr.code", { ...at, param: AGENT_PARAMS.code });
  }
  const given = step.params[AGENT_PARAMS.tools];
  const tools = codeToolsOf(given);
  // More than `AGENT_TOOLS.max` is the list's own problem (its `max`).
  if (!tools) {
    if (!(Array.isArray(given) && given.length > AGENT_TOOLS.max))
      add("param.value", { ...at, param: AGENT_PARAMS.tools });
  } else if (!withBox && tools.length) add("expr.code", { ...at, param: AGENT_PARAMS.tools });
  const rounds = step.params[AGENT_PARAMS.maxRounds];
  if (
    typeof rounds === "number" &&
    !(Number.isInteger(rounds) && rounds >= 1 && rounds <= AGENT_ROUNDS.max)
  )
    add("param.value", { ...at, param: AGENT_PARAMS.maxRounds });
  const memory = step.params[AGENT_PARAMS.memory];
  if (memory !== undefined && !memoryFits(memory))
    add("param.value", { ...at, param: AGENT_PARAMS.memory });
  // «Ejemplos» (D-118): each side within its size, and a day that is one.
  const examples = step.params[AGENT_PARAMS.examples];
  for (const [i, e] of (Array.isArray(examples) ? examples : []).entries()) {
    if (!e || typeof e !== "object" || Array.isArray(e) || isExpr(e as ParamValue)) continue;
    const { day, read, want } = e as Record<string, unknown>;
    const wrong = (key: string) =>
      add("param.value", { ...at, param: `${AGENT_PARAMS.examples}.${i}.${key}` });
    if (typeof day === "string" && day !== "" && !isDay(day)) wrong("day");
    if (typeof read === "string" && read.length > AGENT_EXAMPLES.text) wrong("read");
    if (typeof want === "string" && want.length > AGENT_EXAMPLES.text) wrong("want");
  }
  const fields = step.params[AGENT_PARAMS.fields];
  if (
    step.params[AGENT_PARAMS.answer] === "fields" &&
    Array.isArray(fields) &&
    fields.length &&
    !fieldsOf(fields as Cell)
  )
    add("param.value", { ...at, param: AGENT_PARAMS.fields });
}

/**
 * The parameters of a «Código» (AU-26, AU-30): «Se ejecuta», one of `CODE_MODES` and absent for the first, and the
 * source, a text; neither an expression. What is wrong inside the source is `codeProblems`'.
 */
function codeParams(step: Step, add: Add): void {
  const at = { step: step.id };
  const { mode, source } = CODE_PARAMS;
  for (const k of Object.keys(step.params).sort(byCodeUnit))
    if (k !== mode && k !== source) add("param.unknown", { ...at, param: k });
  for (const k of [mode, source]) {
    const v = step.params[k];
    if (v === undefined) {
      if (k === source) add("param.required", { ...at, param: k });
    } else if (isExpr(v)) add("param.shape", { ...at, param: k });
    else if (k === mode ? !(CODE_MODES as readonly unknown[]).includes(v) : typeof v !== "string")
      add("param.value", { ...at, param: k });
  }
}

/**
 * What is wrong with citing a step from `here` (AU-13, AU-24): one that does not exist, one that does not always run
 * before, `.item` where there is no current row or across a step that remakes the rows. The same for a simple
 * citation and for `$('…')` in JavaScript (javascript.ts).
 */
export function citeProblem(
  cite: Citation,
  here: Step,
  byId: ReadonlyMap<string, Step>,
  byName: ReadonlyMap<string, readonly Step[]>,
  down: ReadonlyMap<string, ReadonlySet<string>>,
  perRow: boolean,
): { code: ProblemCode; detail?: Record<string, string> } | undefined {
  const { step: name, pick } = cite;
  if (name === null) return perRow ? undefined : { code: "expr.noCurrentRow" };
  const cited = byName.get(name)?.[0];
  if (!cited) return { code: "expr.unknownStep", detail: { name } };
  if (!down.get(cited.id)?.has(here.id)) return { code: "expr.notBefore", detail: { name } };
  if (pick !== "item") return undefined;
  if (!perRow) return { code: "expr.noCurrentRow" };
  // A step between the two that remakes the rows: the current row does not come from one of the cited step's.
  const by = [...(down.get(cited.id) ?? [])]
    .filter((id) => id !== here.id && down.get(id)?.has(here.id))
    .sort(byCodeUnit)
    .map((id) => byId.get(id))
    .find((s) => s && actionOf(s)?.pairs === false);
  if (!by) return undefined;
  // What it proposes instead, written as the owner would cite it: the first row, or all of them (AU-13).
  return {
    code: "expr.cannotPair",
    detail: {
      name,
      by: by.name,
      first: printCitation({ ...cite, pick: "first" }),
      all: `${printCitation({ ...cite, pick: "first", path: [] }).slice(0, -".first()".length)}.all()`,
    },
  };
}

/** The operators that compare an option field with one of its options. */
const OPTION_OPS: ReadonlySet<string> = new Set(["is", "is_not", "contains", "not_contains"]);

/** A field or an option a step names that is no longer there: `field.unknown`, or `param.value` with its `option`. */
const isLost = (p: Pick<Problem, "code" | "detail">): boolean =>
  p.code === "field.unknown" || (p.code === "param.value" && p.detail?.option !== undefined);

/**
 * Of what `validate` finds, only the fields and options that are no longer there: what changing the collection of a
 * step leaves broken in it and in the ones after it. The editor marks these as they happen, without waiting for a test
 * (nobody left them so by hand), so they are found with no walk of the whole graph per step, at each change.
 */
export function lostFields(
  automation: Automation,
  context: Pick<ValidationContext, "collection" | "controls">,
): Problem[] {
  const out: Problem[] = [];
  const add: Add = (code, at) => {
    const p: Problem = { code, severity: "error", ...at };
    if (isLost(p)) out.push(p);
  };
  const arriving = arrivingFields(automation, (key) => context.collection(key), context.controls);
  const none = new Map();
  for (const step of automation.steps)
    new StepCheck(step, context, none, none, none, add, arriving, true).run();
  return out;
}

/** The parameters of one step, in the catalogue's order, then the keys it does not declare. */
class StepCheck {
  private readonly step: Step;
  private readonly context: ValidationContext;
  private readonly byId: Map<string, Step>;
  private readonly byName: Map<string, Step[]>;
  private readonly down: Map<string, Set<string>>;
  private readonly add: Add;
  private readonly arriving: (step: string, input: string) => ArrivingFields | undefined;
  private readonly shape: CollectionShape | undefined;
  private readonly perRow: boolean;
  /** JavaScript is read (`codeProblems`): a code part is not `expr.code`. */
  private readonly withBox: boolean;

  constructor(
    step: Step,
    context: ValidationContext,
    byId: Map<string, Step>,
    byName: Map<string, Step[]>,
    down: Map<string, Set<string>>,
    add: Add,
    arriving: (step: string, input: string) => ArrivingFields | undefined,
    withBox = false,
  ) {
    this.withBox = withBox;
    this.step = step;
    this.context = context;
    this.byId = byId;
    this.byName = byName;
    this.down = down;
    this.add = add;
    this.arriving = arriving;
    const c = step.params.collection;
    this.shape = typeof c === "string" ? context.collection(c) : undefined;
    this.perRow = actionOf(step)?.mode === "perRow";
  }

  run(): void {
    const shown = paramsOf(this.step);
    for (const p of shown) this.param(p, this.step.params[p.key], p.key);
    // With no valid action, its parameters are not known yet: only keys no action of its type has are unknown.
    const spec = stepType(this.step.type);
    const known = new Set(
      actionOf(this.step) || !spec
        ? shown.map((p) => p.key)
        : [...shown.map((p) => p.key), ...spec.actions.flatMap((a) => a.params.map((p) => p.key))],
    );
    for (const k of Object.keys(this.step.params).sort(byCodeUnit))
      if (!known.has(k)) this.problem("param.unknown", k);
    // The expressions of an «Agente»'s fixed values (AU-52): they cite as a parameter's do.
    for (const [at, v] of agentFixed(this.step)) this.nested(v, at);
    this.results();
  }

  /** The fields «Agrupar» and «Contar o sumar» give: what they group by, then each result by `resultName`. */
  private results(): void {
    const p = this.step.params;
    const text = (v: ParamValue | undefined) => (typeof v === "string" ? v : undefined);
    const rows = (v: ParamValue | undefined) =>
      (Array.isArray(v) ? v : []).map((x) =>
        typeof x === "object" && x !== null && !Array.isArray(x) && !isExpr(x) ? x : {},
      );
    let grouped: (string | undefined)[] = [];
    let results: { name: string; at: string }[] = [];
    if (this.step.type === "group") {
      grouped = rows(p.by).map((b) => text(b.field));
      results = rows(p.measures).map((m, i) => ({
        name: resultName(text(m.measure) ?? "count", text(m.field)),
        at: `measures.${i}`,
      }));
    } else if (this.step.type === "collection" && actionOf(this.step)?.key === "aggregate") {
      const measure = text(p.measure) ?? "count";
      grouped = [text(p.groupBy)];
      results = [
        {
          name: resultName(measure, measure === "count" ? undefined : text(p.field)),
          at: "measure",
        },
      ];
    }
    const taken = new Set(grouped.filter((g) => g !== undefined));
    for (const r of results) {
      if (taken.has(r.name)) this.problem("param.sameName", r.at, { name: r.name });
      taken.add(r.name);
    }
  }

  private problem(code: ProblemCode, param: string, detail?: Problem["detail"]): void {
    this.add(code, { step: this.step.id, param, ...(detail ? { detail } : {}) });
  }

  private param(p: ParamSpec, saved: ParamValue | undefined, path: string): void {
    const v = saved ?? p.default;
    if (v === undefined || v === null || v === "") {
      if (p.required)
        this.problem(p.control === "conditions" ? "param.condition" : "param.required", path);
      return;
    }
    if (p.control === "value" && p.of === "address") {
      // In pieces of text and days, never an expression at any depth (IN-02).
      if (!webParts(v)) this.problem(isExpr(v) ? "param.shape" : "param.value", path);
      return;
    }
    if (isExpr(v)) {
      if (p.shape) this.problem("param.shape", path);
      else if (p.control === "list" || p.control === "conditions" || p.control === "fields")
        this.problem("param.value", path);
      else this.expression(v.expr, path);
      return;
    }
    switch (p.control) {
      case "value": {
        const ok =
          p.of === "any" ||
          (p.of === "number"
            ? typeof v === "number"
            : p.of === "date"
              ? typeof v === "string" || typeof v === "number"
              : p.of === "time"
                ? typeof v === "string" && TIME_OF_DAY.test(v)
                : typeof v === "string");
        if (!ok) this.problem("param.value", path);
        else this.nested(v, path);
        return;
      }
      case "toggle":
        if (typeof v !== "boolean") this.problem("param.value", path);
        return;
      case "choice":
        if (p.many) {
          // «Por dónde» (AU-246): distinct entries of its closed list, at least one; fields never.
          const opts = "of" in p.options ? [] : p.options;
          if (!Array.isArray(v)) this.problem("param.value", path);
          else if (!v.length) this.problem("param.required", path);
          else if (
            new Set(v).size !== v.length ||
            !v.every((x) => typeof x === "string" && opts.includes(x))
          )
            this.problem("param.value", path);
        } else if (typeof v !== "string") this.problem("param.value", path);
        else if ("of" in p.options) this.field(p.options, v, path);
        else if (!p.options.includes(v)) this.problem("param.value", path);
        return;
      case "picker":
        if (p.many) {
          if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
            this.problem("param.value", path);
          else if (new Set(v).size !== v.length) this.problem("param.value", path);
          else {
            const gone = v.filter((x) => this.context.situation?.(x as string) === false).length;
            if (gone) this.problem("situation.unknown", path, { gone });
          }
        } else if (typeof v !== "string") this.problem("param.value", path);
        else if (p.of === "collection" && !this.context.collection(v))
          this.problem("collection.unknown", path, { collection: v });
        else if (p.of === "page" && this.context.pages?.(v) === undefined)
          this.problem("page.unknown", path);
        else if (p.of === "block") this.block(v, path);
        // One of a list («Falla una automatización»); the one a step calls has its own problems (`callParams`).
        else if (
          p.of === "automation" &&
          this.step.type !== CALL_TYPE &&
          this.context.calls &&
          this.context.calls(v) === undefined
        )
          this.problem("automation.unknown", path);
        else if (p.of === "situation" && this.context.situation?.(v) === false)
          this.problem("situation.unknown", path);
        else if (p.of === "control") {
          const page = this.step.params[CONTROL_PARAMS.page];
          const all = typeof page === "string" ? this.context.controls?.(page) : undefined;
          if (all && !all.includes(v)) this.problem("control.unknown", path);
        }
        return;
      case "list":
        this.list(p, v, path);
        return;
      case "conditions":
        this.conditions(p.over, p.min ?? 0, v, path);
        return;
      case "fields":
        this.fields(p.over, v, path);
        return;
    }
  }

  /** The block of the step's page, showing what it showed when it was chosen (`as`); its page's own problem says more. */
  private block(id: string, path: string): void {
    const { [SHOW_PARAMS.page]: page, [SHOW_PARAMS.as]: as } = this.step.params;
    const blocks = typeof page === "string" ? this.context.pages?.(page) : undefined;
    if (blocks && !blocks.some((b) => b.id === id && b.as === as))
      this.problem("block.unknown", path);
  }

  /**
   * A field of the step's collection, when it names one it knows, or of the rows that arrive, when what they bring is
   * known without running (arriving.ts): a condition on a field that is not there passes no row and says nothing.
   */
  private field(over: FieldsOf, key: string, path: string): void {
    if (over.of === "collection") {
      if (this.shape && !this.shape.fields.some((f) => f.key === key))
        this.problem("field.unknown", path, { field: key });
      return;
    }
    const given = this.arriving(this.step.id, over.input);
    if (given && !given.has(key))
      this.problem("field.unknown", path, { field: key, input: over.input });
  }

  /** The field `key` of those `over` names, as its collection has it; undefined when it is not known. */
  private shapeOf(over: FieldsOf, key: string): FieldShape | undefined {
    return over.of === "collection"
      ? this.shape?.fields.find((f) => f.key === key)
      : (this.arriving(this.step.id, over.input)?.get(key) ?? undefined);
  }

  /** A fixed value of an option field that is not one of its options: another collection's, or one taken out. */
  private option(over: FieldsOf, key: string, value: ParamValue | undefined, path: string): void {
    if (typeof value !== "string" || !value) return;
    const f = this.shapeOf(over, key);
    if (f?.type !== "select" && f?.type !== "multiselect") return;
    if (f.options && !f.options.includes(value))
      this.problem("param.value", path, { option: value, field: key });
  }

  private list(p: Extract<ParamSpec, { control: "list" }>, v: ParamValue, path: string): void {
    if (!Array.isArray(v)) {
      this.problem("param.value", path);
      return;
    }
    if (v.length < (p.min ?? 0) || v.length > (p.max ?? Number.POSITIVE_INFINITY))
      this.problem("param.value", path);
    // A hidden fixed column is the row's id (a rule's output, a field's key): one per row.
    const ids = p.columns.filter((c) => c.place === "hidden" && c.shape).map((c) => c.key);
    const seen = new Map<string, Set<string>>(ids.map((k) => [k, new Set()]));
    for (const [i, row] of v.entries()) {
      const at = `${path}.${i}`;
      if (typeof row !== "object" || row === null || Array.isArray(row) || isExpr(row)) {
        this.problem("param.value", at);
        continue;
      }
      // A column whose `when` does not hold is not asked for, and what was left in it says nothing.
      const asked = (when: ParamSpec["when"]) => {
        if (!when) return true;
        const on = row[when.param] ?? p.columns.find((c) => c.key === when.param)?.default;
        return typeof on === "string" && when.in.includes(on);
      };
      for (const c of p.columns) if (asked(c.when)) this.param(c, row[c.key], `${at}.${c.key}`);
      for (const k of Object.keys(row).sort(byCodeUnit))
        if (!p.columns.some((c) => c.key === k)) this.problem("param.unknown", `${at}.${k}`);
      for (const k of ids) {
        const id = row[k];
        if (typeof id !== "string") continue;
        if (seen.get(k)?.has(id)) this.problem("param.value", `${at}.${k}`);
        seen.get(k)?.add(id);
      }
    }
  }

  private conditions(over: FieldsOf, min: number, v: ParamValue, path: string): void {
    if (!Array.isArray(v)) {
      this.problem("param.value", path);
      return;
    }
    if (v.length < min) this.problem("param.condition", path);
    for (const [i, item] of v.entries()) {
      const at = `${path}.${i}`;
      if (typeof item !== "object" || item === null || Array.isArray(item) || isExpr(item)) {
        this.problem("param.value", at);
        continue;
      }
      if ("join" in item) {
        const rules = item.rules;
        if (
          (item.join !== "and" && item.join !== "or") ||
          !Array.isArray(rules) ||
          Object.keys(item).length !== 2
        ) {
          this.problem("param.value", at);
          continue;
        }
        for (const [j, r] of rules.entries()) {
          if (typeof r === "object" && r !== null && !Array.isArray(r) && "join" in r)
            this.problem("param.value", `${at}.rules.${j}`);
          else this.rule(over, r, `${at}.rules.${j}`);
        }
      } else this.rule(over, item, at);
    }
  }

  private rule(over: FieldsOf, r: ParamValue, at: string): void {
    if (typeof r !== "object" || r === null || Array.isArray(r) || isExpr(r)) {
      this.problem("param.value", at);
      return;
    }
    for (const k of Object.keys(r).sort(byCodeUnit))
      if (k !== "field" && k !== "op" && k !== "value") this.problem("param.unknown", `${at}.${k}`);
    if (typeof r.field !== "string" || !r.field) this.problem("param.value", `${at}.field`);
    else this.field(over, r.field, `${at}.field`);
    if (!FILTER_OPS.includes(r.op as (typeof FILTER_OPS)[number]))
      this.problem("param.value", `${at}.op`);
    const value = r.value;
    if (value === undefined) return;
    if (isExpr(value)) this.expression(value.expr, `${at}.value`);
    else if (typeof value !== "string" && typeof value !== "number")
      this.problem("param.value", `${at}.value`);
    else if (typeof r.field === "string" && OPTION_OPS.has(String(r.op)))
      this.option(over, r.field, value, `${at}.value`);
  }

  private fields(over: FieldsOf, v: ParamValue, path: string): void {
    if (!Array.isArray(v)) {
      this.problem("param.value", path);
      return;
    }
    const seen = new Set<string>();
    for (const [i, item] of v.entries()) {
      const at = `${path}.${i}`;
      if (typeof item !== "object" || item === null || Array.isArray(item) || isExpr(item)) {
        this.problem("param.value", at);
        continue;
      }
      for (const k of Object.keys(item).sort(byCodeUnit))
        if (k !== "field" && k !== "value") this.problem("param.unknown", `${at}.${k}`);
      const field = item.field;
      if (typeof field !== "string" || !field || seen.has(field))
        this.problem("param.value", `${at}.field`);
      else {
        seen.add(field);
        // «Editar campos» writes fields the rows need not have.
        if (over.of === "collection") {
          this.field(over, field, `${at}.field`);
          this.option(over, field, item.value, `${at}.value`);
        }
      }
      if (item.value !== undefined) this.nested(item.value, `${at}.value`);
    }
  }

  /** Every expression inside a value of free shape. */
  private nested(v: ParamValue, path: string): void {
    if (isExpr(v)) this.expression(v.expr, path);
    else if (Array.isArray(v)) for (const [i, x] of v.entries()) this.nested(x, `${path}.${i}`);
    else if (typeof v === "object" && v !== null)
      for (const [k, x] of Object.entries(v)) this.nested(x, `${path}.${k}`);
  }

  private expression(expr: string, path: string): void {
    for (const part of parseExpression(expr)) {
      if (part.kind === "code" && !this.withBox) this.problem("expr.code", path);
      if (part.kind !== "cite") continue;
      const wrong = citeProblem(
        part.cite,
        this.step,
        this.byId,
        this.byName,
        this.down,
        this.perRow,
      );
      if (wrong) this.problem(wrong.code, path, wrong.detail);
    }
  }
}

// ---------------------------------------------------------------- JavaScript and connections

/** Whether a step runs once per row: what `$json` and `.item` need. */
const perRowOf = (step: Step) =>
  step.type === CODE_TYPE
    ? step.params[CODE_PARAMS.mode] === "perRow"
    : actionOf(step)?.mode === "perRow";

/**
 * A piece of JavaScript of a step and the parameter it is in: a «Código»'s source, or the inside of one `{{ }}`. `text`
 * is what its places count from (the whole value of the parameter) and `at` where the piece starts in it. `open`: a
 * `{{` that never closes, at that offset.
 */
interface Piece {
  source: string;
  as: "expression" | "code";
  param: string;
  text: string;
  at: number;
  open?: number;
  /** A simple citation, whose step and row `Validator.expression` already checks: only its field is looked at. */
  cite?: true;
  /**
   * An «Agente»'s own code (AU-51, AU-58): «Las hace este código», over all of a unit's rows, or a code tool, over
   * one row that holds its inputs. Both only read (`agent.reads.write`).
   */
  agent?: "reads" | "tool";
  /** The function of «Funciones» this code tool is (AU-147), by its name. */
  saved?: string;
}

function piecesOf(step: Step): Piece[] {
  if (step.type === CODE_TYPE) {
    const source = step.params[CODE_PARAMS.source];
    return typeof source === "string"
      ? [{ source, as: "code", param: CODE_PARAMS.source, text: source, at: 0 }]
      : [];
  }
  const out: Piece[] = [];
  const walk = (v: ParamValue, path: string) => {
    if (isExpr(v)) {
      const { parts, open } = codeParts(v.expr);
      for (const p of parts)
        out.push({ source: p.source, as: "expression", param: path, text: v.expr, at: p.at });
      for (const p of insideJson(v.expr))
        out.push({ ...p, as: "expression", param: path, text: v.expr, cite: true });
      if (open !== undefined)
        out.push({ source: "", as: "expression", param: path, text: v.expr, at: open, open });
    } else if (Array.isArray(v))
      v.forEach((x, i) => {
        walk(x, `${path}.${i}`);
      });
    else if (typeof v === "object" && v !== null)
      for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  for (const [k, v] of [...Object.entries(step.params), ...agentFixed(step)]) walk(v, k);
  if (step.type === AGENT_TYPE) {
    const code = step.params[AGENT_PARAMS.code];
    if (typeof code === "string" && step.params[AGENT_PARAMS.reads] === "code")
      out.push({
        source: code,
        as: "code",
        param: AGENT_PARAMS.code,
        text: code,
        at: 0,
        agent: "reads",
      });
    // The same tools `agentSources` gives, each with its place in the list.
    for (const [i, t] of (codeToolsOf(step.params[AGENT_PARAMS.tools]) ?? []).entries())
      out.push({
        source: t.code,
        as: "code",
        param: `${AGENT_PARAMS.tools}.${i}.code`,
        text: t.code,
        at: 0,
        agent: "tool",
        ...((step.params[AGENT_PARAMS.tools] as Record<string, unknown>[])[i]?.[SAVED_TOOL] === true
          ? { saved: t.name }
          : {}),
      });
  }
  return out;
}

/**
 * Everything wrong with a step's JavaScript and its connections (`CODE_PROBLEMS`, and the citations' own codes of
 * validate.ts: `expr.unknownStep`, `expr.notBefore`, `expr.cannotPair`, `expr.noCurrentRow`), for `validate` to add
 * to its list: nothing with an error here is tested or published (AU-31). A place (`detail.from`, `to`, `line`,
 * `column`) counts from the start of the parameter's value: the «Código»'s source, or the whole text of a value with
 * `{{ }}` (AU-36).
 */
export function codeProblems(
  step: Step,
  automation: Automation,
  context: CodeContext,
): (CodeProblem | Problem)[] {
  const out: (CodeProblem | Problem)[] = connectionProblems(step, context);
  const perRow = perRowOf(step);
  const connected = new Set(
    (step.connections ?? []).filter((c) => c.read !== false).map((c) => c.collection),
  );
  const down = downstream(automation);
  const byId = new Map(automation.steps.map((s) => [s.id, s]));
  const byName = new Map<string, Step[]>();
  for (const s of automation.steps) byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
  for (const piece of piecesOf(step)) {
    const add = (
      code: (CodeProblem | Problem)["code"],
      at: Pick<Span, "from" | "to"> | undefined,
      detail: Record<string, string | number> = {},
      severity: "error" | "warning" = (CODE_WARNINGS as readonly string[]).includes(code)
        ? "warning"
        : "error",
    ) =>
      out.push({
        code,
        severity,
        step: step.id,
        param: piece.param,
        detail: { ...detail, ...(at ? placeIn(piece.text, piece.at, at) : {}) },
      } as CodeProblem | Problem);
    if (piece.open !== undefined) {
      add("code.syntax", { from: 0, to: 2 }, { message: "a `{{` that never closes" });
      continue;
    }
    const max = piece.as === "code" ? CODE_LIMITS.sourceChars : CODE_LIMITS.expressionChars;
    if (piece.source.length > max) {
      add("code.long", undefined, { max, got: piece.source.length });
      continue;
    }
    const reading = readCode(piece.source, piece.as);
    for (const p of reading.problems)
      add(
        p.code,
        p.detail && typeof p.detail.from === "number" ? spanFrom(p.detail) : undefined,
        withoutPlace(p.detail),
        p.severity,
      );
    // A code tool's `$json` is its inputs: one row, not the step's input.
    const rowHere = piece.agent ? piece.agent === "tool" : perRow;
    if (reading.input?.current && !rowHere && !piece.cite)
      add("expr.noCurrentRow", reading.input.at[0]);
    if (reading.input && reading.input.fields !== "all" && piece.agent !== "tool") {
      const given = inputFields(step, automation, context);
      if (given)
        for (const field of reading.input.fields)
          if (!given.fields.some((f) => f.key === field))
            add("code.fieldNotGiven", reading.input.at[0], { name: given.names.join(", "), field });
    }
    for (const s of reading.steps) {
      const wrong = citeProblem(
        {
          step: s.name,
          pick: s.item ? "item" : "first",
          path: s.fields === "all" ? [] : [...s.fields].slice(0, 1),
        },
        step,
        byId,
        byName,
        down,
        piece.agent ? false : perRow,
      );
      if (wrong) {
        if (!piece.cite) add(wrong.code, s.at[0], wrong.detail);
        continue;
      }
      const tested = context.testedFields?.(s.name);
      if (tested && s.fields !== "all")
        for (const field of s.fields)
          if (!tested.some((f) => f.key === field))
            add("code.fieldNotGiven", s.at[0], { name: s.name, field });
    }
    // A code tool that is a function of «Funciones» which is not there, deleted or brought by who has none (AU-147).
    if (piece.saved !== undefined && !automation.functions?.some((f) => f.name === piece.saved))
      add("code.unknownFunction", undefined, { name: piece.saved });
    // The saved functions it calls (AU-147): each one the automation carries, with every input it declares and no
    // other. What one reads, the step must be connected to; an expression, which has no connections, calls none that
    // reads.
    for (const f of reading.functions) {
      const fn = automation.functions?.find((x) => x.name === f.name);
      if (!fn) {
        add("code.unknownFunction", f.at, { name: f.name });
        continue;
      }
      if (f.inputs) {
        for (const i of fn.inputs)
          if (!f.inputs.includes(i.name))
            add("code.functionInput", f.at, { name: f.name, input: i.name, why: "missing" });
        for (const input of f.inputs)
          if (!fn.inputs.some((i) => i.name === input))
            add("code.functionInput", f.at, { name: f.name, input, why: "unknown" });
      }
      for (const name of functionReads(fn)) {
        const key = context.collectionNamed(name, step.id);
        if (piece.as === "expression") add("code.readInExpression", f.at, { name });
        else if (key === undefined) add("code.unknownCollection", f.at, { name });
        else if (!connected.has(key)) add("code.notConnected", f.at, { collection: key });
      }
    }
    if (piece.as === "code") {
      for (const c of reading.collections) {
        const key = context.collectionNamed(c.name, step.id);
        // A name the published version kept for another collection, which is now called otherwise (AU-192).
        const kept = context.keptKey?.(step.id, c.name);
        const now = kept !== undefined && kept !== key ? context.collectionName?.(kept) : undefined;
        if (kept !== undefined && now !== undefined && now !== c.name)
          add("code.collectionRenamed", c.at[0], { name: c.name, now, collection: kept });
        else if (key === undefined) add("code.unknownCollection", c.at[0], { name: c.name });
        else if (!connected.has(key)) add("code.notConnected", c.at[0], { collection: key });
      }
      // An «Agente»'s code only reads (AU-51, AU-58): every call that asks to save is a problem, wherever it sits.
      if (piece.agent) {
        for (const w of reading.writes)
          add("agent.reads.write", w.at, { name: w.name, action: w.action });
        continue;
      }
      // What it asks to save and its connection does not give (AU-176), from this same reading.
      for (const p of notAllowed(step, writesOf(reading), (name) =>
        context.collectionNamed(name, step.id),
      ))
        add(p.code, spanFrom(p.detail ?? {}), withoutPlace(p.detail));
    }
  }
  return out;
}

const PLACE = ["line", "column", "from", "to"];
const spanFrom = (d: Record<string, string | number>) => ({
  from: Number(d.from),
  to: Number(d.to),
});
const withoutPlace = (d: Record<string, string | number> | undefined) =>
  Object.fromEntries(Object.entries(d ?? {}).filter(([k]) => !PLACE.includes(k)));

/** Whether a list of problems lets the automation run: no errors (warnings do not count). */
export const canRun = (problems: readonly Pick<Problem, "severity">[]): boolean =>
  problems.every((p) => p.severity !== "error");

/**
 * Whether a step could only run after something from outside, whatever happens: a mail or a file starts it, or its run
 * asks a web, which is always asked before any step.
 */
function onlyAfterOutside(a: Pick<Automation, "steps" | "arrows">, step: Step): boolean {
  if (step.type !== SITUATION_SET_TYPE || step.settings?.off) return false;
  const down = downstream(a as Automation);
  const webs = a.steps.filter((s) => s.type === WEB_TYPE && !s.settings?.off).map((s) => s.id);
  return a.steps.some((s) => {
    const after = down.get(s.id);
    if (!after?.has(step.id)) return false;
    return (
      s.type === BONI_TRIGGERS.mail || s.type === UPLOAD_TYPE || webs.some((w) => after.has(w))
    );
  });
}
