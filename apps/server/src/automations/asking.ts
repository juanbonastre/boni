/**
 * «Pedir a Boni» and «Escribir con IA» on the server (docs/automatizaciones.md AU-141, AU-39, phase F19): what the owner
 * asks for in the editor goes to the account's «Agente» model with the draft and the shape of his data, and what comes
 * back is only a proposal. Nothing is kept, tried or run here (D-112): the app shows it and his hand takes it, whole or in part.
 *
 * What a model is given: the words he wrote, the draft, the steps there are, and his collections by key, name and type
 * of their fields. Never a value of a row, a test's included: of an earlier step, the names of the fields it gave. A
 * draft that names a collection he keeps from the models is not sent at all (`closed`): its steps say what is in it. One
 * that came in a package, or is a copy of one that did, goes with `outside`: its words are someone else's (AU-145).
 *
 * What of its answer is let through: an edit read by the format's reader (`readEdit`), applied by code (`edited`: no
 * «Modelo» and no «Sí» of the model's, AU-243, AU-188) and checked as «Publicar» checks it. A problem the draft already had
 * is his and stops nothing; a new one goes back to the model once, and if it is still there he gets no proposal.
 */
import { randomBytes } from "node:crypto";
import {
  ASK_CHANGE_HASH,
  ASK_CHANGE_PROMPT,
  ASK_CODE_HASH,
  ASK_CODE_PROMPT,
  type ModelRequest,
  readStore,
  STEP_ABOUT,
  type Trust,
} from "@boni/agent";
import {
  type Automation,
  actionOf,
  arrivingFields,
  arrowAncestors,
  blocking,
  CANNOT_MAX,
  CODE_LIMITS,
  CODE_PARAMS,
  CODE_TYPE,
  type CodeContext,
  changesOf,
  citationsIn,
  edited,
  type FieldShape,
  isExpr,
  isTrigger,
  leavingFields,
  MAIL_TYPES,
  MAIN,
  OFFERED,
  ONLY_HIS,
  outputsOf,
  type ParamSpec,
  type ParamValue,
  type Problem,
  parseExpression,
  publishChecks,
  readCode,
  readEdit,
  SITUATION_SET_TYPE,
  SITUATION_TYPE,
  type Step,
  type StepTypeSpec,
  validate,
  withoutFunctions,
  withoutHis,
} from "@boni/automations";
import { type Label, plannerMaySee } from "@boni/entities";
import { languageOf, type UserStore } from "@boni/store";
import { declared } from "../accessList.ts";
import { SITUATIONS } from "../situations.ts";
import { askModel, dayIn } from "./ai.ts";
import { boniOwn, mailHooksOf } from "./boni.ts";
import { callables } from "./calls.ts";
import { libraryOf } from "./library.ts";
import { modelClock, modelsOf } from "./modelsOf.ts";
import { paramOf } from "./paramTold.ts";
import { aiProblems, contextOf, outsideOf } from "./publish.ts";
import { BAD, NOT_FOUND, open, type ServiceError } from "./service.ts";
import { packaged, saidOf } from "./words.ts";

export const ASK_LIMITS = {
  /** What he asks for, in characters. */
  text: 2_000,
  /** The whole of what one request says, in characters: a draft past this is too long to be sent. */
  input: 300_000,
  /** An option field says its options up to this many; past them, none. */
  options: 100,
  /**
   * Both calls together, in ms: under the 180 s the apps give this route (`SLOW_PATH`), so he gets why and not a cut.
   */
  ms: 170_000,
  /** With less than this left, the model is not asked again. */
  againMs: 15_000,
} as const;

export type AskRequest = {
  /** The draft's `rev` the screen showed: the app keeps it before asking, and the proposal is over that one. */
  rev?: number | undefined;
  text?: string | undefined;
} & (
  | { what: "change" }
  /** The source of a «Código» step, or, with `param` (its path in the step), an expression of any step. */
  | { what: "code"; step: string; param?: string | undefined }
);

/** Why there is no proposal, as keys the app words. */
export type AskRefusal =
  | { refused: "not-personal" | "stale" | "boni-own" | "too-long" | "unfit" | "same" }
  /** The names of the collections the draft uses and no model may see. */
  | { refused: "closed"; names: string[] }
  /** The model was not asked or did not answer: `budget`, `no-model`, `no-key`, `timeout` or `model-…`. */
  | { refused: "model"; why: string }
  /** It says it cannot be done, in a sentence a model wrote: plain text, never followed. */
  | { refused: "cannot"; why: string };

