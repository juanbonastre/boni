/**
 * The engine's `AiPort` on the server (docs/automatizaciones.md §5.6, §7; AU-57, AU-199, AU-206; phase F15 S1): how an
 * automation's AI step calls a model. One port per run (or per «Probar»), made over the account's «Modelos»:
 *
 * - **Which model.** The step's «Modelo» is the id of a choice it kept, or null for «El de la cuenta»
 *   (`AccountModels.stepProvider`): the four readers spend the use «Lector» (`reader`), an «Agente» the use «Agente»
 *   (`planner`). When its provider refuses the account, another model he admitted answers that call (A-54, standby.ts:
 *   the provider that «Modelos» gives does it), and the reply says which and why. A model whose key is gone, or that is no model, is refused with a key (`no-key`, `no-model`) and the
 *   step fails saying so through its «Si falla» (`ai.refused`).
 * - **The month's budget.** Asked before every call, a retry and every round of an «Agente» included, for a run of
 *   any origin (PR 490, choice 7); a «Probar» asks it too (`dry`, so it starts no notice) and spends from it (AU-199).
 *   Over it, the call is not made and is refused `budget`.
 * - **Each call.** One request through the provider with a timeout (`AI_TIMEOUTS`); it is never retried here: a call
 *   that timed out may have been charged, and asking again would pay twice. The engine asks again for an answer that
 *   did not fit its shape (AU-59, AU-198), and, only when the step's «Reintentar si el modelo falla» says so (decision
 *   28 of docs/automatizaciones.md §10; born at none), after a refusal this port marks `transient`: our timeout, or the
 *   provider's own timeout, overload or 5xx (`isTransient`). Each such call is counted first (AU-206). Every call that
 *   came back is kept in the journal with its usage, so the month's spending counts it; one that failed after the
 *   provider charged it (a provider error that carries `usage`) is kept too, with only its error code as response. What
 *   the provider said on an error never goes on: the step gets a fixed key.
 * - **What a model receives.** A reader: its prompt and schema of packages/agent, the texts between markers and what
 *   the owner set in the step; nothing else of the run (`docs/nucleo.md` §7.4). An «Agente»: its prompt (`agentPrompt`) and the
 *   round's request as packages/agent's `runRounds` builds it (AU-197); its plan is checked by the code, and every
 *   call it makes goes through the engine's gate and the server's policy (P29, policy.ts).
 *
 * Nothing in this module decides what a step may do: it only calls models. No test calls a real one: they give
 * «Modelos» a scripted provider (`ModelsOptions.makeProvider`).
 */

import { createHash } from "node:crypto";
import {
  type AgentRequest,
  type AgentCall as AgentRoundsCall,
  agentPrompt,
  checkAnswers,
  classifySchema,
  countOf,
  type DecisionQuestion,
  delimit,
  extractSchema,
  fieldsForReader,
  fillSchema,
  type Instead,
  type Json,
  LINK_FIX,
  labelEachSchema,
  type ModelProvider,
  type ModelRequest,
  modulesOf,
  PROSE_READERS,
  planSchema,
  READER_PROMPTS,
  READER_SCHEMAS,
  readFix,
  readMessagePiecePrompt,
  readMessageSchema,
  roundArgNames,
  runRounds,
  type StoodIn,
  shortenText,
  stoodIn,
  summarizeEachSchema,
  weekdayOf,
  withDays,
} from "@boni/agent";
import type {
  AgentCall,
  AgentReply,
  AiPort,
  PieceCall,
  ReaderCall,
  ReaderReply,
} from "@boni/automations";
import type { ModelKind } from "@boni/entities/shared";
import type { UserStore } from "@boni/store";
import type { AccountModels, KeySource } from "../models.ts";
import { mailHooksOf } from "./boni.ts";
import { fillOf } from "./mailPieces.ts";

/** How long one call may take before it is given up (ms): a reader's batch, and one round of an «Agente». */
export const AI_TIMEOUTS = { reader: 60_000, planner: 180_000 } as const;

/** What the port needs of «Modelos». */
export type AiModels = Pick<AccountModels, "stepProvider" | "overBudget">;

export interface AiFor {
  models: AiModels;
  account: number;
  store: UserStore;
  /** What the journal keeps the calls under: the run's id, or the test's. */
  run: string;
  /** «Probar»: the budget is asked `dry` (it starts no notice); the calls are made and spend all the same (AU-199). */
  test: boolean;
  now?: () => number;
  /** Tests only: shorter timeouts. */
  timeouts?: Partial<Record<keyof typeof AI_TIMEOUTS, number>>;
  /**
   * The day's cap of a run that started with a mail (AU-253, `mailCap.ts`): asked before every call, and it counts
   * the call it allows; false, and the call is not made (`daily-cap`).
   */
  cap?: () => boolean;
}

