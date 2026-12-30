/**
 * What the editor of «Automatizaciones» asks the server, call by call (docs/automatizaciones.md §5.7, §5.8, §7): the
 * routes of apps/server/src/automations/routes.ts and the shapes of its service.ts, as the wire carries them. The
 * app cannot import the server, so the shapes are written twice: the desktop e2e (the real app on the real server)
 * and the server's own tests hold them together. Every path is under `api/agent/`, which the desktop's `paths.cjs`
 * and Android's `Net.kt` already allow, each query value escaped strictly (`queryValue`). C1 of F14b makes the calls of the list and the editor's header real, C2 the boxes'
 * places, E the test, its rows and the sample. P1 of F14d «Publicar», the versions and the switch, and «Ejecutar» over
 * the shapes S2 gives its route (`POST automations/:id/run`); P2 «Ejecuciones» (its list, a run, its rows), «Reintentar»,
 * «Deshacer lo que hizo» and «Fijar» (AU-99, AU-100, AU-18, AU-93).
 *
 * The catalogue and validation are not asked: the app imports `@boni/automations` and runs the same code the
 * server runs (the server validates again before it tests: it trusts nothing the app says).
 */
import type {
  Ability,
  AgentRecord,
  AiRecord,
  AskRecord,
  Automation,
  AutomationDiff,
  BatchRecord,
  CalledRecord,
  Cell,
  CodeFailure,
  ConsoleLine,
  ControlSetRecord,
  FunctionDoc,
  KeptNames,
  Look,
  NoticeRecord,
  PageOpenRecord,
  Problem,
  RunReply,
  StepError,
  StepFailure,
  StepState,
  WaitRecord,
  WebRecord,
  WebSite,
  WriteAction,
} from "@boni/automations";
import type { Label } from "@boni/entities";
import type { ShownContent } from "@boni/views";
import {
  type AgentApi,
  type AskedRow,
  type CellName,
  type CellUndo,
  cellNameOf,
  cellUndoOf,
  type OffReason,
  offOf,
  parseAskedRow,
  queryValue,
} from "../core/agent.ts";
import { ApiError, OfflineError } from "../core/api.ts";
import { forgetStarts, startOnce } from "../core/once.ts";
import { type PageButton, pageButtonOf } from "../core/pageLinks.ts";
import { type FunctionView, functionListOf } from "./functions.ts";

/** Where a step's box is on the canvas, in the canvas's own units (AU-05). */
export interface Place {
  step: string;
  x: number;
  y: number;
}

/** A step's last test: counts, never rows (those come by page, `rows`). */
export interface StepTest {
  state: StepState;
  /** When it was tested (epoch ms) and how long it took. */
  at: number;
  ms: number;
  /** Rows in by input and out by output. */
  in: Record<string, number>;
  out: Record<string, number>;
  retries: number;
  failed: number;
  /** How many rows it would write: a test writes none (AU-90). */
  wouldWrite: number;
  /** `error.failure` is the key the screen says, with the parameter at fault (AU-84); `message` is never shown. */
  error?: StepError;
  /** The step changed since (AU-92). */
  stale: boolean;
  /** «Consola» (AU-33): the code's own text, checked before it is painted (automations/code.ts `consoleOf`). */
  console?: { lines: ConsoleLine[]; dropped: number };
  /** What its JavaScript read through its connections (AU-101): which collection and how many rows, never the rows. */
  reads?: { collection: string; rows: number }[];
  /** «Haría esto» of a «Código» (AU-181): its values are the code's, painted as plain text (A-01). */
  would?: CodeWould;
  /**
   * «Lo que hizo» of an «Agente» (AU-54): its units, rounds and lines, written by the engine with what it ran, never
   * by the model; painted as plain text.
   */
  agent?: AgentRecord;
  /** What its calls to a model cost (AU-54): how many, the models that answered, how long. */
  ai?: AiRecord;
  /**
   * A «Preguntar»'s questions (AU-125, AU-203): while its test waits, what «Probar»'s panel asks; their texts are
   * plain, with their labels, painted as text (A-01).
   */
  ask?: AskRecord;
  /** «Avisaría…» (AU-201): what an «Avisar» would send; a test sends nothing. Plain text (A-01). */
  notices?: NoticeRecord;
  /** What a «Mostrar en un bloque» would show, or showed in its run (AU-134), in the words his page says it in. */
  shown?: { page: string; block: string; content: ShownContent; shown: boolean };
  /** What a «Poner valor» would put in a control, or put in its run: `kept`, he had changed it, so it stayed. */
  pageSet?: ControlSetRecord;
  /** What it called and its runs, none in a test (AU-112); until when it waits or would (AU-119); its groups (AU-119). */
  called?: CalledRecord;
  wait?: WaitRecord;
  batch?: BatchRecord;
  /** Which page an «Abrir página» would open, or opened. */
  pageOpen?: PageOpenRecord;
  /** What a «Consultar una web» asked and what came back (IN-12): never what the site wrote but for its rows. */
  web?: WebRecord;
}

/** What a «Código»'s requests would save in a test (AU-181), as the server keeps it: the counts and the first rows. */
export interface CodeWould {
  asks: boolean;
  counts: { collection: string; action: WriteAction; n: number }[];
  records: {
    collection: string;
    action: WriteAction;
    id?: string;
    before?: Record<string, Cell>;
    after?: Record<string, Cell>;
  }[];
}

/** What the editor opens with. */
export interface Opened {
  id: string;
  rev: number;
  automation: Automation;
  places: Place[];
  tests: Record<string, StepTest>;
  /** By trigger id, the fields of its last test (AU-94). */
  tested: Record<string, Record<string, Cell>>;
  /** «Fijar» (AU-93): by step id, the output pinned on the draft. */
  pins: Record<string, Pin>;
  device: string | null;
  updated: number;
  /** A flow of before made it (F16, AU-225): its state, «Lo que cambia» and the versions not converted; or null. */
  conversion: Conversion | null;
  /** One of Boni's own (AU-221): «De: Boni», no «Eliminar», and «Volver al de Boni». */
  boni: boolean;
}

/** Where a converted flow is (decision 21): `converted`, `reverted` («Volver al formato anterior») or `kept`. */
export type ConversionState = "converted" | "reverted" | "kept";
export interface Conversion {
  state: ConversionState;
  at: number;
  /** The keys of «Lo que cambia» (`CHANGES` of @boni/agent); none is «Hace lo mismo». */
  changes: string[];
  skipped: number;
}

/** One flow of the conversion's band and «⋯ → Conversión» (AU-225). */
export interface ConvertedItem extends Conversion {
  id: string;
  name: string;
  boni: boolean;
  /** Real runs since the conversion, and how many failed. */
  runs: number;
  failed: number;
  /** Off because it cannot be converted (AU-150), with why; null when it is not. */
  off: OffReason[] | null;
}