export type AskAnswer =
  | { automation: Automation; outside: string[] }
  | { source: string }
  | AskRefusal
  | ServiceError;

export interface AskHand {
  now: number;
  zone: string;
  trust: Trust;
  /** Tests only: a shorter time for both calls. */
  ms?: number;
}

const newStepId = () => `s_${randomBytes(5).toString("hex")}`;

/** «Pedir a Boni» or «Escribir con IA»: see the top of this file. */
export async function askBoni(
  store: UserStore,
  id: string,
  request: AskRequest,
  hand: AskHand,
): Promise<AskAnswer> {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const text = request.text?.trim() ?? "";
  if (!text) return BAD;
  if (text.length > ASK_LIMITS.text) return { refused: "too-long" };
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  if (boniOwn(store.journal.automation(id)?.by ?? "")) return { refused: "boni-own" };
  if (o.draft.rev !== request.rev) return { refused: "stale" };
  const shut = closedIn(store, o.automation);
  if (shut.length) return { refused: "closed", names: shut };
  const turn: Turn = { store, id, text, hand, draft: o.automation, known: seenBy(store) };
  return request.what === "change" ? askChange(turn) : askCode(turn, request.step, request.param);
}

/**
 * What he asked for in the conversation, as a whole automation or as a change of one of his (AU-140, D-193): written by
 * the same model and held to the same checks as «Pedir a Boni». `id` null: a new one, from an empty draft. Nothing is kept.
 */
export async function askFromTurn(
  store: UserStore,
  id: string | null,
  text: string,
  blank: Automation,
  hand: Pick<AskHand, "now" | "zone">,
): Promise<AskAnswer> {
  if (!text.trim()) return BAD;
  if (text.length > ASK_LIMITS.text) return { refused: "too-long" };
  const draft = id ? open(store, id)?.automation : blank;
  if (!draft) return NOT_FOUND;
  if (boniOwn(store.journal.automation(draft.id)?.by ?? "")) return { refused: "boni-own" };
  const names = closedIn(store, draft);
  if (names.length) return { refused: "closed", names };
  const known = seenBy(store);
  return askChange({
    store,
    id: draft.id,
    text,
    hand: { ...hand, trust: "personal" },
    draft,
    known,
  });
}

interface Turn {
  store: UserStore;
  id: string;
  text: string;
  hand: AskHand;
  draft: Automation;
  /** The store with only the collections the models see: what is not there for them does not exist (DT-22). */
  known: UserStore;
}

const seenBy = (store: UserStore): UserStore =>
  Object.assign(Object.create(store) as UserStore, {
    schema: () => ({ ...store.schema(), types: readStore(store).schema().types }),
  });

/** The names of the collections a draft uses and no model may see. */
function closedIn(store: UserStore, a: Automation): string[] {
  const seen = seenBy(store).schema().types;
  return [...new Set([...declared(store, a, null).keys(), ...named(store, a)])].flatMap((t) =>
    seen[t] ? [] : (store.schema().types[t]?.name ?? []),
  );
}

/**
 * The collections a draft names, whatever it does with them: one whose connection says «No» to everything, the one a
 * field asks a row of, one its code cites with no connection. `declared` says only what the automation reaches.
 */
function named(store: UserStore, a: Automation): string[] {
  const types = Object.values(store.schema().types);
  const found = new Set<string>();
  const look = (v: unknown, key?: string): void => {
    if (typeof v === "string") {
      if (key === "collection") for (const t of types) if (t.key === v) found.add(t.id);
      if (v.includes("$col"))
        for (const c of readCode(v, "code").collections)
          for (const t of types) if (t.name === c.name) found.add(t.id);
    } else if (Array.isArray(v)) for (const x of v) look(x, key);
    else if (typeof v === "object" && v !== null)
      for (const [k, x] of Object.entries(v)) look(x, k);
  };
  for (const s of a.steps) look([s.params, s.connections ?? []]);
  return [...found];
}

/**
 * Asks, and asks once more with what was wrong. `read` gives the answer, or its problems; those only he can judge
 * (`soft`: a field no test has shown) stop nothing the second time.
 */