type Called =
  | { json: unknown; model: string; instead?: Instead }
  | { refused: string; transient?: true; by?: StoodIn };

/**
 * A refusal the step's «Reintentar si el modelo falla» may retry (decision 28 of §10): the call timed out, or the
 * provider was down for a moment (its timeout, overload or a 5xx). Never a limit (429), a key, a budget, the policy or
 * a network fault on our side: those would only fail again or pay again.
 */
export const isTransient = (key: string): boolean =>
  key === "timeout" ||
  key === "model-timeout" ||
  key === "model-overloaded" ||
  key === "model-server-error" ||
  /^model-http-5\d\d(-|$)/.test(key);

/**
 * A refusal about the key a call went with (task 189): the provider rejected it (`bad-key`: OpenRouter's 401,
 * Anthropic's 401), or its account has no credit or reached its spend limit. The step's code then says whose key it
 * was, `-account` (the account's own, «Modelos») or `-server` (the server's environment): the two need different
 * hands, and the code alone could not tell them apart (a «Lectora» stopped on `model-http-401` for days).
 */
const KEY_REFUSALS = new Set(["model-bad-key", "model-no-credit", "model-spend-limit"]);
export const whoseKey = (refused: string, key: KeySource | undefined): string =>
  key && KEY_REFUSALS.has(refused) ? `${refused}-${key}` : refused;

const hashOf = (s: string) => createHash("sha256").update(s).digest("hex");
const PROMPT_HASHES = new Map<string, string>();
/** A prompt's hash, for the journal: made once for each of the few there are. */
const promptHash = (system: string) => {
  const had = PROMPT_HASHES.get(system);
  if (had) return had;
  const hash = hashOf(system);
  PROMPT_HASHES.set(system, hash);
  return hash;
};

/** A provider's error as a fixed key: what it said never goes on. */
function errorKey(e: unknown, timedOut: boolean): string {
  if (timedOut) return "timeout";
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[a-z0-9-]{1,30}$/.test(code)
    ? `model-${code}`
    : "model-failed";
}

/** A reader call as the request packages/agent's readers take (§7.4): prompt, schema, texts between markers. */
export function readerRequest(call: ReaderCall): ModelRequest {
  const kind = call.reader;
  const options = call.options ?? [];
  const schema =
    kind === "fill"
      ? extractSchema(call.fields ?? [])
      : kind === "classify"
        ? classifySchema(options, true)
        : kind === "label_each"
          ? labelEachSchema(options, true)
          : kind === "summarize_each"
            ? summarizeEachSchema(options)
            : READER_SCHEMAS[kind];
  const list = kind === "label_each" || kind === "summarize_each";
  // The second call of AU-59 reads the same input shortened, between new markers: each text, never fewer of them (A-32),
  // as the step expects an answer for every one it sent (task 129: a list cut in half could never answer well).
  // A list was already shortened by the engine, by whole items.
  const prose = PROSE_READERS.has(kind);
  const dated = prose
    ? call.texts.map((t, i) => withToday(t, !!call.json?.includes(i), call))
    : call.texts;
  const texts = call.again
    ? dated.map((t, i) => (call.again?.short?.includes(i) ? t : shortenText(t)))
    : dated;
  const flat = list ? texts.map((t, i) => `[${i + 1}]\n${t}`).join("\n\n") : (texts[0] ?? "");
  const { marker, text } = delimit(flat);
  return {
    role: "reader",
    kind,
    system: READER_PROMPTS[kind],
    input: {
      marker,
      ...(prose ? { today: dayIn(call.now, call.zone) } : {}),
      content: text,
      ...(list ? { count: texts.length } : {}),
      ...(options.length ? { options } : {}),
      ...(call.fields ? { fields: call.fields } : {}),
      ...(call.instructions ? { instruction: call.instructions } : {}),
      ...(call.length ? { length: call.length } : {}),
      ...(call.again ? { shortened: true, refused: call.again.fault } : {}),
      ...(call.again?.fault === "link" ? { fix: LINK_FIX } : {}),
    },
    schema,
    maxTokens: 4000,
  };
}

/** The civil day of an instant in a zone, as YYYY-MM-DD. */
export const dayIn = (now: number, zone: string): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/** A text for a prose reader with each of its dates told from today, as the prompt says they come (task 362). */
function withToday(
  text: string,
  json: boolean,
  { now, zone }: Pick<ReaderCall, "now" | "zone">,
): string {
  let v: Json = text;
  try {
    if (json) v = JSON.parse(text) as Json;
  } catch {
    // Cut in the middle: as it came.
  }
  const said = withDays(v, dayIn(now, zone), zone);
  return typeof said === "string" ? said : JSON.stringify(said);
}