/** `GET automations/conversion`: every flow the conversion reached, and when the band was closed. */
export interface ConversionList {
  closed: number | null;
  items: ConvertedItem[];
}

const STATES: readonly string[] = ["converted", "reverted", "kept"];
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
const count0 = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
/** A conversion as the server sent it, or null. */
export function conversionOf(x: unknown): Conversion | null {
  if (!isObj(x) || !STATES.includes(x.state as string)) return null;
  return {
    state: x.state as ConversionState,
    at: typeof x.at === "number" ? x.at : 0,
    changes: strings(x.changes),
    skipped: count0(x.skipped),
  };
}
/** The conversion's list as the server sent it: what does not read as one item is left out; 2,000 at most. */
export function conversionListOf(x: unknown): ConversionList {
  const o = isObj(x) ? x : {};
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 2_000).flatMap((i) => {
    const c = conversionOf(i);
    if (!c || !isObj(i) || typeof i.id !== "string") return [];
    return [
      {
        ...c,
        id: i.id,
        name: typeof i.name === "string" ? i.name : "",
        boni: i.boni === true,
        runs: count0(i.runs),
        failed: count0(i.failed),
        off: offOf(i.off),
      },
    ];
  });
  return { closed: typeof o.closed === "number" ? o.closed : null, items };
}

/** A pinned output (AU-93): when it was tested, its rows by output and whether the step changed since. */
export interface Pin {
  at: number;
  out: Record<string, number>;
  stale: boolean;
}

export interface TestRequest {
  trigger: string;
  fields: Record<string, Cell>;
  /** «Probar paso». Absent: «Probar». */
  step?: string;
  /**
   * The panel's answers to the test that waits (AU-203), by the «Preguntar»'s step id, one per question; null is
   * «Sin respuesta». Given, the test that waits goes on.
   */
  answers?: Record<string, (TestGiven | null)[]>;
}

/** An answer of the test's panel, as the Bandeja's controls give one. */
export type TestGiven =
  | { yes: boolean }
  | { choice: number }
  | { choices: number[] }
  | { text: string }
  | { number: number }
  | { date: string }
  | { file: string };

export interface TestAnswer {
  /** `waiting`: it reached a «Preguntar»; its panel answers it (AU-203). */
  state: "done" | "failed" | "waiting" | "invalid";
  problems: Problem[];
  ms: number;
  ran: string[];
  reused: string[];
  tests: Record<string, StepTest>;
  failedAt?: string;
  /** The test's answer (AU-202): the last «Responder» that ran, plain, with its label (A-01). */
  reply?: RunReply;
}

/** A row as ENTRADA and SALIDA paint it. Its values are data from anywhere: plain text, always (A-01). */
export interface RowView {
  json: Record<string, Cell>;
  label: Label;
  /** Only the fields whose label is not the row's. */
  fields?: Record<string, Label>;
  /** «Haría esto» (AU-72): the saved row as it is now; null for one it would make. */
  before?: Record<string, Cell> | null;
  would?: "create" | "update" | "trash";
}

/**
 * What an expression of a step is previewed with (AU-20: «= 5 · con la fila 1 de 128»): the first row that came
 * into the step and, for each step before it by name, the row that one comes from (`item`; null when no row pairs)
 * and its first and last rows. Asked once when a step is opened and after each test; every keystroke is then
 * resolved in the app with `resolve` of `@boni/automations`, with no call (A-15).
 */
/** Some rows of a step, how many there are, and the titles of the records their values point to, by id. */
export interface RowsPage {
  rows: RowView[];
  total: number;
  titles?: Readonly<Record<string, string>>;
}

export interface Sample {
  current: RowView | null;
  /** How many rows came in. */
  total: number;
  steps: Record<string, { item: RowView | null; first: RowView | null; last: RowView | null }>;
}

/**
 * What an expression gives with one row of its step's last test, as the server works it out in the box (AU-23,
 * AU-27): `preview` of `@boni/automations` over the rows, the instant and the seed that test kept. `row` and `of`:
 * which row, from 0, and how many came in. `untested`: the steps to test first, by id, in the order to test them.
 */
export type ExprPreview =
  | { state: "value"; value: Cell; row: number; of: number }
  | { state: "noRows" }
  | { state: "untested"; steps: string[] }
  | { state: "failed"; failure: StepFailure | CodeFailure; row: number; of: number };

/** What «Publicar» shows (AU-96): the server's `PublishView` (apps/server/src/automations/publish.ts). */
export interface PublishView {
  /** The draft's `rev` it was read with: what «Publicar» sends back. */
  rev: number;
  /** The version that runs, or null. */
  running: number | null;
  /** Never published: publishing turns it on (AU-194). */
  first: boolean;
  /** The same document as the one that runs: nothing to publish. */
  same: boolean;
  diff: AutomationDiff | null;
  blocks: Problem[];
  looks: Look[];
  abilities: Ability[];
  outside: string[];
  /** The automations its writes may start (AU-113), null for itself; none from a server of before. */
  starts: { collection: string; name: string | null; back?: true }[];
  /** The sites it may ask, with what starts each (IN-08); none from a server of before. */
  webs: WebSite[];
  /** The saved functions it would take (AU-147), sent back as `rev` is; absent with none, or from a server of before. */
  functions?: Record<string, string>;
}

/** One published version (AU-95): its number, when and from which device. */
export interface VersionInfo {
  n: number;
  at: number;
  device: string | null;
  by: string;
  /** «Convertida» (AU-225): the flow version it came from, or null for one published here. */
  flow?: number | null;
}

/** `GET automations/:id/versions`: the versions, the one that runs and the switch (AU-194). */
export interface Versions {
  versions: VersionInfo[];
  running: number | null;
  enabled: boolean;
}

/** Why the server did nothing (a 200 with `refused`, publish.ts and S2's runs): the screen words each one. */
export interface Refused {
  refused: string;
  rev?: number;
  problems?: Problem[];
  /** «En ejecución»: the run in progress. */
  run?: string;
  /** `function-changed` (AU-147): the saved functions that are others since «Publicar» was opened. */
  names?: string[];
  /** `changed` (AU-18): the row that changed after the run, and its title. */
  row?: string;
  title?: string;
}

/** `POST automations/:id/publish`: the version made and the switch, or why not. */
export type PublishAnswer = { version: number; enabled: boolean } | Refused;
/** `POST automations/:id/run` (AU-97, S2's route): the run as it started, or why not. */
export type RunAnswer = { run: { id: string; state: string; version: number | null } } | Refused;