async function answered<T>(
  t: Turn,
  prompt: { system: string; hash: string; maxTokens: number },
  input: Record<string, unknown>,
  read: (json: unknown, last: boolean) => { ok: T } | { problems: string[] },
): Promise<{ ok: T } | AskRefusal> {
  const m = modelsOf(t.store);
  if (!m) return { refused: "model", why: "no-model" };
  if (JSON.stringify(input).length > ASK_LIMITS.input) return { refused: "too-long" };
  const until = performance.now() + (t.hand.ms ?? ASK_LIMITS.ms);
  let again: { answer: unknown; problems: string[] } | undefined;
  for (const last of [false, true]) {
    const left = Math.floor(until - performance.now());
    if (last && left < (t.hand.ms === undefined ? ASK_LIMITS.againMs : 1)) break;
    const req: ModelRequest = {
      role: "planner",
      system: prompt.system,
      input: again ? { ...input, again } : input,
      schema: {},
      structured: false,
      maxTokens: prompt.maxTokens,
    };
    const got = await askModel(
      { ...m, store: t.store, run: `ask_${t.id}`, ...modelClock() },
      req,
      prompt.hash,
      left,
    );
    if ("refused" in got) {
      if (got.refused !== "model-not-json" || last) return { refused: "model", why: got.refused };
      again = { answer: null, problems: ["the answer was not one JSON object"] };
      continue;
    }
    const r = read(got.json, last);
    if (!("problems" in r)) return r;
    again = { answer: got.json, problems: r.problems.slice(0, 20) };
  }
  return { refused: "unfit" };
}

/** What both requests say of now: his words, the day and the language of what the model writes. */
const common = (t: Turn) => ({
  request: t.text,
  today: dayIn(t.hand.now, t.hand.zone),
  language: languageOf(t.store) === "en" ? "English" : "Spanish",
  functions: libraryOf(t.store).map((f) => ({ name: f.name, about: f.about, inputs: f.inputs })),
});

// ---------------------------------------------------------------- «Pedir a Boni»

/** A step type as the model reads it: what it is for, and its parameters by key. */
const told = (s: StepTypeSpec) => ({
  type: s.type,
  about: STEP_ABOUT[s.type] ?? "",
  inputs: s.inputs,
  ...(s.params.length ? { params: s.params.filter(shown).map(paramOf) } : {}),
  actions: s.actions.map((a) => ({
    ...(s.actions.length > 1 ? { action: a.key } : {}),
    outputs: a.outputs,
    params: a.params.filter(shown).map(paramOf),
  })),
});
/** Neither what is never painted (but the fixed id of a list's row, which it has to write) nor what is only his (AU-243, D-118). */
const shown = (p: ParamSpec) => p.place !== "hidden" && !ONLY_HIS.includes(p.key);

/**
 * His collections as a model may know them: by key, with their fields and, of an option field, its options. A name the
 * planner may not see (`plannerMaySee`: it came from outside) is not said, as in a turn (`schemaView`): what the draft
 * already uses of it goes by its key alone, and the rest is left out.
 */
function collectionsFor(t: Turn, context: CodeContext) {
  const draft = JSON.stringify(t.draft.steps);
  const sayable = (x: { key: string; label: Label }) =>
    plannerMaySee(x.label) || draft.includes(JSON.stringify(x.key));
  return Object.values(t.known.schema().types)
    .filter((x) => !x.archived && sayable(x))
    .map((x) => {
      const shape = new Map(context.collection(x.key)?.fields.map((f) => [f.key, f]));
      return {
        key: x.key,
        ...(plannerMaySee(x.label) ? { name: x.name } : {}),
        fields: x.fields
          .filter((f) => !f.archived && !f.hidden && sayable(f))
          .map((f) => {
            const names = shape.get(f.key)?.optionNames;
            const hidden = new Set(
              (f.options ?? []).filter((o) => !plannerMaySee(o.label)).map((o) => o.id),
            );
            const options =
              names && Object.fromEntries(Object.entries(names).filter(([id]) => !hidden.has(id)));
            const target = f.relation && t.known.schema().types[f.relation.target]?.key;
            return {
              key: f.key,
              ...(plannerMaySee(f.label) ? { name: f.name } : {}),
              type: f.type,
              ...(target ? { rowsOf: target } : {}),
              ...(options && Object.keys(options).length <= ASK_LIMITS.options ? { options } : {}),
            };
          }),
      };
    });
}

/**
 * The fields each step gives, as names: what the draft says of them, or what its last test gave when only a run knows
 * (a «Código», a model). Of a test, the keys of its first row and nothing of what they hold, and only when all of them are
 * names: written in the step, or of a field of his collections. A code may make keys of his values (a total by client),
 * and those are data. One of a step the proposal changes says nothing any more.
 */