/** What the «Decisora» asks the decision model, in each order of its options. */
const DECIDE_INSTRUCTIONS =
  "Which collection does the item after «Elemento:» at the end of the text belong in?";

/**
 * A piece's call (AU-249, AU-255) as the request its model takes. Everything that came from a mail is between markers
 * no one can guess (`delimit`), and only the step's panel and the closed lists the code checked are outside them:
 *
 * - **«Lectora»** (`read_message`): the first text is the mail; the others are what that sender already has proposed
 *   (and an invitation's title), all from outside, in their own markers as «known» (`readMessagePiecePrompt`). Its
 *   prompt differs from the measured one only in that: it must be measured again by hand with the evaluation before
 *   it is deployed (docs/correo.md §4.5). «Ejemplos» go each between their own markers, as the guide's did. What he said
 *   of each website of his goes numbered, with no address (D-142), and only when he has told Boni of one.
 * - **«Decisora»** (`decide`): the decision model (Jev) gets the text between markers as its state and one choice
 *   among the options in the order given; the piece asks twice, in both orders.
 * - **«Rellenadora»** (`fill`): the chosen collection's fields as the code reads them from its definition
 *   (`fillOf`: its closed choices and checkboxes, as today; no relation), never a value of a row.
 *
 * Asked again because the code could not use something of its answer, a reader is told what by the code's words
 * (`readFix`), never by the answer's.
 *
 * Null when the call asks for nothing a model can answer (a fill with no field to fill).
 */
export function pieceRequest(call: PieceCall, store: UserStore): ModelRequest | null {
  // Asked again, it reads the same (task 345): half of what that sender has waiting would have it proposed twice.
  const [first = "", ...rest] = call.texts;
  const { marker, text } = delimit(first);
  const today = dayIn(call.now, call.zone);
  const fix = call.again && readFix(call.again.fault);
  const again = call.again ? { refused: call.again.fault, ...(fix ? { fix } : {}) } : {};
  if (call.reader === "read_message") {
    const mods = modulesOf(call.modules ?? []);
    const known = rest.length ? delimit(rest.join("\n")) : null;
    const sites = call.sites ?? [];
    const examples = (call.examples ?? []).map((e) => {
      const d = delimit(e.mail);
      // What the guide's example wanted, as the conversion wrote it (a list, as JSON), or his text as it is.
      let want: unknown = e.want;
      try {
        const w = JSON.parse(e.want) as unknown;
        if (Array.isArray(w)) want = w;
      } catch {
        // his own text
      }
      return { marker: d.marker, mail: d.text, want };
    });
    const guide =
      call.instructions || examples.length
        ? { instructions: call.instructions ?? "", examples }
        : null;
    return {
      role: "reader",
      kind: "read_message",
      system: readMessagePiecePrompt(mods, !!sites.length),
      input: {
        marker,
        today,
        weekday: weekdayOf(today),
        user_in: call.userIn ?? "group",
        ...(guide ? { guide } : {}),
        ...(sites.length ? { sites: sites.map((said, i) => ({ n: i + 1, said })) } : {}),
        content: text,
        ...(known ? { known: { marker: known.marker, content: known.text } } : {}),
        ...again,
      },
      schema: readMessageSchema(mods, sites.length),
      maxTokens: 4000,
    };
  }
  if (call.reader === "decide") {
    const criteria = Object.fromEntries(
      (call.options ?? []).map((o) => [
        o.key,
        o.description ? `${o.name}: ${o.description}`.slice(0, 300) : o.name,
      ]),
    );
    const questions: Record<string, DecisionQuestion> = {
      c: { type: "choice", instructions: DECIDE_INSTRUCTIONS, criteria },
    };
    return {
      role: "decider",
      system: "",
      input: { state: text, questions },
      schema: {},
      maxTokens: 0,
    };
  }
  const key = call.collection;
  const fields = key ? fillOf(store, key, mailHooksOf(store)?.target(key)?.fill) : [];
  if (!fields.length) return null;
  return {
    role: "reader",
    kind: "fill",
    system: READER_PROMPTS.fill,
    input: { marker, today, content: text, fields: fieldsForReader(fields), ...again },
    schema: fillSchema(fields),
    maxTokens: 4000,
  };
}