/**
 * How a run ended or where it is (AU-99, AU-190); "missed" (S3: it did not run, Boni was off at its hour) is read
 * as it comes, a state this app may not know yet is said as a failure (`runWords`). "waiting": a «Preguntar» waits
 * for his answer in the Bandeja; "cancelled": it waited and its automation was turned off or deleted, or the run
 * undone (AU-203).
 */
export type RunState =
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "interrupted"
  | "missed"
  | "waiting"
  | "cancelled";

/** What a run saved or proposed, by collection and action (AU-99's line): counts, never rows. */
export interface RunCount {
  collection: string;
  name: string | null;
  action: "create" | "update" | "trash";
  n: number;
}

/** A run as the list and its bar say it: the server's `RunSummary` (apps/server/src/automations/runs.ts). */
export interface RunSummary {
  id: string;
  automation: string;
  version: number | null;
  test: boolean;
  state: RunState;
  startedBy: string;
  device: string | null;
  at: number;
  started: number | null;
  ended: number | null;
  ms: number | null;
  /** Where it is, or where it stopped. */
  step: string | null;
  error: (StepError & { step: string | null }) | null;
  /**
   * `byAgent`: an «Agente» saved something without asking (AU-204). `reply`: its «Responder»'s first 200 characters
   * (AU-202), plain text. `noAnswer`: a «Preguntar» ended by «sin respuesta» (AU-125).
   * `noText`: an «Avisar» had no text and told nothing (AU-201).
   * `waits`: what it waits for when it is not his answer: an hour (AU-119), or the automation it called (AU-112).
   */
  line: {
    writes: RunCount[];
    asked: RunCount[];
    outside: boolean;
    byAgent?: boolean;
    reply?: string | null;
    noAnswer?: boolean;
    noText?: boolean;
    /** What of a model's answer could not be used and was left out, by why (task 345); from a server of before, nothing. */
    left?: Record<string, number>;
    waits?: "time" | "automation";
  } | null;
  undone: number | null;
  retryOf: string | null;
  /** S3: the hour a scheduled run was due. */
  slot: number | null;
  /** S4: what it told when it ended, only a run that started alone (AU-102, AU-167); its text is the server's. */
  notice?: { kind: "failed" | "held" | "wrote"; text: string } | null;
  /**
   * A mail's of «Leer correo» that found 20 runs waiting for an answer (AU-253): it did not fail. Its mail is `waiting`
   * to be read again by itself, or that is `past`. A server before 0.8.135 does not say it, and it is a failure there.
   */
  held?: "waiting" | "past" | null;
  /** S4: when its steps and rows were let go (AU-103); its line stays. */
  pruned?: number | null;
  /** The page's button, control or opening that started it (AU-111, AU-116); null for any other start, and from a server before it. */
  page?: PageButton | null;
  /** The automation that called it (AU-112), or whose failure started it (AU-118), and that one's run. */
  from?: { automation: string; name: string; run: string } | null;
  /** The change of a row that started it (AU-113, AU-117): the collection by its key and its name then, and the row. */
  change?: { what: string; collection: string; name: string; row: string } | null;
  /** The assistant started it, as he asked it in the conversation (AU-142); null for any other start. */
  assistant?: boolean | null;
  /** While it waits (AU-203): the earliest limit of its questions, «Esperando respuesta · hasta…». */
  until?: number | null;
}

/** A step's record in a run (AU-99): the engine's, with counts for its rows and its writes. */
export interface RunStep {
  state: StepState;
  in: Record<string, number>;
  out: Record<string, number>;
  ms: number;
  retries: number;
  failed: number;
  asked: number;
  error?: StepError;
  console?: { lines: ConsoleLine[]; dropped: number };
  reads?: { collection: string; rows: number }[];
  writes?: { saved: number; asked: number; would: number };
  /** An AI step's calls and an «Agente»'s «Lo que hizo» (AU-54): the engine's, kept with the run's step. */
  ai?: AiRecord;
  agent?: AgentRecord;
  /** A «Preguntar»'s questions and how they ended, and what an «Avisar» sent (AU-125, AU-201). */
  ask?: AskRecord;
  notices?: NoticeRecord;
  /** What a step showed in a block, and what it put in a control (AU-134). */
  shown?: StepTest["shown"];
  pageSet?: ControlSetRecord;
  /** What it called (AU-112), until when it waits (AU-119) and its groups. */
  called?: CalledRecord;
  wait?: WaitRecord;
  batch?: BatchRecord;
  pageOpen?: PageOpenRecord;
}

/** `GET automations/:id/runs/:run`: one run, the version it ran and each step it reached. */
export interface RunView {
  run: RunSummary;
  /** The document it ran: its version's, or a test's draft. Null when nothing is left of it. */
  automation: Automation | null;
  trigger: string;
  fields: Record<string, Cell>;
  steps: Record<string, RunStep>;
  /** «Deshacer lo que hizo» can be pressed: it wrote, it ended and it was not undone. */
  undoable: boolean;
  wrote: boolean;
  /** The version that runs now: «Reintentar» runs it (AU-100). */
  published: number | null;
  /** The proposal it left in the inbox and where it is (AU-193): its bar says it. Null when it asked nothing. */
  proposal: { id: string; status: ProposalStatus } | null;
  /** The questions it waits for (AU-247), each «Preguntar» with its own; empty when it waits for none. */
  asks: RunAsk[];
  /** Its «Responder»'s reply, whole and plain (AU-202). Null when it gave none, or from a server of before. */
  reply: { step: string; text: string } | null;
  /** «Cancelar la espera» stops it and leaves what it saved. False when it does not wait, or from a server of before. */
  canStop: boolean;
  /** The page to open (AU-134), its own or one that a run it called opened. Null when none, or from a server of before. */
  opens: string | null;
  /** It waits, and it or one it calls may still open a page. */
  mayOpen: boolean;
}

/**
 * A waiting «Preguntar» of a run (AU-247): its questions in their order, each answered or not yet, until when it
 * waits, and whether this device answers it (decision 26 of §10: the server says so; a speaker never does).
 */
export interface RunAsk {
  step: string;
  answer: AskRecord["answer"];
  until: number;
  questions: { text: string; options: string[]; answered: boolean }[];
  mayAnswer: boolean;
}