function fieldsBy(t: Turn, doc: Automation, context: CodeContext) {
  const named = new Map(
    Object.values(t.known.schema().types).flatMap((x) =>
      x.fields.filter((f) => plannerMaySee(f.label)).map((f) => [f.key, f.name]),
    ),
  );
  const leaving = leavingFields(doc, context.collection);
  const say = (key: string, f: FieldShape | null) => ({
    key,
    ...(f ? { type: f.type, ...(named.get(key) ? { name: named.get(key) } : {}) } : {}),
  });
  return (step: Step) => {
    const known = leaving(step.id);
    if (known) return [...known].map(([k, f]) => say(k, f));
    if (JSON.stringify(t.draft.steps.find((s) => s.id === step.id)) !== JSON.stringify(step))
      return undefined;
    const out = outputsOf(step)[0];
    const [row] = out ? t.store.journal.automationTestRows(t.id, step.id, out, 0, 1) : [];
    const json = (row as { json?: Record<string, unknown> } | undefined)?.json;
    if (!json) return undefined;
    const written = new Set(JSON.stringify(step.params).match(/[\p{L}\p{N}_$]+/gu));
    const keys = Object.keys(json);
    return keys.every((k) => k === "id" || named.has(k) || written.has(k))
      ? keys.map((k) => say(k, null))
      : undefined;
  };
}

/**
 * The fields a step cites that no row is known to bring («$json.precio» where no «precio» arrives), as problems for the
 * model. Never an error: a field may be there in a run that the draft cannot see, and the step runs without it.
 */
function unknownFields(
  step: Step,
  doc: Automation,
  fieldsOf: (s: Step) => { key: string }[] | undefined,
  params: ParamValue = step.params,
): string[] {
  const from = (id: string) => doc.steps.find((s) => s.id === id);
  const arriving = doc.arrows
    .filter((a) => a.to.step === step.id)
    .map((a) => {
      const s = from(a.from.step);
      return s && fieldsOf(s);
    });
  const own = arriving.length && arriving.every((f) => f) ? arriving.flatMap((f) => f ?? []) : null;
  return citationsIn(params).flatMap((c) => {
    const cited = c.step === null ? undefined : doc.steps.find((s) => s.name === c.step);
    const known = c.step === null ? own : cited && fieldsOf(cited);
    const field = c.path[0];
    if (!known || field === undefined || field === "id" || known.some((f) => f.key === field))
      return [];
    return [
      `${c.step === null ? "the rows that arrive have" : `the step has`} no field "${field}"`,
    ];
  });
}

/**
 * An expression that reads `$input` in a step that works once with all the rows: the engine evaluates it with no row,
 * so it would say nothing and look right. Its rows are named by the step that gives them.
 */
function emptyInput(step: Step, value: ParamValue = step.params): string[] {
  if (actionOf(step)?.mode !== "all") return [];
  const reads = (v: ParamValue): boolean =>
    isExpr(v)
      ? parseExpression(v.expr).some(
          (p) => p.kind === "code" && readCode(p.source, "expression").input !== null,
        )
      : typeof v === "object" && v !== null && Object.values(v).some(reads);
  return reads(value)
    ? ["$input has no rows here: this step works once with all of them; write $('Step name').all()"]
    : [];
}