/**
 * What every call to a model of the account goes through, a run's and one from the editor (`askModel`): the month's budget,
 * which model, the timeout and the journal. `test` is only of a run: the editor's question is none, and its spending counts.
 */
function callerOf(o: Omit<AiFor, "test"> & Partial<Pick<AiFor, "test">>) {
  const now = o.now ?? Date.now;
  const timeout = (role: keyof typeof AI_TIMEOUTS) => o.timeouts?.[role] ?? AI_TIMEOUTS[role];
  const over = () => o.models.overBudget(o.account, { dry: o.test ?? false });
  /**
   * Each «Modelo» resolved once (AU-239): every row, round and retry of the run's steps that name it go with the
   * model it gave first, whatever the list does meanwhile. A failed call fails its step and no other model is tried,
   * but when the provider refuses the account (A-54): then that call goes, once, to another model he admitted.
   */
  const resolved = new Map<string, ReturnType<AiModels["stepProvider"]>>();
  const providerOf = (kind: ModelKind, value: string | null) => {
    const k = `${kind}|${value ?? ""}`;
    const had = resolved.get(k);
    if (had) return had;
    const p = o.models.stepProvider(o.account, kind, value);
    resolved.set(k, p);
    return p;
  };
  /** The model as «Lo que hizo» says it: with the tag it came by (AU-239). */
  const said = (model: string, tag: string | null) => (tag ? `${model} · ${tag}` : model);
  type Provided = { model: string; tag: string | null; key: KeySource };
  /** Which model answered, for the step's record: the step's own, or the one in its place and why (A-54). */
  const answered = (p: Provided, got: { model: string; instead?: Instead }) =>
    got.instead
      ? { model: got.model, instead: { of: said(p.model, p.tag), why: got.instead.why } }
      : { model: said(got.model, p.tag) };
  /** The same for a call that was not answered: whose key it was, and who failed. */
  const notAnswered = (p: Provided, got: { refused: string; transient?: true; by?: StoodIn }) => ({
    refused: whoseKey(got.refused, p.key),
    ...(got.by ? answered(p, got.by) : { model: said(p.model, p.tag) }),
    ...(got.transient ? { transient: true as const } : {}),
  });

  /**
   * One call, timed out, kept in the journal when it came back or was charged, under the model that made it. One given
   * up on is kept too, with no price: its provider had it and may charge it, and nobody will say how much (D-109).
   * Never retried here.
   */
  async function complete(
    { provider, model }: { provider: ModelProvider; model: string },
    req: ModelRequest,
    promptHash: string,
    ms = timeout(req.role === "planner" ? "planner" : "reader"),
  ): Promise<Called> {
    const signal = AbortSignal.timeout(ms);
    let res: Awaited<ReturnType<ModelProvider["complete"]>>;
    try {
      res = await provider.complete(req, { signal });
    } catch (e) {
      const why = errorKey(e, signal.aborted);
      const by = stoodIn(e);
      const paid = countOf(e, req, { provider: provider.id, model }, signal.aborted);
      if (paid)
        o.store.journal.modelCall({
          run: o.run,
          role: req.role,
          provider: paid.provider,
          model: paid.model,
          instead: paid.instead,
          promptHash,
          request: req,
          response: { error: why },
          usage: paid.usage,
          at: now(),
        });
      return {
        refused: why,
        ...(isTransient(why) ? { transient: true } : {}),
        ...(by ? { by } : {}),
      };
    }
    o.store.journal.modelCall({
      run: o.run,
      role: req.role,
      provider: res.by ?? provider.id,
      model: res.model,
      instead: res.instead ?? null,
      promptHash,
      request: req,
      response: res.json,
      usage: res.usage,
      at: now(),
    });
    return {
      json: res.json,
      model: res.model,
      ...(res.instead ? { instead: res.instead } : {}),
    };
  }

  return { over, providerOf, complete, answered, notAnswered };
}

/**
 * One question to the account's «Agente» model from the editor, outside any run (AU-141, AU-39): the budget asked first,
 * `ms` at most, kept in the journal and counted as any other call, and never retried here.
 */
export async function askModel(
  o: Omit<AiFor, "test" | "cap">,
  req: ModelRequest,
  promptHash: string,
  ms: number,
): Promise<{ json: unknown } | { refused: string }> {
  const { over, providerOf, complete, notAnswered } = callerOf(o);
  if (over()) return { refused: "budget" };
  const p = providerOf("agent", null);
  if ("refused" in p) return { refused: p.refused };
  const got = await complete(p, req, promptHash, ms);
  return "refused" in got ? { refused: notAnswered(p, got).refused } : { json: got.json };
}

