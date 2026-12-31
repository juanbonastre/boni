/**
 * The engine's `BoniPort` on the server (docs/automatizaciones.md §5.9, AU-127, AU-223, AU-230; phase F16 S1): how a
 * Boni step of an automation reaches today's code. Each unit is one plan of one step `a` that this code makes — a
 * `call` of the tool the step names, or a `read` of its reader — run by the account's agent in the
 * background (`Agent.boniCall`): every act goes through `decide` with the background origin (P7: what it creates is
 * proposed, no automation is started from it), outside content keeps its labels (P4), and «Probar» runs it dry (A-19,
 * D-43). Its answer is the step's value as the tool or the reader labelled it; the engine joins that label with
 * everything the call was given (AU-230), so it can only go down.
 *
 * Which of Boni's automations a run is comes from where the automation is stored and who made it (`boniOf`: one of
 * `BONI_STORED`'s ids, made by `BONI_AUTHOR`), never from the document: a person's automation is never one of Boni's,
 * whatever its id or its steps say.
 */
import {
  type Agent,
  BAD_ANSWER,
  codeLabel,
  deepLabel,
  type Json,
  leaf,
  type ModelProvider,
  NOT_LET,
  plain,
  READERS,
  REPLY_LIMITS,
  type Val,
} from "@boni/agent";
import type {
  Automation,
  BoniAnswer,
  BoniAutomation,
  BoniCall,
  BoniPort,
  NOT_PREPARED,
  PreparedReply,
  StepError,
  StepFailureCode,
} from "@boni/automations";
import {
  BONI_PARAMS,
  BONI_TRIGGER_OWNER,
  BONI_TRIGGERS,
  boniPiece,
  Denied,
  MAIL_REPLY_FIELD,
  MAIL_REPLY_TYPE,
  NOT_PERMITTED,
  StepFault,
} from "@boni/automations";
import { type Label, label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { BUDGET_FLOW, FETCH_FLOW, MAIL_FLOW, REVIEW_FLOW } from "../boniIds.ts";
import { modelsOf } from "./ai.ts";
import { knownSender, type MailHooks, runMailPiece } from "./mailPieces.ts";

export interface BoniWiring {
  /** Whether a store is an account's, whose agent can run Boni's code: asked without making the agent. */
  reaches(store: UserStore): boolean;
  /** The account's agent of that store, made at the first call of a Boni step. */
  agentOf(store: UserStore): Agent;
  /**
   * The row Boni's code would give the trigger of one of its automations now, for «Probar» (F16 S2c): «El gasto
   * llega al aviso»'s, the month's spending and the budget, as the flow's «Probar» bound them (models.ts). Null when
   * the code gives none.
   */
  triggerRow?(store: UserStore, automation: BoniAutomation): BoniRow | null;
  /**
   * The mail's code for «Leer correo»'s pieces (mail.ts `Mails.hooksFor`): null without a mailbox. Absent, the pieces
   * do not run (`no-mailbox`) and nobody is «known».
   */
  mail?(store: UserStore): MailHooks | null;
  /**
   * The row «Llega un correo» gives for «Probar» (AU-249): the mail `id` names, else the latest kept; its values the
   * mail's id and subject, its label the stored mail's, from outside. Null without a mailbox or a mail.
   */
  mailRow?(store: UserStore, id: string | null): BoniRow | null;
}

/** A trigger's row as Boni's code makes it: its values, and its label, the code's (never a hand's). */
export interface BoniRow {
  json: Record<string, Json>;
  label: Label;
}

let wired: BoniWiring | null = null;
/** Set once at the server's start (main.ts): the host's agents. Tests set their own. */
export function wireBoni(w: BoniWiring | null): void {
  wired = w;
}

/** Boni's own automations by the id they are stored under (../boniIds.ts, AU-221). */
export const BONI_STORED: Readonly<Record<string, BoniAutomation>> = {
  [FETCH_FLOW]: "fetchMail",
  [MAIL_FLOW]: "readMail",
  [REVIEW_FLOW]: "reviewGuide",
  [BUDGET_FLOW]: "budgetNotice",
};

/** Who made Boni's automations: the author of their flows' versions of before (`by: "preset"`, AU-221). */
export const BONI_AUTHOR = "preset";

/**
 * Whether an automation made by `by` is Boni's own (AU-221): his flows' versions of before (`preset`) and Boni's
 * others (`boni`). A model neither sees their documents (their rules quote his mail) nor proposes changes to them.
 */
export const boniOwn = (by: string): boolean => by === BONI_AUTHOR || by === "boni";

/** Which of Boni's automations `id` is in `store`: one stored under its id and made by Boni, else undefined. */
export function boniOf(store: UserStore, id: string): BoniAutomation | undefined {
  const automation = BONI_STORED[id];
  if (!automation) return undefined;
  return store.journal.automation(id)?.by === BONI_AUTHOR ? automation : undefined;
}

/** Whether Boni's automation `id` is on: its switch (AU-194), as the flow's was. */
export function boniEnabled(store: UserStore, id: string): boolean {
  const row = store.journal.automation(id);
  return !!row && !row.deleted && row.by === BONI_AUTHOR && row.enabled;
}

/**
 * What «Probar» gives the trigger `type` of automation `id` when the screen gives nothing (F16 S2c): the row Boni's
 * code would give it now: «Llega un correo» in any automation, the others only in theirs; else null.
 */
export function boniTestRow(
  store: UserStore,
  id: string,
  type: string | undefined,
  fields: Record<string, unknown> = {},
): BoniRow | null {
  // «Llega un correo», in «Leer correo» or in any other automation (AU-220, AU-249: the same row in all): the mail
  // «Probar con…» chose by its id, else the latest (as the flow's «Probar»).
  if (type === BONI_TRIGGERS.mail) {
    const w = wired;
    if (!w?.reaches(store)) return null;
    return w.mailRow?.(store, typeof fields.id === "string" ? fields.id : null) ?? null;
  }
  const automation = boniOf(store, id);
  if (!automation || !type || BONI_TRIGGER_OWNER[type] !== automation) return null;
  const w = wired;
  if (!w?.reaches(store)) return null;
  return w.triggerRow?.(store, automation) ?? null;
}

/** The fixed codes a Boni unit fails with: what the agent stopped on, never a text of outside. */
export class BoniFault extends StepFault {
  readonly code: string;
  /** `why`: what of a model's answer could not be used, its codes joined by commas (packages/agent `LEFT_WHY`). */
  constructor(code: string, why?: string) {
    // A bad answer always says why, if only that it was none: without it, a check of before judged it (mailAgain.ts).
    const said = why ?? (code === BAD_ANSWER ? "answer" : undefined);
    super(`boni: ${code}`, { code: "other", ...(said ? { detail: { why: said } } : {}) });
    this.code = code;
  }
}

/**
 * Why a step failed, as a code for a model (the MCP's `automations_runs` and `automations_test`, task 189): an AI
 * step's (`ai.*`), a «Preguntar»'s or an «Avisar»'s (`ask.waiting`…), the code of one of Boni's pieces («Lectora»:
 * `no-model`, `budget`, `model-404`…, which the engine keeps only in its message, `boni: <code>`), else the step's
 * failure or the policy's rule. A code only: a message that is not one of Boni's is never read.
 */
export function stepErrorCode(e: StepError): string {
  if (e.ai?.code) return e.ai.code;
  if (e.people?.code) return e.people.code;
  if (e.web?.code) return e.web.code;
  const boni = /^boni: ([a-z0-9.-]{1,40})$/.exec(e.message)?.[1];
  if (boni && (e.failure?.code ?? "other") === "other") return `boni.${boni}`;
  return e.failure?.code ?? e.rule ?? "other";
}

/**
 * Why a step's model call was not answered, when that is why it failed (task 189): an AI step's `ai.refused` reason or
 * a Boni piece's code (`model-bad-key-account`, `model-no-credit-server`, `budget`, `no-key`…), for a page chat's turn
 * to say it (`run-failed:<code>`). A fixed code only, never a message; null for any other failure.
 */
export function refusalCode(e: StepError | undefined): string | null {
  if (!e) return null;
  const why =
    e.ai?.code === "ai.refused"
      ? e.ai.detail?.why
      : !e.ai && (e.failure?.code ?? "other") === "other"
        ? /^boni: ([a-z0-9.-]{1,40})$/.exec(e.message)?.[1]
        : undefined;
  return typeof why === "string" &&
    /^(?:model-[a-z0-9-]{1,34}|budget|daily-cap|no-model|no-key|timeout)$/.test(why)
    ? why
    : null;
}

/** The mail's code of a store, for «Leer correo»'s pieces and the «Rellenadora»'s fields; null without it. */
export function mailHooksOf(store: UserStore): MailHooks | null {
  const w = wired;
  return w?.reaches(store) ? (w.mail?.(store) ?? null) : null;
}

/** What «Preparar respuesta» is stopped by that is no failure: there is nobody to answer, or an answer already waits. */
const UNPREPARED: Readonly<Record<string, (typeof NOT_PREPARED)[number]>> = {
  "tool-reply-no-sender": "no-sender",
  "tool-reply-no-reply": "no-reply",
  "tool-reply-waits": "waits",
};
/** What it fails by, in the words the screen has for it; any other code is a model's, said as every model's is. */
const REPLY_FAULTS: Readonly<Record<string, StepFailureCode>> = {
  "tool-reply-off": "mailReply.off",
  "tool-reply-day": "mailReply.day",
  "tool-reply-closed": "mailReply.closed",
  "R3-kept-from-models": "mailReply.closed",
  "P36-kept-from-models": "mailReply.closed",
};

/**
 * One «Preparar respuesta» (docs/internet.md IN-25, D-157): the mail is the one that started the run, which the server
 * gave its trigger, never the row that reached the step; the words are the ones fixed in the step of the
 * document that runs. The row passes on with the answer's text.
 */
async function prepareReply(
  store: UserStore,
  agent: Agent,
  call: BoniCall,
  o: { doc: Automation | undefined; as: readonly string[]; whole: boolean; may(): boolean },
): Promise<BoniAnswer> {
  const step = o.doc?.steps.find((s) => s.id === call.step && s.type === MAIL_REPLY_TYPE);
  const words = step?.params[BONI_PARAMS.say];
  const say = call.values[BONI_PARAMS.say];
  const row = call.row;
  const mail = call.begun?.id;
  // The words that run are the document's, letter by letter: what the engine resolved says only whose they are.
  if (!step || !say || !row || typeof words !== "string" || say.value !== words)
    throw new BoniFault("reply-step");
  if (typeof mail !== "string" || !store.get(mail))
    throw new StepFault("the mail is gone", { code: "row.missing" });
  const passed = (text: string | null, label: Label, prepared: PreparedReply): BoniAnswer => ({
    rows: [{ json: { ...row.json, [MAIL_REPLY_FIELD]: text } }],
    label,
    prepared,
  });
  const own = codeLabel("mail");
  // A test a model asked for is told that it would, and writes nothing: no model's words go to another.
  if (o.whole) return passed(null, own, { to: "", left: false });
  const r = await agent.prepareFromRun({
    mail: leaf(mail, own),
    say: leaf(words, say.label),
    control: call.control ?? null,
    by: { id: call.automation, name: o.doc?.name ?? "" },
    as: o.as,
    test: call.test,
    may: o.may,
  });
  if ("card" in r) {
    const { text, to } = r.card;
    return passed(text, r.label, {
      to: to.address,
      left: !call.test,
      ...(call.test ? { text } : {}),
    });
  }
  const why = UNPREPARED[r.error];
  if (why) return passed(null, own, { why });
  if (r.error === `tool-${NOT_LET}`) throw new Denied(NOT_PERMITTED, "the owner does not let it");
  const code = REPLY_FAULTS[r.error];
  if (code)
    throw new StepFault(`no answer was prepared: ${r.error}`, {
      code,
      ...(code === "mailReply.day" ? { detail: { max: REPLY_LIMITS.preparedPerDay } } : {}),
    });
  throw new BoniFault(r.error === "P13-month-budget" ? "budget" : r.error);
}

/**
 * The port of one run of automation `id` in `store`, or null when no agent is wired (Boni steps then do not validate).
 * `doc`: the version that runs, as stored (or the draft of a «Probar»). In «Leer correo», its pieces run the mail's
 * code over the row (`mailPieces.ts`, AU-249) and `known` answers «Solo conocidos» from his own decisions (AU-250);
 * every other Boni step runs as a plan of one step, as before. `whole`: a test for a model (`Hand.whole`). `as`: the actors it is for (DT-21).
 */
export function boniPortFor(
  store: UserStore,
  id: string,
  doc?: Automation,
  whole = false,
  as: readonly string[] = [],
  /** Whether one more model call may be made for the mail that started the run (AU-253); a test has no such cap. */
  may: () => boolean = () => true,
): BoniPort | null {
  const w = wired;
  if (!w?.reaches(store)) return null;
  const automation = boniOf(store, id);
  const mail = automation === "readMail";
  return {
    ...(automation ? { automation } : {}),
    run: async (call) =>
      call.type === MAIL_REPLY_TYPE
        ? prepareReply(store, w.agentOf(store), call, { doc, as, whole, may })
        : ((mail ? await runMailPiece(store, mailHooksOf(store), call, doc) : null) ??
          runUnit(w.agentOf(store), withReviewed(store, call), whole, as, reviewerOf(store, call))),
    ...(mail
      ? {
          known: async (row, collection) => knownSender(store, mailHooksOf(store), row, collection),
        }
      : {}),
  };
}

/**
 * The text of the step a review is reviewing now (AU-211, part 2b), by store: set by the review's code for the length
 * of its run, read by the «Revisora»'s unit. Never part of the automation: no version of his can bind another text.
 */
const reviewed = new WeakMap<UserStore, string>();
/**
 * The reviewed text as the «Revisora» gets it: his words, from the step's own panel, labelled as his reading guide is
 * (the agent's R1 lets only that, and the options, sit beside outside text: what that step's model already reads).
 */
export const REVIEWED_TEXT = label("user", "personal", [{ kind: "guide", id: "instructions" }]);

/** Sets (or, with null, clears) the text the review under way in `store` may rewrite. */
export function setReviewedText(store: UserStore, text: string | null): void {
  if (text === null) reviewed.delete(store);
  else reviewed.set(store, text);
}

/** The «Revisora»'s call with the reviewed text bound by code, as `instructions`; any other call as it came. */
function withReviewed(store: UserStore, call: BoniCall): BoniCall {
  const text = call.type === "boni.guideReviewer" ? reviewed.get(store) : undefined;
  if (text === undefined) return call;
  const args = { ...call.args };
  args.instructions = { value: text, label: REVIEWED_TEXT, derived: false };
  return { ...call, args };
}

/** What a Boni step validates with, for publishing (`contextOf`): the same as its runs. */
export function boniContextFor(
  store: UserStore,
  id: string,
): { boni: { automation?: BoniAutomation } } | Record<string, never> {
  if (!wired?.reaches(store)) return {};
  const automation = boniOf(store, id);
  return { boni: automation ? { automation } : {} };
}

/** A cell of the engine as a value of the agent, with its label. */
function valOf(c: BoniCall["args"][string]): Val {
  return leaf(c.value as Json, c.label, c.derived);
}

/**
 * The plan of one unit: arguments bound as `$x0`, `$x1`… in the order of their keys (only code binds, and a key of
 * the document never becomes a name of the plan). A reader reads `values.input`; its other values are its parameters.
 * A piece gives back what its call of before had (convert.ts `piece`): a reader's input among its arguments is what
 * it reads («Revisora»), and a tool's parameters fixed in the step are its arguments again («Medir repitiendo»'s
 * «cuántos casos repite», AU-211).
 */
export function unitPlan(call: BoniCall): { plan: unknown; bind: Record<string, Val> } {
  const bind: Record<string, Val> = {};
  const refs: Record<string, { ref: string }> = {};
  const reader = (READERS as readonly string[]).includes(call.name);
  const given: Record<string, BoniCall["args"][string]> = {};
  for (const [k, v] of Object.entries(call.args))
    if (!(reader && k === BONI_PARAMS.input)) given[k] = v;
  const input = reader
    ? (call.values[BONI_PARAMS.input] ?? call.args[BONI_PARAMS.input])
    : undefined;
  if (!reader)
    for (const k of boniPiece(call.type)?.params ?? []) {
      const v = call.values[k];
      if (v && given[k] === undefined) given[k] = v;
    }
  Object.keys(given)
    .sort()
    .forEach((k, i) => {
      const n = `x${i}`;
      bind[n] = valOf(given[k] as BoniCall["args"][string]);
      refs[k] = { ref: `$${n}` };
    });
  if (reader) {
    bind.input = input ? valOf(input) : leaf(null, codeLabel("boni"));
    return {
      plan: {
        version: 1,
        steps: [{ id: "a", op: "read", reader: call.name, input: { ref: "$input" }, params: refs }],
      },
      bind,
    };
  }
  const why = call.values[BONI_PARAMS.why];
  if (why) bind.why = valOf(why);
  return {
    plan: {
      version: 1,
      steps: [
        {
          id: "a",
          op: "call",
          tool: call.name,
          args: refs,
          ...(why ? { why: { ref: "$why" } } : {}),
        },
      ],
    },
    bind,
  };
}

/**
 * The model the «Revisora» has in its step (AU-245), as any step's «Modelo»: undefined, the account's. One that cannot be
 * used now (no key, not in the list) fails the step with its reason; only a provider that refuses the account has
 * another answer in its place, as in every call (A-54).
 */
function reviewerOf(store: UserStore, call: BoniCall): ModelProvider | undefined {
  const model = call.type === "boni.guideReviewer" ? call.values[BONI_PARAMS.model]?.value : "";
  if (typeof model !== "string" || !model) return undefined;
  const m = modelsOf(store);
  const p = m?.models.stepProvider(m.account, "reading", model) ?? { refused: "no-model" };
  if ("refused" in p) throw new BoniFault(p.refused);
  return p.provider;
}

async function runUnit(
  agent: Agent,
  call: BoniCall,
  whole: boolean,
  as: readonly string[],
  reviewer?: ModelProvider,
): Promise<BoniAnswer> {
  const { plan, bind } = unitPlan(call);
  const r = await agent.boniCall(plan, bind, call.test, whole, as, reviewer);
  if (r.error === `tool-${NOT_LET}`) throw new Denied(NOT_PERMITTED, "the owner does not let it");
  if (r.status !== "done") throw new BoniFault(r.error ?? r.status);
  // «Probar»: what it would do, by decision and tool (never its arguments, which may hold outside text).
  if (call.test && !r.value)
    return {
      value: { would: r.would.map((w) => ({ decision: w.decision, tool: w.tool })) },
      label: codeLabel("boni"),
    };
  if (!r.value) return { value: { proposals: r.proposals }, label: codeLabel("boni") };
  return {
    value: plain(r.value) as Extract<BoniAnswer, { value: unknown }>["value"],
    label: deepLabel(r.value),
  };
}