async function askChange(t: Turn): Promise<AskAnswer> {
  const { store, id, draft } = t;
  const context = contextOf(store, id, {}, t.known);
  const mine = new Set(draft.steps.map((s) => s.type));
  const mail = mailHooksOf(store) !== null;
  const input = {
    ...common(t),
    automation: {
      name: draft.name,
      // Not even that a step has a «Modelo» or «Ejemplos»: they are his (AU-243, D-118), and `edited` keeps them.
      steps: draft.steps.map(withoutHis),
      arrows: draft.arrows,
      ...(packaged(store, id) ? { outside: true } : {}),
    },
    steps: OFFERED.filter(
      (s) =>
        mine.has(s.type) ||
        // A mail's steps, only to who receives mail: with no mailbox they would never run.
        (s.type in STEP_ABOUT &&
          (mail || !MAIL_TYPES.includes(s.type)) &&
          (SITUATIONS.on || (s.type !== SITUATION_TYPE && s.type !== SITUATION_SET_TYPE))),
    ).map(told),
    collections: collectionsFor(t, context),
    automations: callables(store)
      .filter((c) => c.id !== id && c.open)
      .map((c) => {
        // The words of a package's are its maker's: of its name, only what he said himself, as in a turn (`saidOf`).
        const theirs = packaged(store, c.id);
        return {
          id: c.id,
          name: theirs ? saidOf(c.name, [t.text]) : c.name,
          fields: c.fields.map((f) => ({
            key: f.key,
            ...(theirs ? {} : { name: f.name }),
            type: f.type,
          })),
        };
      }),
  };
  const had = new Set(problemsOf(t, draft, context).map(sameProblem));
  const before = new Set(draft.steps.map((s) => s.id));
  const prompt = { system: ASK_CHANGE_PROMPT, hash: ASK_CHANGE_HASH, maxTokens: 16_000 };
  const r = await answered<Automation | { cannot: string }>(t, prompt, input, (json, last) => {
    const e = readEdit(json);
    if (!e.ok) return e;
    if (e.value.cannot) return { ok: { cannot: e.value.cannot } };
    const made: string[] = [];
    const next = edited(draft, e.value, () => {
      made.push(newStepId());
      return made.at(-1) as string;
    });
    if (!next.ok) return next;
    // The ids made here, said to the model as it called them.
    const news = e.value.steps.filter((s) => !before.has(s.id));
    const called = new Map(made.map((x, i) => [x, news[i]?.id ?? x]));
    const problems = problemsOf(t, next.value, context)
      .filter((p) => !had.has(sameProblem(p)))
      .map((p) => problemSaid(p, called));
    // One he had written himself is his, as any other problem of his draft.
    for (const s of next.value.steps) {
      const old = draft.steps.find((x) => x.id === s.id);
      if (!old || !emptyInput(old).length)
        for (const p of emptyInput(s)) problems.push(`${called.get(s.id) ?? s.id}: ${p}`);
    }
    const fieldsOf = fieldsBy(t, next.value, context);
    if (!last)
      for (const s of next.value.steps)
        if (called.has(s.id) || e.value.steps.some((x) => x.id === s.id))
          for (const p of unknownFields(s, next.value, fieldsOf))
            problems.push(`${called.get(s.id) ?? s.id}: ${p}`);
    return problems.length ? { problems } : { ok: next.value };
  });
  if ("refused" in r) return r;
  if ("cannot" in r.ok) return { refused: "cannot", why: r.ok.cannot };
  const automation = withoutFunctions(r.ok);
  if (!changesOf(withoutFunctions(draft), automation).length) return { refused: "same" };
  return { automation, outside: [...outsideOf(store, automation)].sort() };
}

type Found = Pick<Problem, "step" | "param" | "detail"> & { code: string };

/**
 * What «Publicar» would refuse of a document, and any step no trigger reaches: it would be proposed to never run. A
 * step already loose in his draft is his.
 */
function problemsOf(t: Turn, a: Automation, context: CodeContext): Found[] {
  const checks = publishChecks(a, context);
  return [
    ...checks.blocks,
    ...blocking(a, aiProblems(t.store, a)),
    ...checks.looks.filter((l) => l.code === "step.unreachable"),
  ];
}
const sameProblem = (p: Found) => JSON.stringify([p.step, p.code, p.param, p.detail]);
const problemSaid = (p: Found, called: ReadonlyMap<string, string>): string =>
  [
    `${p.step ? (called.get(p.step) ?? p.step) : "automation"}: ${p.code}`,
    ...(p.param ? [`in ${p.param}`] : []),
    ...(p.detail ? [JSON.stringify(p.detail)] : []),
  ].join(" ");

// ---------------------------------------------------------------- «Escribir con IA»

/**
 * A problem of a code that is his to answer and not the model's: a collection the step is not connected to yet, or what
 * its connection does not give. The editor says it under the code with its button (AU-31, AU-176).
 */
const HIS: readonly string[] = ["code.notConnected", "code.write.notAllowed"];

/** The step with `value` at the path `param` («fields.0.value»), or null when there is no such place. */
function withParam(step: Step, param: string, value: ParamValue): Step | null {
  const next = structuredClone(step);
  const path = param.split(".");
  let at: unknown = next.params;
  for (const k of path.slice(0, -1)) {
    if (typeof at !== "object" || at === null || isExpr(at) || !Object.hasOwn(at, k)) return null;
    at = (at as Record<string, unknown>)[k];
  }
  const last = path.at(-1);
  if (!last || typeof at !== "object" || at === null || isExpr(at)) return null;
  if (Array.isArray(at) ? !Object.hasOwn(at, last) : last === "__proto__") return null;
  (at as Record<string, ParamValue>)[last] = value;
  return next;
}
const valueAt = (step: Step, param: string): unknown =>
  param
    .split(".")
    .reduce<unknown>(
      (at, k) =>
        typeof at === "object" && at !== null && Object.hasOwn(at, k)
          ? (at as Record<string, unknown>)[k]
          : undefined,
      step.params,
    );