const ANSWERS: readonly string[] = [
  "yesNo",
  "one",
  "several",
  "text",
  "number",
  "date",
  "row",
  "file",
];
/** A run's waiting questions as the server sent them; what does not read as one is left out. 200 at most. */
export function runAsksOf(x: unknown): RunAsk[] {
  if (!Array.isArray(x)) return [];
  return x.slice(0, 200).flatMap((a): RunAsk[] => {
    if (!isObj(a) || typeof a.step !== "string" || !ANSWERS.includes(a.answer as string)) return [];
    const questions = (Array.isArray(a.questions) ? a.questions : []).flatMap((q) =>
      isObj(q) && typeof q.text === "string"
        ? [
            {
              text: q.text,
              // «Una fila de…» (AU-222): a row by its title; its place is what is answered.
              options: (Array.isArray(q.options) ? q.options : []).flatMap((o) =>
                isObj(o) && typeof o.text === "string"
                  ? [o.text]
                  : isObj(o) && typeof o.value === "string"
                    ? [o.value]
                    : typeof o === "string"
                      ? [o]
                      : [],
              ),
              answered: q.answered === true,
            },
          ]
        : [],
    );
    return [
      {
        step: a.step,
        answer: a.answer as AskRecord["answer"],
        until: typeof a.until === "number" ? a.until : 0,
        questions,
        mayAnswer: a.mayAnswer === true,
      },
    ];
  });
}

/** Where a run's proposal is (AU-193): waiting in the inbox, accepted, rejected, or no longer valid. */
export type ProposalStatus = "pending" | "accepted" | "rejected" | "stale";
const PROPOSAL_STATUS: readonly string[] = ["pending", "accepted", "rejected", "stale"];

export type RunsFilter = "all" | "failed" | "tests";

/** One cell of the published version with its count (AU-208): the server's, from his answers. */
export interface CellCount extends CellName {
  mode: "yes" | "ask";
  decided: number;
  right: number;
  paused: boolean;
}

const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
export function cellCountOf(x: unknown): CellCount | null {
  const name = cellNameOf(x);
  const o = x as Record<string, unknown>;
  if (!name || (o.mode !== "yes" && o.mode !== "ask")) return null;
  return {
    ...name,
    mode: o.mode,
    decided: count(o.decided),
    right: count(o.right),
    paused: !!o.paused,
  };
}

export const isRefused = (x: unknown): x is Refused =>
  !!x && typeof x === "object" && typeof (x as Refused).refused === "string";

/** Why «Pedir a Boni» and «Escribir con IA» gave nothing: `why`, the model's refusal by its code, or its own sentence. */
export interface AskRefused extends Refused {
  why?: string;
}