/** The port of one run (or one «Probar») for `o.account`. */
export function serverAi(o: AiFor): AiPort {
  const { over, providerOf, complete, answered, notAnswered } = callerOf(o);
  return {
    async read(call: ReaderCall): Promise<ReaderReply> {
      if (over()) return { refused: "budget" };
      if (o.cap && !o.cap()) return { refused: "daily-cap" };
      const p = providerOf("reading", call.model);
      if ("refused" in p) return { refused: p.refused };
      const req = readerRequest(call);
      const got = await complete(p, req, promptHash(req.system));
      return "refused" in got ? notAnswered(p, got) : { answer: got.json, ...answered(p, got) };
    },
    /**
     * A piece's reader (AU-249, AU-255): the «Decisora» on the account's decision model («Modelos», the kind
     * `decision`; none there, the call is refused `no-model` and the piece doubts), the «Lectora» and the
     * «Rellenadora» on its reading one. Counted, kept and never retried here, as `read`.
     */
    async piece(call: PieceCall): Promise<ReaderReply> {
      if (over()) return { refused: "budget" };
      if (o.cap && !o.cap()) return { refused: "daily-cap" };
      const req = pieceRequest(call, o.store);
      if (!req) return { refused: "no-fields" };
      const p = providerOf(call.use === "decision" ? "decision" : "reading", call.model);
      if ("refused" in p) return { refused: p.refused };
      const hash = hashOf(req.role === "decider" ? JSON.stringify(req.input) : req.system);
      const got = await complete(p, req, hash);
      if ("refused" in got) return notAnswered(p, got);
      if (req.role === "decider") {
        // The decision model's answers checked again here: one choice among the options asked, and its confidence.
        const asked = (req.input as { questions: Record<string, DecisionQuestion> }).questions;
        const a = checkAnswers(got.json, asked)?.c;
        return a?.type === "choice"
          ? { answer: { choice: a.choice, confidence: a.confidence }, ...answered(p, got) }
          : { refused: "model-bad-answer", ...answered(p, got) };
      }
      return { answer: got.json, ...answered(p, got) };
    },
    async agent(call: AgentCall): Promise<AgentReply> {
      // `AgentCall` of packages/automations mirrors the rounds' one field by field (A-02: it imports nothing of
      // packages/agent).
      const rounds = call as unknown as AgentRoundsCall;
      const schema = planSchema(roundArgNames(rounds));
      const reply = await runRounds(rounds, async (request: AgentRequest) => {
        if (over()) return { refused: "budget" };
        if (o.cap && !o.cap()) return { refused: "daily-cap" };
        const p = providerOf("agent", request.model);
        if ("refused" in p) return { refused: p.refused };
        const system = agentPrompt(request);
        const got = await complete(
          p,
          {
            role: "planner",
            system,
            input: request,
            schema,
            structured: false,
            maxTokens: 16000,
          },
          promptHash(system),
        );
        return "refused" in got ? notAnswered(p, got) : { plan: got.json, ...answered(p, got) };
      });
      return reply as unknown as AgentReply;
    },
  };
}

// ---------------------------------------------------------------- the server's wiring

/**
 * How runs reach «Modelos»: main.ts sets it once, with the account a store is of. Without it (a server with no data
 * folder, a test that sets none) no run has a port, and the AI steps are `step.unknownType` as before F15.
 */
export interface AutomationModels {
  models: AiModels & Pick<AccountModels, "resolveModel" | "offered">;
  accountOf(store: UserStore): number | null;
  /** The clock the runs' model calls are kept with: the server's, which «Modelos» counts the month's spending by. */
  now?: () => number;
}
let wired: AutomationModels | null = null;

/** Sets (or, with null, clears) how runs reach «Modelos». */
export function wireAutomationModels(m: AutomationModels | null): void {
  wired = m;
}

/** The clock the model calls are kept with, when the server gave one. */
export const modelClock = (): { now?: () => number } => (wired?.now ? { now: wired.now } : {});

/** «Modelos» of the account `store` is of, when the server has them. */
export function modelsOf(
  store: UserStore,
): { models: AutomationModels["models"]; account: number } | null {
  const account = wired?.accountOf(store) ?? null;
  return wired && account !== null ? { models: wired.models, account } : null;
}

/** The port of one run or test over `store`, or none when the server has no «Modelos». */
export function aiFor(
  store: UserStore,
  run: string,
  test: boolean,
  cap?: () => boolean,
): AiPort | undefined {
  const m = modelsOf(store);
  const now = wired?.now;
  return m
    ? serverAi({ ...m, store, run, test, ...(cap ? { cap } : {}), ...(now ? { now } : {}) })
    : undefined;
}