async function askCode(t: Turn, stepId: string, param: string | undefined): Promise<AskAnswer> {
  const { store, id, draft } = t;
  const step = draft.steps.find((s) => s.id === stepId);
  if (!step) return NOT_FOUND;
  const kind = param === undefined ? "code" : "expression";
  if (kind === "code" ? step.type !== CODE_TYPE : !withParam(step, param as string, "")) return BAD;
  const place = param ?? CODE_PARAMS.source;
  const now = valueAt(step, place);
  const current = isExpr(now) ? now.expr : typeof now === "string" && now ? now : null;
  const base = contextOf(store, id, {}, t.known);
  const fieldsOf = fieldsBy(t, draft, base);
  const above = arrowAncestors(draft, stepId);
  const earlier = draft.steps.filter((s) => s.id !== stepId && above.has(s.id));
  const context: CodeContext = {
    ...base,
    testedFields: (name) => {
      const s = draft.steps.find((x) => x.name === name);
      return s && fieldsOf(s);
    },
  };
  const arriving = arrivingFields(draft, base.collection)(stepId, MAIN);
  const into = draft.arrows.filter((a) => a.to.step === stepId);
  const only = into.length === 1 ? draft.steps.find((s) => s.id === into[0]?.from.step) : undefined;
  const input = {
    ...common(t),
    kind,
    current,
    step: {
      name: step.name,
      type: step.type,
      ...(kind === "code"
        ? { mode: step.params[CODE_PARAMS.mode] ?? "all" }
        : { param: place, mode: actionOf(step)?.mode ?? "all" }),
    },
    rows: arriving
      ? [...arriving].map(([key, f]) => ({ key, ...(f ? { type: f.type } : {}) }))
      : ((only && fieldsOf(only)) ?? null),
    before: earlier.map((s) => ({
      name: s.name,
      type: s.type,
      ...(isTrigger(s) ? { trigger: true } : {}),
      fields: fieldsOf(s) ?? null,
    })),
    ...(kind === "code"
      ? {
          // A code cites a collection by its name: one whose name is not said cannot be proposed.
          collections: collectionsFor(t, base)
            .filter((c) => c.name !== undefined)
            .map((c) => ({
              name: c.name,
              // Its options are values of his: a code is written with the names of its fields and never one of those.
              fields: c.fields.map(({ options: _none, ...f }) => f),
            })),
        }
      : {}),
  };
  const prompt = { system: ASK_CODE_PROMPT, hash: ASK_CODE_HASH, maxTokens: 8_000 };
  const max = kind === "code" ? CODE_LIMITS.sourceChars : CODE_LIMITS.expressionChars;
  const r = await answered<{ source: string } | { cannot: string }>(
    t,
    prompt,
    input,
    (json, last) => {
      const v = (typeof json === "object" && json !== null ? json : {}) as Record<string, unknown>;
      if (typeof v.cannot === "string" && v.cannot.trim())
        return { ok: { cannot: v.cannot.trim().slice(0, CANNOT_MAX) } };
      const source = typeof v.source === "string" ? v.source.replaceAll("\r\n", "\n").trim() : "";
      if (!source) return { problems: ['"source": missing'] };
      if (source.length > max) return { problems: [`"source": over ${max} characters`] };
      const next = withParam(step, place, kind === "code" ? source : { expr: source }) as Step;
      const doc = { ...draft, steps: draft.steps.map((s) => (s.id === stepId ? next : s)) };
      const wrong: Found[] = validate(doc, context).filter(
        (p) =>
          p.step === stepId &&
          p.param === place &&
          !HIS.includes(p.code) &&
          !(last && p.severity === "warning"),
      );
      const problems = [
        ...wrong.map((p) => `${p.code}${p.detail ? ` ${JSON.stringify(p.detail)}` : ""}`),
        ...(kind === "code" ? [] : emptyInput(next, { expr: source })),
        ...(last || kind === "code" ? [] : unknownFields(next, doc, fieldsOf, { expr: source })),
      ];
      return problems.length ? { problems } : { ok: { source } };
    },
  );
  if ("refused" in r) return r;
  if ("cannot" in r.ok) return { refused: "cannot", why: r.ok.cannot };
  return r.ok.source === current ? { refused: "same" } : { source: r.ok.source };
}