export interface AutomationsClient {
  /** `GET automations/:id`. */
  open(id: string): Promise<Opened>;
  /** `POST automations`: the first step added to an empty canvas (AU-61). */
  /** `once`: the word of this draft (once.ts of the server): sent again with it, it is the same automation. */
  create(draft: Automation, page?: string, once?: string): Promise<Opened>;
  /**
   * `PUT automations/:id/draft`: the whole draft, over the `rev` it started from; answers its new `rev` and the steps
   * whose test is now stale. Refused with 409 `stale` when the server has a newer draft (another tab or device).
   */
  save(
    id: string,
    draft: Automation,
    rev: number,
  ): Promise<{ rev: number; stale: string[]; lowered: string[] }>;
  /** `PUT automations/:id/layout`: the boxes that moved, no others. */
  place(id: string, places: readonly Place[]): Promise<void>;
  /** `POST automations/:id/duplicate`, with the copy's name already worded (i18n: «<name> (copia)»). */
  duplicate(id: string, copyName: string): Promise<Opened>;
  /** `DELETE automations/:id`, and `POST automations/:id/restore` for its «Deshacer». */
  remove(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  /**
   * `POST automations/:id/test`. One that takes long is answered `running`, and asked for until it ends (`GET
   * automations/:id/test`, task 347), a lost connection meanwhile included. Null: `still` said nobody waits for it.
   */
  test(id: string, request: TestRequest, still?: () => boolean): Promise<TestAnswer | null>;
  /** `GET automations/:id/test/rows`: 50 rows at most, and how many there are. */
  rows(
    id: string,
    at: { step: string; side: "in" | "out"; name: string; offset: number },
  ): Promise<RowsPage>;
  /** `GET automations/:id/test/sample`. */
  sample(id: string, step: string): Promise<Sample>;
  /**
   * `GET automations/:id/test/preview`: the value at `param` of `step` (a path as `Problem.param` writes one) with
   * row `row`, written as `expr` and not as the draft has it, so what is being typed is asked before it is saved.
   */
  preview(
    id: string,
    at: { step: string; param: string; row: number; expr: string },
  ): Promise<ExprPreview>;
  /** `GET automations/:id/publish`: what «Publicar» shows for the draft, or with `version` for «Volver a esta». */
  publishView(id: string, version?: number): Promise<PublishView>;
  /** `POST automations/:id/publish`: the draft the screen showed (`rev`, its saved `functions`), or an old `version` again. */
  publish(
    id: string,
    what: { rev: number; functions?: Record<string, string> } | { version: number },
  ): Promise<PublishAnswer>;
  /**
   * `POST automations/:id/ask` (AU-141): what Boni proposes over the draft at `rev`, as the whole document; nothing is
   * kept. `outside`: the collections with values from outside, by key, for «Lo que podrá hacer».
   */
  askChange(
    id: string,
    what: { rev: number; text: string },
  ): Promise<{ automation: Automation; outside: string[] } | AskRefused>;
  /** The same route (AU-39): the code of a «Código» step or, with `param`, an expression of any other. */
  askCode(
    id: string,
    what: { rev: number; text: string; step: string; param?: string },
  ): Promise<{ source: string } | AskRefused>;
  /** `GET automations/:id/versions`. */
  versions(id: string): Promise<Versions>;
  /**
   * `GET automations/:id/versions/:n`: that version's document as it runs, and the names its code cites each
   * collection by with the key it was (AU-192), empty from a server before them.
   */
  version(id: string, n: number): Promise<{ automation: Automation; names: KeptNames }>;
  /** `PUT automations/:id/enabled`: the switch (AU-194). */
  setEnabled(id: string, enabled: boolean): Promise<{ enabled: boolean } | Refused>;
  /** `POST automations/:id/run` (AU-97): the published version, with the trigger and its fields. */
  run(id: string, request: { trigger: string; fields: Record<string, Cell> }): Promise<RunAnswer>;
  /** `GET automations/:id/runs`: 50, the newest first; `next` asks the 50 before it. */
  runs(
    id: string,
    q: { filter: RunsFilter; before?: string },
  ): Promise<{ runs: RunSummary[]; next: string | null }>;
  /** `GET automations/:id/runs/:run`. */
  runView(id: string, run: string): Promise<RunView>;
  /** `GET automations/:id/runs/:run/rows`: a page of one step's rows in that run. */
  runRows(
    id: string,
    run: string,
    at: { step: string; side: "in" | "out"; name: string; offset: number },
  ): Promise<RowsPage>;
  /** `GET automations/:id/runs/:run/asked` (AU-193): «Ver todo» of what a run asked, 50 from `offset`. */
  asked(id: string, run: string, offset: number): Promise<{ asked: AskedRow[]; total: number }>;
  /** `POST automations/:id/runs/:run/retry` (AU-100): another run with its data; `undo` undoes that one first. */
  retry(id: string, run: string, undo: boolean): Promise<{ run: RunSummary } | Refused>;
  /** `POST automations/:id/runs/:run/undo` (AU-18): all it saved, or nothing. */
  undoRun(id: string, run: string): Promise<{ run: RunSummary } | Refused>;
  /** The same route with `wait`: «Cancelar la espera» (AU-203), leaving what it saved. Only when its view says `canStop`. */
  stopWaiting(id: string, run: string): Promise<{ run: RunSummary } | Refused>;
  /** `PUT` and `DELETE automations/:id/pins/:step` (AU-93). */
  pin(id: string, step: string): Promise<{ pins: Record<string, Pin> } | Refused>;
  unpin(id: string, step: string): Promise<{ pins: Record<string, Pin> } | Refused>;
  /** `POST automations/:id/runs/:run/pin` (AU-100): the trigger's output of that run, pinned on the draft. */
  pinFromRun(
    id: string,
    run: string,
  ): Promise<{ pins: Record<string, Pin>; trigger: string } | Refused>;
  /**
   * `POST automations/:id/runs/:run/answer` (AU-247): one question of a waiting run, answered from the run; null
   * puts it away («Sin respuesta»). `gone`: it was answered, ended or its run cancelled meanwhile.
   */
  answerRun(
    id: string,
    run: string,
    at: { step: string; i: number },
    answer: TestGiven | null,
  ): Promise<{ run: string } | { gone: true } | Refused>;
  /** `GET automations/:id/learning` (AU-208): the published cells with their counts. */
  learning(id: string): Promise<CellCount[]>;
  /**
   * `POST automations/:id/learning` (AU-209, AU-210): «Quitar pausa», «No» to a suggestion or the «Deshacer» of either;
   * never a «Sí». `undo`: what takes it back, null when nothing does (a server up to 0.8.133).
   */
  learn(
    id: string,
    what: "unpause" | "decline" | CellUndo,
    cell: CellName,
  ): Promise<{ done: true; undo: CellUndo | null } | Refused>;
  /**
   * `POST automations/:id/learning` (AU-211): «Aceptar» puts what «Revisar instrucciones» suggests into the draft of
   * `id`, for his «Publicar»; «No» turns it down for a week. Never a «Sí».
   */
  instructions(
    id: string,
    what: "take" | "drop",
    suggestion: string,
  ): Promise<{ done: true } | Refused>;
  /** `GET automations/conversion` (AU-225): the band's and «⋯ → Conversión»'s list. */
  conversion(): Promise<ConversionList>;
  /** `POST automations/:id/conversion`: «Volver al formato anterior» (`back`) or «Convertir otra vez» (`again`). */
  /** The state, and the switch after it: coming again, as the owner left it before going back. */
  convert(
    id: string,
    step: "back" | "again",
  ): Promise<{ state: ConversionState; enabled: boolean } | Refused>;
  /** `POST automations/conversion`: «Cerrar» on the band, for every device. */
  closeBand(): Promise<{ closed: number } | Refused>;
  /** `GET automations/functions` (AU-147): his saved functions, each with who calls it. */
  functions(): Promise<FunctionView[]>;
  /** `POST automations/functions`, or `PUT` over the `rev` its screen read. */
  keepFunction(
    fn: FunctionDoc,
    over?: { id: string; rev: number },
  ): Promise<{ id: string; rev: number } | Refused>;
  removeFunction(id: string): Promise<{ done: true } | Refused>;
  restoreFunction(id: string): Promise<{ done: true } | Refused>;
  /** `POST automations/functions/test`: the function as the screen has it, with its own tests; nothing is kept. */
  testFunction(fn: FunctionDoc): Promise<{ results: FunctionResult[] } | Refused>;
}

/** How one test of a function went: what it gave, or why it did not end. */
export interface FunctionResult {
  ok: boolean;
  got?: Cell;
  error?: StepError;
}

/**
 * The most an expression may take once escaped in a preview's request (`queryValue`), well under the 16 KB of a
 * request's head the server reads, with the rest of the request around it. 2,000 characters fit `CODE_LIMITS`, but
 * one that escapes to three bytes each («—», «€») is about 18 KB: such a text is said too long, never asked (AU-23).
 */
export const PREVIEW_QUERY_CHARS = 12_000;
/** Whether `expr` fits a preview's request (`PREVIEW_QUERY_CHARS`). */
export const previewFits = (expr: string) => queryValue(expr).length <= PREVIEW_QUERY_CHARS;

/** The way to the server the client needs: `AgentApi.automations` (offline and errors are its own). */
export type AutomationsApi = Pick<AgentApi, "automations">;

const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const path = (id: string, rest = "") => `${encodeURIComponent(id)}${rest}`;

/** What `GET automations/:id` and the calls that make one answer, read as the editor needs it. */
export function openedOf(x: unknown): Opened {
  if (!isObj(x) || typeof x.id !== "string" || !isObj(x.automation))
    throw new Error("automations: not an automation");
  return {
    id: x.id,
    rev: typeof x.rev === "number" ? x.rev : 0,
    automation: x.automation as unknown as Automation,
    places: Array.isArray(x.places) ? (x.places as Place[]) : [],
    tests: isObj(x.tests) ? (x.tests as Record<string, StepTest>) : {},
    tested: isObj(x.tested) ? (x.tested as Record<string, Record<string, Cell>>) : {},
    pins: pinsOf(x.pins),
    device: typeof x.device === "string" ? x.device : null,
    updated: typeof x.updated === "number" ? x.updated : 0,
    conversion: conversionOf(x.conversion),
    boni: x.boni === true,
  };
}

/** The pins an answer carries (AU-93). */
export const pinsOf = (x: unknown): Record<string, Pin> =>
  isObj(x)
    ? (Object.fromEntries(Object.entries(x).filter(([, v]) => isObj(v))) as Record<string, Pin>)
    : {};

/** A run's summary as the wire carries it, with what a server before S3 does not say yet. */
export function runSummaryOf(x: unknown): RunSummary {
  const o = isObj(x) ? x : {};
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const line = isObj(o.line) ? o.line : null;
  const counts = (v: unknown) =>
    Array.isArray(v) ? (v.filter(isObj) as unknown as RunCount[]) : [];
  return {
    id: typeof o.id === "string" ? o.id : "",
    automation: typeof o.automation === "string" ? o.automation : "",
    version: num(o.version),
    test: o.test === true,
    state: (typeof o.state === "string" ? o.state : "failed") as RunState,
    startedBy: typeof o.startedBy === "string" ? o.startedBy : "user",
    device: typeof o.device === "string" ? o.device : null,
    at: num(o.at) ?? 0,
    started: num(o.started),
    ended: num(o.ended),
    ms: num(o.ms),
    step: typeof o.step === "string" ? o.step : null,
    error: isObj(o.error) ? (o.error as unknown as RunSummary["error"]) : null,
    line: line
      ? {
          writes: counts(line.writes),
          asked: counts(line.asked),
          outside: line.outside === true,
          byAgent: line.byAgent === true,
          reply: typeof line.reply === "string" ? [...line.reply].slice(0, 200).join("") : null,
          noAnswer: line.noAnswer === true,
          noText: line.noText === true,
          ...(isObj(line.left)
            ? {
                left: Object.fromEntries(
                  Object.entries(line.left).filter(([, n]) => typeof n === "number" && n > 0),
                ) as Record<string, number>,
              }
            : {}),
          ...(line.waits === "time" || line.waits === "automation" ? { waits: line.waits } : {}),
        }
      : null,
    undone: num(o.undone),
    retryOf: typeof o.retryOf === "string" ? o.retryOf : null,
    slot: num(o.slot),
    // What it told (S4): its text is the server's, painted as plain text.
    notice:
      isObj(o.notice) &&
      (o.notice.kind === "failed" || o.notice.kind === "held" || o.notice.kind === "wrote") &&
      typeof o.notice.text === "string"
        ? { kind: o.notice.kind, text: o.notice.text }
        : null,
    held: o.held === "waiting" || o.held === "past" ? o.held : null,
    pruned: num(o.pruned),
    until: num(o.until),
    page: pageButtonOf(o.page),
    assistant: o.assistant === true || null,
    from:
      isObj(o.from) && typeof o.from.automation === "string" && typeof o.from.run === "string"
        ? {
            automation: o.from.automation,
            name: typeof o.from.name === "string" ? o.from.name : "",
            run: o.from.run,
          }
        : null,
    change:
      isObj(o.change) && typeof o.change.what === "string" && typeof o.change.row === "string"
        ? {
            what: o.change.what,
            collection: String(o.change.collection ?? ""),
            name: String(o.change.name ?? ""),
            row: o.change.row,
          }
        : null,
  };
}

/** What `GET automations/:id/runs/:run` answers. */
export function runViewOf(x: unknown): RunView {
  const o = isObj(x) ? x : {};
  return {
    run: runSummaryOf(o.run),
    automation: isObj(o.automation) ? (o.automation as unknown as Automation) : null,
    trigger: typeof o.trigger === "string" ? o.trigger : "",
    fields: isObj(o.fields) ? (o.fields as Record<string, Cell>) : {},
    steps: isObj(o.steps) ? (o.steps as Record<string, RunStep>) : {},
    undoable: o.undoable === true,
    wrote: o.wrote === true,
    published: typeof o.published === "number" ? o.published : null,
    proposal:
      isObj(o.proposal) && typeof o.proposal.id === "string"
        ? {
            id: o.proposal.id,
            // A word a newer server may give is said as no longer valid, never as waiting.
            status: PROPOSAL_STATUS.includes(o.proposal.status as string)
              ? (o.proposal.status as ProposalStatus)
              : "stale",
          }
        : null,
    asks: runAsksOf(o.asks),
    reply:
      isObj(o.reply) && typeof o.reply.step === "string" && typeof o.reply.text === "string"
        ? { step: o.reply.step, text: o.reply.text }
        : null,
    canStop: o.canStop === true,
    opens: typeof o.opens === "string" ? o.opens : null,
    mayOpen: o.mayOpen === true,
  };
}

const rowsOf = (r: unknown): RowsPage => {
  const o = isObj(r) ? r : {};
  const titles = isObj(o.titles)
    ? Object.fromEntries(
        Object.entries(o.titles).filter((x): x is [string, string] => typeof x[1] === "string"),
      )
    : {};
  return {
    titles,
    rows: Array.isArray(o.rows) ? (o.rows.filter(isObj) as unknown as RowView[]) : [],
    total: typeof o.total === "number" ? o.total : 0,
  };
};

/** What `POST automations/:id/test` answers, read as the editor needs it. */
export function testAnswerOf(x: unknown): TestAnswer {
  const o = isObj(x) ? x : {};
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
  const state =
    o.state === "done" || o.state === "failed" || o.state === "waiting" ? o.state : "invalid";
  const reply = isObj(o.reply) ? o.reply : undefined;
  return {
    state,
    problems: Array.isArray(o.problems) ? (o.problems.filter(isObj) as unknown as Problem[]) : [],
    ms: typeof o.ms === "number" ? o.ms : 0,
    ran: strings(o.ran),
    reused: strings(o.reused),
    tests: isObj(o.tests) ? (o.tests as Record<string, StepTest>) : {},
    ...(typeof o.failedAt === "string" ? { failedAt: o.failedAt } : {}),
    ...(reply && typeof reply.text === "string" && typeof reply.step === "string"
      ? { reply: reply as unknown as RunReply }
      : {}),
  };
}

/** The pauses (ms) before asking again for a test whose question was lost with the connection: about a minute in all. */
export const ASK_AGAIN = [1_000, 3_000, 8_000, 20_000, 30_000];

/** The code of the error `test` throws when the server no longer has the long test it was asked for. */
export const TEST_GONE = "test-gone";

const askRefusedOf = (r: Refused & { why?: unknown }): AskRefused => ({
  refused: r.refused,
  names: strings(r.names),
  ...(typeof r.why === "string" ? { why: r.why } : {}),
});

/** The calls over the app's one way to the server. */
export function automationsClient(api: AutomationsApi): AutomationsClient {
  return {
    open: async (id) => openedOf(await api.automations("GET", path(id))),
    create: async (draft, page, once) =>
      openedOf(
        await api.automations("POST", "", {
          automation: draft,
          ...(page ? { page } : {}),
          ...(once ? { once } : {}),
        }),
      ),
    save: async (id, draft, rev) => {
      const r = await api.automations("PUT", path(id, "/draft"), { automation: draft, rev });
      const o = isObj(r) ? r : {};
      return {
        rev: typeof o.rev === "number" ? o.rev : 0,
        stale: Array.isArray(o.stale)
          ? o.stale.filter((s): s is string => typeof s === "string")
          : [],
        lowered: Array.isArray(o.lowered)
          ? o.lowered.filter((s): s is string => typeof s === "string")
          : [],
      };
    },
    duplicate: async (id, copyName) =>
      openedOf(await api.automations("POST", path(id, "/duplicate"), { name: copyName })),
    remove: async (id) => void (await api.automations("DELETE", path(id))),
    restore: async (id) => void (await api.automations("POST", path(id, "/restore"))),
    place: async (id, places) =>
      void (await api.automations("PUT", path(id, "/layout"), { places })),
    test: async (id, request, still = () => true) => {
      const running = (x: unknown) =>
        isObj(x) && x.state === "running" && typeof x.test === "string" ? x.test : null;
      let r = await api.automations("POST", path(id, "/test"), { ...request, later: true });
      let lost = 0;
      for (let test = running(r); test !== null; test = running(r)) {
        if (!still()) return null;
        try {
          r = await api.automations(
            "GET",
            path(id, `/test?${new URLSearchParams({ test }).toString()}`),
          );
          lost = 0;
        } catch (e) {
          // A server started again since has no such test: said as what it is, not as an automation that is not there.
          if (e instanceof ApiError && e.status === 404)
            throw new ApiError(404, TEST_GONE, e.message);
          // The test goes on in the server: a cut connection only loses this question.
          if (!(e instanceof OfflineError) || lost >= ASK_AGAIN.length) throw e;
          const pause = ASK_AGAIN[lost++];
          await new Promise((done) => setTimeout(done, pause));
        }
      }
      // He may have left while the last question waited.
      return still() ? testAnswerOf(r) : null;
    },
    rows: async (id, at) => {
      const q = new URLSearchParams({
        step: at.step,
        side: at.side,
        name: at.name,
        offset: String(at.offset),
      });
      return rowsOf(await api.automations("GET", path(id, `/test/rows?${q}`)));
    },
    sample: async (id, step) => {
      const r = await api.automations(
        "GET",
        path(id, `/test/sample?${new URLSearchParams({ step })}`),
      );
      const o = isObj(r) ? r : {};
      return {
        current: isObj(o.current) ? (o.current as unknown as RowView) : null,
        total: typeof o.total === "number" ? o.total : 0,
        steps: isObj(o.steps) ? (o.steps as unknown as Sample["steps"]) : {},
      };
    },
    preview: async (id, at) => {
      // Escaped strictly: the expression's `*`, `(` or `...` would not pass the apps' allowed paths otherwise.
      const q = Object.entries({
        step: at.step,
        param: at.param,
        row: String(at.row),
        expr: at.expr,
      })
        .map(([k, v]) => `${k}=${queryValue(v)}`)
        .join("&");
      return previewOf(await api.automations("GET", path(id, `/test/preview?${q}`)));
    },
    publishView: async (id, version) =>
      publishViewOf(
        await api.automations(
          "GET",
          path(id, version === undefined ? "/publish" : `/publish?version=${version}`),
        ),
      ),
    publish: async (id, what) => {
      const r = await api.automations("POST", path(id, "/publish"), what);
      forgetStarts();
      if (isRefused(r)) return r;
      const o = isObj(r) ? r : {};
      return { version: Number(o.version) || 0, enabled: o.enabled === true };
    },
    askChange: async (id, what) => {
      const r = await api.automations("POST", path(id, "/ask"), { what: "change", ...what });
      if (isRefused(r)) return askRefusedOf(r);
      if (!isObj(r) || !isObj(r.automation)) throw new Error("automations: not a proposal");
      return {
        automation: r.automation as unknown as Automation,
        outside: strings(r.outside),
      };
    },
    askCode: async (id, what) => {
      const r = await api.automations("POST", path(id, "/ask"), { what: "code", ...what });
      if (isRefused(r)) return askRefusedOf(r);
      if (!isObj(r) || typeof r.source !== "string") throw new Error("automations: not a proposal");
      return { source: r.source };
    },
    versions: async (id) => {
      const o = await api.automations("GET", path(id, "/versions"));
      const x = isObj(o) ? o : {};
      return {
        versions: Array.isArray(x.versions)
          ? (x.versions.filter(isObj) as unknown as VersionInfo[])
          : [],
        running: typeof x.running === "number" ? x.running : null,
        enabled: x.enabled === true,
      };
    },
    version: async (id, n) => {
      const o = await api.automations("GET", path(id, `/versions/${n}`));
      if (!isObj(o) || !isObj(o.automation)) throw new Error("automations: not a version");
      return {
        automation: o.automation as unknown as Automation,
        names: isObj(o.names) ? (o.names as KeptNames) : {},
      };
    },
    setEnabled: async (id, enabled) => {
      const r = await api.automations("PUT", path(id, "/enabled"), { enabled });
      if (isRefused(r)) return r;
      return { enabled: isObj(r) && r.enabled === true };
    },
    run: async (id, request) => {
      const r = await startOnce(`run ${id} ${JSON.stringify(request)}`, (once) =>
        api.automations("POST", path(id, "/run"), { ...request, once }),
      );
      if (isRefused(r)) return r;
      const run = isObj(r) && isObj(r.run) ? r.run : {};
      return {
        run: {
          id: typeof run.id === "string" ? run.id : "",
          state: typeof run.state === "string" ? run.state : "queued",
          version: typeof run.version === "number" ? run.version : null,
        },
      };
    },
    runs: async (id, q) => {
      const p = new URLSearchParams({
        filter: q.filter,
        ...(q.before ? { before: q.before } : {}),
      });
      const o = await api.automations("GET", path(id, `/runs?${p}`));
      const x = isObj(o) ? o : {};
      return {
        runs: Array.isArray(x.runs) ? x.runs.map(runSummaryOf) : [],
        next: typeof x.next === "string" ? x.next : null,
      };
    },
    runView: async (id, run) =>
      runViewOf(await api.automations("GET", path(id, `/runs/${encodeURIComponent(run)}`))),
    runRows: async (id, run, at) => {
      const q = new URLSearchParams({
        step: at.step,
        side: at.side,
        name: at.name,
        offset: String(at.offset),
      });
      return rowsOf(
        await api.automations("GET", path(id, `/runs/${encodeURIComponent(run)}/rows?${q}`)),
      );
    },
    asked: async (id, run, offset) => {
      const o = await api.automations(
        "GET",
        path(id, `/runs/${encodeURIComponent(run)}/asked?offset=${offset}`),
      );
      const x = isObj(o) ? o : {};
      return {
        asked: (Array.isArray(x.asked) ? x.asked : [])
          .map(parseAskedRow)
          .filter((a): a is AskedRow => a !== null),
        total: typeof x.total === "number" ? x.total : 0,
      };
    },
    retry: async (id, run, undo) => {
      const r = await startOnce(`retry ${id} ${run} ${undo}`, (once) =>
        api.automations("POST", path(id, `/runs/${encodeURIComponent(run)}/retry`), {
          ...(undo ? { undo: true } : {}),
          once,
        }),
      );
      return isRefused(r) ? r : { run: runSummaryOf(isObj(r) ? r.run : null) };
    },
    undoRun: async (id, run) => {
      const r = await api.automations("POST", path(id, `/runs/${encodeURIComponent(run)}/undo`));
      return isRefused(r) ? r : { run: runSummaryOf(isObj(r) ? r.run : null) };
    },
    stopWaiting: async (id, run) => {
      const r = await api.automations("POST", path(id, `/runs/${encodeURIComponent(run)}/undo`), {
        wait: true,
      });
      return isRefused(r) ? r : { run: runSummaryOf(isObj(r) ? r.run : null) };
    },
    pin: async (id, step) => {
      const r = await api.automations("PUT", path(id, `/pins/${encodeURIComponent(step)}`));
      return isRefused(r) ? r : { pins: pinsOf(isObj(r) ? r.pins : null) };
    },
    unpin: async (id, step) => {
      const r = await api.automations("DELETE", path(id, `/pins/${encodeURIComponent(step)}`));
      return isRefused(r) ? r : { pins: pinsOf(isObj(r) ? r.pins : null) };
    },
    answerRun: async (id, run, at, answer) => {
      const r = await api.automations("POST", path(id, `/runs/${encodeURIComponent(run)}/answer`), {
        step: at.step,
        i: at.i,
        ...(answer ? { answer } : {}),
      });
      if (isRefused(r)) return r;
      return isObj(r) && r.gone === true
        ? { gone: true }
        : { run: isObj(r) && typeof r.run === "string" ? r.run : run };
    },
    learning: async (id) => {
      const r = await api.automations("GET", path(id, "/learning"));
      const cells = isObj(r) && Array.isArray(r.cells) ? r.cells : [];
      return cells.slice(0, 500).flatMap((c) => cellCountOf(c) ?? []);
    },
    learn: async (id, what, cell) => {
      const r = await api.automations("POST", path(id, "/learning"), { do: what, ...cell });
      return isRefused(r) ? r : { done: true, undo: isObj(r) ? cellUndoOf(r.undo) : null };
    },
    instructions: async (id, what, suggestion) => {
      const r = await api.automations("POST", path(id, "/learning"), { do: what, suggestion });
      return isRefused(r) ? r : { done: true };
    },
    pinFromRun: async (id, run) => {
      const r = await api.automations("POST", path(id, `/runs/${encodeURIComponent(run)}/pin`));
      if (isRefused(r)) return r;
      const o = isObj(r) ? r : {};
      return { pins: pinsOf(o.pins), trigger: typeof o.trigger === "string" ? o.trigger : "" };
    },
    conversion: async () => conversionListOf(await api.automations("GET", "conversion")),
    convert: async (id, step) => {
      const r = await api.automations("POST", path(id, "/conversion"), { do: step });
      if (isRefused(r)) return r;
      const state = isObj(r) && STATES.includes(r.state as string) ? r.state : "converted";
      return { state: state as ConversionState, enabled: isObj(r) && r.enabled === true };
    },
    closeBand: async () => {
      const r = await api.automations("POST", "conversion", {});
      if (isRefused(r)) return r;
      return { closed: isObj(r) && typeof r.closed === "number" ? r.closed : Date.now() };
    },
    functions: async () => functionListOf(await api.automations("GET", "functions")),
    keepFunction: async (fn, over) => {
      const r = over
        ? await api.automations("PUT", path("functions", `/${encodeURIComponent(over.id)}`), {
            fn,
            rev: over.rev,
          })
        : await api.automations("POST", "functions", { fn });
      if (isRefused(r)) return r;
      if (!isObj(r) || typeof r.id !== "string" || typeof r.rev !== "number")
        throw new Error("automations: not a function kept");
      return { id: r.id, rev: r.rev };
    },
    removeFunction: async (id) => {
      const r = await api.automations("DELETE", path("functions", `/${encodeURIComponent(id)}`));
      return isRefused(r) ? r : { done: true };
    },
    restoreFunction: async (id) => {
      const at = path("functions", `/${encodeURIComponent(id)}/restore`);
      const r = await api.automations("POST", at, {});
      return isRefused(r) ? r : { done: true };
    },
    testFunction: async (fn) => {
      const r = await api.automations("POST", "functions/test", { fn });
      if (isRefused(r)) return r;
      const results = isObj(r) && Array.isArray(r.results) ? r.results.filter(isObj) : [];
      return {
        results: results.map((x) => ({
          ok: x.ok === true,
          ...(x.got !== undefined ? { got: x.got as Cell } : {}),
          ...(isObj(x.error) ? { error: x.error as unknown as StepError } : {}),
        })),
      };
    },
  };
}

/** What `GET automations/:id/publish` answers, read as «Publicar» needs it. */
export function publishViewOf(x: unknown): PublishView {
  const o = isObj(x) ? x : {};
  const list = <X>(v: unknown) => (Array.isArray(v) ? (v.filter(isObj) as unknown as X[]) : []);
  return {
    rev: typeof o.rev === "number" ? o.rev : 0,
    running: typeof o.running === "number" ? o.running : null,
    first: o.first === true,
    same: o.same === true,
    diff: isObj(o.diff) ? (o.diff as unknown as AutomationDiff) : null,
    blocks: list<Problem>(o.blocks),
    looks: list<Look>(o.looks),
    abilities: list<Ability>(o.abilities),
    outside: Array.isArray(o.outside)
      ? o.outside.filter((s): s is string => typeof s === "string")
      : [],
    starts: list<PublishView["starts"][number]>(o.starts),
    webs: list<WebSite>(o.webs),
    ...(isObj(o.functions) && Object.keys(o.functions).length
      ? { functions: o.functions as Record<string, string> }
      : {}),
  };
}

/** What `GET automations/:id/test/preview` answers, read as the line under an expression needs it. */
export function previewOf(x: unknown): ExprPreview {
  const o = isObj(x) ? x : {};
  const at = {
    row: typeof o.row === "number" ? o.row : 0,
    of: typeof o.of === "number" ? o.of : 0,
  };
  if (o.state === "value") return { state: "value", value: (o.value ?? null) as Cell, ...at };
  if (o.state === "untested")
    return {
      state: "untested",
      steps: Array.isArray(o.steps)
        ? o.steps.filter((s): s is string => typeof s === "string")
        : [],
    };
  if (o.state === "failed" && isObj(o.failure) && typeof o.failure.code === "string")
    return { state: "failed", failure: o.failure as unknown as StepFailure, ...at };
  return { state: "noRows" };
}
