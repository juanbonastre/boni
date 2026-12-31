/**
 * «Ejecutar», «Ejecuciones» and what is done with a run, on the server (docs/automatizaciones.md §5.8, phase F14d S2:
 * AU-97, AU-99, AU-18, AU-100, AU-93, AU-190). A run for real starts only here, and only through `runPublished`
 * (publish.ts): the published version, its «Sí», on. This keeps it.
 *
 * - **One at a time** (AU-97): an automation with a run queued or running refuses another (`running`, with its id);
 *   the runs of one account go one after another in the order they arrived, in one lane per store. The route answers
 *   at once with the run: `running` when it started, `queued` behind another; the run goes on in the server.
 * - **Kept as it goes** (AU-99): its row when it is asked, each step's record and rows as the step ends
 *   (`onStep`), its end. So a run in progress is read up to its last finished step, and one a restart cut is
 *   found still `running` at start-up and closed as `interrupted`, never run again (AU-190, decision 12):
 *   `interruptRuns`, called when the server opens the account's store.
 * - **Told as it goes**: an event `run` per start, per step that ends (its counts, never its rows) and per end, on
 *   the account's stream of events (agent.ts, `onRunEvent`).
 * - **What it tells and what stays** (S4): as it ends, what it tells is kept with it and goes with its last event
 *   (notices.ts: a failure once per streak, what it saved once per run, only for one that started alone; AU-102,
 *   AU-167), and its automation's runs no longer whole are let go (keep.ts, AU-103).
 * - **Undone whole** (AU-18): every operation it saved carries its id, and «Deshacer lo que hizo» is the store's
 *   `undoRun`, all or nothing in one transaction: a row changed since undoes none and says which.
 * - **Retried by hand** (AU-100): the same trigger and fields, the version published now; «Deshacer y reintentar»
 *   undoes the run first, so nothing is written twice.
 * - **What it waits for** (`asked`): kept with the run (`ASKED_STEP`), counted in its line, and made one proposal in
 *   the inbox (proposal.ts, AU-193, S3): accepted, it is saved with the run's id, so «Deshacer lo que hizo» takes it
 *   back too.
 * - **Called by another** (F18, AU-112): a call is a run of its own, inside its caller's turn of the lane (`callInside`), its
 *   id its caller's, a dot and a number. One that waits leaves its caller waiting, and its end wakes it; undoing a run
 *   undoes with it all it called. What a failure starts (AU-118) goes from `hasEnded`.
 * - **At its hour** (S3, AU-114): `startScheduledRun` starts a «Programada» in the same lane, `startedBy` `schedule`
 *   and the hour kept (`slot`), and `missRun` keeps an hour it could not run as «No corrió» (scheduler.ts).
 */

import { EventEmitter } from "node:events";
import { type Trust, turnByRun } from "@boni/agent";
import {
  type AnyAsked,
  type AskRecord,
  type Automation,
  answerFits,
  arrowsInto,
  BONI_TRIGGER_OWNER,
  BONI_TRIGGERS,
  type Box,
  type Call,
  type CallAnswer,
  type CallPort,
  CannotRun,
  type Cell,
  CHANGE_TYPE,
  type ChatMessage,
  chatStart,
  type Execution,
  executionOrder,
  FAILURE_ROW,
  FAILURE_TYPE,
  FORGOTTEN,
  type GivenAnswer,
  isChangeType,
  isPageAsked,
  parseAutomation,
  ROW_FIELD,
  SITUATION_TYPE,
  STARTED_BY,
  type StartedBy,
  type StepError,
  type StepRecord,
  stepPrints,
  UPLOAD_TYPE,
  type Watch,
  type WebPort,
  websFrom,
} from "@boni/automations";
import { label } from "@boni/entities";
import type { AskedAction } from "@boni/entities/shared";
import {
  type AutomationRunFilter,
  type AutomationRunRow,
  type AutomationRunState,
  StoreError,
  type UserStore,
} from "@boni/store";
import { controlsOf } from "@boni/views";
import { MAIL_FLOW } from "../boniIds.ts";
import { isFileRow } from "../fileActions.ts";
import { automationLabel, handLabel } from "../ownerLabels.ts";
import { getPage } from "../pages.ts";
import { sha256 } from "../sha256.ts";
import { type Began, beganRun, repeatedRun } from "../situations.ts";
import { runRowOf } from "./acceptRunName.ts";
import { asksInTurn, keepRan, turnRunEnded } from "./assistantRuns.ts";
import { boniTestRow } from "./boni.ts";
import { sandboxBox } from "./box.ts";
import {
  answerOf,
  type CallStart,
  type ChangeStart,
  calledNow,
  calledShape,
  callerOf,
  callStartOf,
  changeStartOf,
  didSomething,
  type FailedStart,
  failedStartOf,
  mayOpenPage,
  startedByFailure,
  type TurnStart,
  turnStartOf,
} from "./calls.ts";
import { chatRunEnded } from "./chatTurn.ts";
import { closedLabel, closedSince, closeKept } from "./closed.ts";
import { isRowOf } from "./collections.ts";
import { heldNow } from "./controls.ts";
import { failureRow } from "./failures.ts";
import { pruneRuns } from "./keep.ts";
import { learnUndo, recordRun } from "./learning.ts";
import { type Held, heldOf, noRoom, notFailures } from "./mailAgain.ts";
import { type AutomationNotice, keepNotice, type RunNotice } from "./notices.ts";
import { startedOnce } from "./once.ts";
import {
  inHisWords,
  inputsOf,
  type PageStart,
  type PageStartView,
  pageStartOf,
  startView,
} from "./pages.ts";
import { type AskedView, askedOf, proposeRun } from "./proposal.ts";
import {
  type BoniStart,
  isRefusal,
  mailTriggered,
  type Refusal,
  type RunRequest,
  resumePublished,
  runPublished,
  wasOverheard,
} from "./publish.ts";
import { publishedOf } from "./published.ts";
import {
  ASKED_STEP,
  type KeptReply,
  keepAsked,
  keepStep,
  newRunId,
  type PinView,
  pinsView,
  type RunRecord,
  type RunStepView,
  replyKept,
  triggerOutput,
  triggerPrint,
} from "./record.ts";
import {
  BAD,
  type Hand,
  isError,
  keptTests,
  NOT_FOUND,
  open,
  ROWS_PAGE,
  type RowView,
  type ServiceError,
  testedFields,
} from "./service.ts";
import {
  type AskPlace,
  addAskCards,
  askCardId,
  askPlace,
  endAskCards,
  mayAnswer,
  notifyAsks,
  untilOf,
  waitingAsks,
} from "./waits.ts";
import { askingPort, mayAsk } from "./web.ts";

/** «Lo que hizo en una línea» (AU-99): the app words it with i18n.ts. */
export interface RunLine {
  /** Saved, from the log: by collection (its key and its name now) and action. */
  writes: RunCount[];
  /** Proposed («Preguntar»): it waits for the owner, S3's proposal. */
  asked: RunCount[];
  /** «Con datos de fuera» (AU-182): something it saved without asking holds a value from outside. */
  outside: boolean;
  /**
   * «Decidido por un modelo» (AU-200, AU-204): an «Agente» of the run saved something without asking, by its
   * record's lines (`applied`). Absent in a line kept before it existed.
   */
  byAgent?: boolean;
  /** Its «Responder»'s reply (AU-202), plain and cut to `REPLY_LINE` characters. Absent when none ran. */
  reply?: string;
  /** A «Preguntar» of the run ended by «sin respuesta» (AU-125, AU-203): its line says so. */
  noAnswer?: boolean;
  /** Its «Avisar» had no text and the run told nothing (AU-201): its line says so. */
  noText?: boolean;
  /** A «Preparar respuesta» left an answer in the Bandeja (IN-25). */
  prepared?: true;
  /** What a piece's code left out of a model's answer because it could not use it, by why (`AiRecord.left`, task 345). */
  left?: Record<string, number>;
  /** While it waits for nobody's answer: for an hour (AU-119), or for the automation it called (AU-112). */
  waits?: "time" | "automation";
}
/** How much of a run's reply its line carries (AU-202: «sus primeros 200 caracteres»). */
export const REPLY_LINE = 200;
export interface RunCount {
  collection: string;
  name: string | null;
  action: AskedAction;
  n: number;
}

/** A run as the list and its detail say it (AU-99). */
export interface RunSummary {
  id: string;
  automation: string;
  version: number | null;
  test: boolean;
  state: AutomationRunState;
  startedBy: string;
  device: string | null;
  /** A «Programada»'s: the hour it ran for (AU-114). */
  slot: number | null;
  /** The proposal of what it asked, in the inbox (AU-193). */
  proposal: string | null;
  at: number;
  started: number | null;
  ended: number | null;
  ms: number | null;
  step: string | null;
  error: (StepError & { step: string | null }) | null;
  line: RunLine | null;
  undone: number | null;
  retryOf: string | null;
  /** What it told when it ended (AU-102, AU-167; notices.ts): only a run that started alone tells. */
  notice: RunNotice | null;
  /** A mail's that ended because 20 runs wait for an answer (mailAgain.ts, AU-253): it did not fail, its mail waits. */
  held: Held | null;
  /** When its steps and rows were let go (AU-103, keep.ts): its line stays, and «Deshacer lo que hizo» still works. */
  pruned: number | null;
  /** The page's button that started it (AU-111): «Botón «Calcular» de «Gastos»». Absent for any other start. */
  page?: PageStartView | null;
  /** The automation that called it (AU-112), or whose failure started it (AU-118), and that one's run. */
  from?: { automation: string; name: string; run: string };
  /** The change of a row that started it (AU-113, AU-117): what happened, and in which collection, by its name then. */
  change?: { what: ChangeStart["what"]; collection: string; name: string; row: string };
  /** The assistant started it, in a turn of his (AU-142); one repeated by his hand after is his. */
  assistant?: true;
}

/** The event a run sends as it goes, on the account's stream (agent.ts): never its rows. */
export interface RunEvent {
  automation: string;
  run: string;
  state: AutomationRunState;
  step?: string;
  out?: Record<string, number>;
  /** What it told as it ended (AU-102, AU-167). */
  notice?: AutomationNotice;
  /** It ended after waiting for an answer: whoever started it is no longer there to see to what it proposed. */
  waited?: true;
}

/** Who starts a run: the owner's hand, with his device's trust and his zone. */
export type RunHand = Hand & { trust: Trust; zone: string };

/** What a run's touches may refuse, beside `runPublished`'s, in a 200 with `{refused}` (the routes' note). */
export type RunRefusal =
  | Refusal
  | { refused: "running"; run: string }
  | { refused: "test" }
  | { refused: "nothing" }
  /** «Cancelar la espera» of one that no longer waits. */
  | { refused: "not-waiting" }
  | { refused: "changed"; row: string; title: string }
  | { refused: "untested" }
  /** Its steps and rows were let go (AU-103): only its line is left. */
  | { refused: "pruned" };

/** The runs of one store: their lane and their events. */
interface Lane {
  tail: Promise<unknown>;
  pending: number;
  /** The runs asked for that have not ended. */
  runs: Set<string>;
  /** The ones that are asking their webs, before their turn (IN-05). */
  asking: Set<Promise<unknown>>;
  events: EventEmitter;
  /** What its runs go with, as the last one had it: for what starts or goes on by itself, with no hand to ask. */
  with?: { zone: string; box: Box };
}
const lanes = new WeakMap<UserStore, Lane>();
function laneOf(store: UserStore): Lane {
  let lane = lanes.get(store);
  if (!lane) {
    lane = {
      tail: Promise.resolve(),
      pending: 0,
      runs: new Set(),
      asking: new Set(),
      events: new EventEmitter(),
    };
    lane.events.setMaxListeners(0);
    lanes.set(store, lane);
  }
  return lane;
}

/** Whether a run of the account goes on or waits its turn: one started now would not begin yet. */
export const isBusy = (store: UserStore): boolean => laneOf(store).pending > 0;

/** Does `work` when the runs asked for before it have ended, and holds back the ones asked for after it until it has. */
export function atTurn(store: UserStore, work: () => Promise<unknown>): void {
  const lane = laneOf(store);
  lane.pending++;
  lane.tail = lane.tail
    .then(work)
    .catch((e) => console.error("automations, a change at its turn:", e))
    .finally(() => {
      lane.pending--;
    });
}

/** Listens to the events of the runs of an account's store; gives what stops listening. */
export function onRunEvent(store: UserStore, listener: (e: RunEvent) => void): () => void {
  const events = laneOf(store).events;
  events.on("run", listener);
  return () => events.off("run", listener);
}
const told = (store: UserStore, e: RunEvent) => laneOf(store).events.emit("run", e);

/** What Boni learned of a cell (learning.ts: a pause, a suggestion), told once on the stream with the run it came of. */
export function tellLearned(store: UserStore, notices: readonly AutomationNotice[]): void {
  for (const notice of notices) {
    const r = store.journal.automationRun(notice.run);
    if (r) told(store, { automation: notice.automation, run: notice.run, state: r.state, notice });
  }
}

/** A run ended: what it tells is kept with it and goes with its last event, and what is no longer whole is let go. */
function hasEnded(
  store: UserStore,
  id: string,
  run: string,
  state: AutomationRunState,
  waited = false,
): void {
  const notice = keepNotice(store, run);
  pruneRuns(store, id);
  told(store, {
    automation: id,
    run,
    state,
    ...(notice ? { notice } : {}),
    ...(waited ? { waited: true as const } : {}),
  });
  leftInside(store, run);
  wakeCaller(store, run);
  tellFailure(store, run);
}

/** A run is over: what it had called and still waits for an answer or an hour is cancelled with it (AU-112). */
function leftInside(store: UserStore, run: string, now = Date.now()): void {
  for (const r of store.journal.automationRunsInside(run))
    if (store.journal.automationRun(r.id)?.state === "waiting") cancelWait(store, r, now);
}

/**
 * The run that called this one, and waits on it, goes on (AU-112), now if the lane has run anything since the server
 * started; else at the scheduler's next tick, as a restart between the two would leave it.
 */
function wakeCaller(store: UserStore, run: string): void {
  const caller = callerOf(run);
  const w = caller === null ? null : store.journal.automationWait(caller);
  if (caller === null || !w?.execution.includes(JSON.stringify(run))) return;
  store.journal.setAutomationWaitAnswers(caller, w.answers, true);
  const going = laneOf(store).with;
  if (going) void goOn(store, caller, going);
}

/** The most runs of one «Falla una automatización» the failures of others start in a minute. */
export const FAILURE_STARTS = 30;
const heard = new WeakMap<UserStore, Map<string, number[]>>();
/** Failures found before anything of this server runs (`interruptRuns`): the scheduler's first tick tells them. */
const cut = new WeakMap<UserStore, string[]>();

/**
 * A run failed, was cut or missed its hour: the «Falla una automatización» that hear it start (AU-118), each in its turn
 * of the lane. One with a run under way waits its turn too, so no failure is lost.
 */
function tellFailure(store: UserStore, run: string): void {
  const r = store.journal.automationRun(run);
  if (!r || !["failed", "interrupted", "missed"].includes(r.state) || noRoom(r)) return;
  const going = laneOf(store).with;
  if (!going) {
    cut.set(store, [...(cut.get(store) ?? []), run]);
    return;
  }
  const starts = startedByFailure(store, r);
  if (!starts.length) return;
  const now = Date.now();
  const fields = failureRow(store, r);
  const failed: FailedStart = {
    automation: r.automation,
    name: String(fields[FAILURE_ROW.name]),
    run,
  };
  const recent = heard.get(store) ?? new Map<string, number[]>();
  heard.set(store, recent);
  for (const { automation, trigger } of starts) {
    const mine = (recent.get(automation) ?? []).filter((at) => at > now - 60_000);
    if (mine.length >= FAILURE_STARTS) {
      console.error(`automation ${automation}: more than ${FAILURE_STARTS} failures in a minute`);
      continue;
    }
    recent.set(automation, [...mine, now]);
    enqueue(store, automation, { trigger, fields }, scheduledHand(going.zone), {
      box: going.box,
      startedBy: "failure",
      failed,
    }).catch((e) => console.error(`automation ${automation}:`, e));
  }
}

/** The scheduler's, each tick: the failures of before the server ran anything, and what the lane goes with. */
export function readyFor(store: UserStore, o: { zone: string; box?: Box }): void {
  const lane = laneOf(store);
  lane.with = { zone: o.zone, box: o.box ?? lane.with?.box ?? sandboxBox() };
  const runs = cut.get(store) ?? [];
  cut.delete(store);
  for (const run of runs) tellFailure(store, run);
}

/** Resolves when the store's lane has no run queued or running, nor any their ends start: for tests and for closing a store. */
export async function settled(store: UserStore): Promise<void> {
  const lane = laneOf(store);
  for (let tail: unknown; tail !== lane.tail || lane.asking.size; ) {
    tail = lane.tail;
    await Promise.all([tail, ...lane.asking]);
  }
}

/** Which automation started a run, by calling it or by failing, with the name it had then. */
function fromOf(r: AutomationRunRow): RunSummary["from"] {
  const f = callStartOf(r) ?? failedStartOf(r);
  return f ? { automation: f.automation, name: f.name, run: f.run } : undefined;
}

/** The change that started a run, as it is told. */
function changeOf(r: AutomationRunRow): RunSummary["change"] {
  const c = changeStartOf(r);
  return c ? { what: c.what, collection: c.collection, name: c.name, row: c.row } : undefined;
}

/** `held`: what `heldOf` says of the runs being told; a run just asked for or going needs none. */
export function summaryOf(r: AutomationRunRow, held?: ReadonlyMap<string, Held>): RunSummary {
  const page = r.page ? startView(r.page) : null;
  const from = fromOf(r);
  const change = changeOf(r);
  return {
    id: r.id,
    automation: r.automation,
    version: r.version,
    test: r.test,
    state: r.state,
    startedBy: r.startedBy,
    device: r.device,
    slot: r.slot,
    proposal: r.proposal,
    at: r.at,
    started: r.started,
    ended: r.ended,
    ms: r.ms,
    step: r.step,
    error: r.error ? (JSON.parse(r.error) as RunSummary["error"]) : null,
    line: r.line ? (JSON.parse(r.line) as RunLine) : null,
    undone: r.undone,
    retryOf: r.retryOf,
    notice: r.notice ? (JSON.parse(r.notice) as RunNotice) : null,
    held: held?.get(r.id) ?? null,
    pruned: r.pruned,
    ...(page ? { page } : {}),
    ...(from ? { from } : {}),
    ...(change ? { change } : {}),
    ...(turnStartOf(r)?.run ? { assistant: true as const } : {}),
  };
}

/** The collection of a type id, by its key and name now. */
function collectionOf(store: UserStore, type: string): { key: string; name: string | null } {
  const t = store.schema().types[type];
  return { key: t?.key ?? type, name: t && !t.archived ? t.name : null };
}
const nameOfKey = (store: UserStore, key: string): string | null => {
  const t = Object.values(store.schema().types).find((x) => x.key === key);
  return t && !t.archived ? t.name : null;
};

/** The marks a run's own record gives its line (AU-202, AU-204, AU-125): nothing from a row, only code's words. */
export function marksOf(e: Pick<Execution, "steps" | "reply"> | undefined): Partial<RunLine> {
  if (!e) return {};
  const steps = Object.values(e.steps ?? {});
  const byAgent = steps.some((s) =>
    s.agent?.units.some((u) => u.lines.some((l) => "state" in l && l.state === "applied")),
  );
  const noAnswer = steps.some((s) => s.ask?.ended === "noAnswer");
  const noText =
    steps.some((s) => s.notices?.empty) && !steps.some((s) => s.notices?.notices.length);
  const prepared = steps.some((s) => s.prepared && "left" in s.prepared && s.prepared.left);
  const left: Record<string, number> = {};
  for (const s of steps)
    for (const [why, n] of Object.entries(s.ai?.left ?? {})) left[why] = (left[why] ?? 0) + n;
  const waiting = steps.filter((s) => s.state === "waiting");
  const waits = waiting.some((s) => s.ask || s.confirm)
    ? undefined
    : waiting.some((s) => s.wait)
      ? "time"
      : waiting.some((s) => s.called?.pending)
        ? "automation"
        : undefined;
  return {
    ...(byAgent ? { byAgent } : {}),
    ...(e.reply ? { reply: [...e.reply.text].slice(0, REPLY_LINE).join("") } : {}),
    ...(noAnswer ? { noAnswer } : {}),
    ...(noText ? { noText } : {}),
    ...(prepared ? { prepared } : {}),
    ...(Object.keys(left).length ? { left } : {}),
    ...(waits ? { waits } : {}),
  };
}

/** What a run asked, of rows and of its chat's page (AU-137), in the order each kind was asked. */
export const askedOfRun = (e: Pick<Execution, "asked" | "pageAsked">): AnyAsked[] => [
  ...e.asked,
  ...(e.pageAsked ?? []),
];

/** What a run did in one line (AU-99, AU-182): what it saved by the log, what it asked by its record. */
export function lineOf(
  store: UserStore,
  run: string,
  asked: readonly AnyAsked[],
  e?: Pick<Execution, "steps" | "reply">,
): RunLine {
  const w = store.journal.automationRunWrites(run);
  const writes: RunCount[] = w.counts.map((c) => {
    const col = collectionOf(store, c.type);
    return {
      collection: col.key,
      name: col.name,
      action: c.kind === "delete" ? "trash" : c.kind,
      n: c.n,
    };
  });
  const byKey = new Map<string, RunCount>();
  for (const a of asked) {
    // A change of the chat's page (AU-137) is counted as a change of no collection, by its page's title.
    if (isPageAsked(a)) {
      const k = `\u0000page:${a.page}`;
      const had = byKey.get(k);
      if (had) had.n++;
      else
        byKey.set(k, {
          collection: "",
          name: getPage(store, a.page)?.title ?? null,
          action: "update",
          n: 1,
        });
      continue;
    }
    const collection = a.change.kind === "create" ? a.change.collection : a.change.row.collection;
    const k = `${collection}\u0000${a.change.kind}`;
    const had = byKey.get(k);
    if (had) had.n++;
    else
      byKey.set(k, {
        collection,
        name: nameOfKey(store, collection),
        action: a.change.kind,
        n: 1,
      });
  }
  return { writes, asked: [...byKey.values()], outside: w.outside, ...marksOf(e) };
}

/**
 * Why a run for real cannot start now, before anything is kept: the same order as `runPublished`'s, and one at a time. One
 * that `asks` a web waits its turn behind the one under way instead: how long that one lasts may be what his data says, and
 * the site would see one press less (D-120).
 */
function cannotStart(
  store: UserStore,
  id: string,
  hand: RunHand,
  asks: boolean,
): RunRefusal | ServiceError | null {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  // A run for real is his hand's, from a personal device (decision 13); a shared one looks (the routes' note).
  if (hand.trust !== "personal") return { refused: "not-personal" };
  if (row.published === null) return { refused: "unpublished" };
  if (!row.enabled) return { refused: "off" };
  const busy = asks ? null : store.journal.openAutomationRun(id);
  if (busy) return { refused: "running", run: busy.id };
  return null;
}

const validRequest = (r: RunRequest | undefined): r is RunRequest =>
  !!r &&
  typeof r.trigger === "string" &&
  !!r.fields &&
  typeof r.fields === "object" &&
  !Array.isArray(r.fields);

/**
 * «Ejecutar» (AU-97): keeps the run as asked and starts it in the account's lane; answers when it started, or at
 * once when it waits behind another. What `runPublished` refuses before running (`invalid`, with its problems) is
 * answered as the route's refusal and nothing is kept; refused once it was queued, the run ends `failed` saying so.
 */
export async function startRun(
  store: UserStore,
  id: string,
  request: RunRequest,
  hand: RunHand,
  o: {
    box?: Box;
    retryOf?: string;
    startedBy?: StartedBy;
    boni?: BoniStart;
    /** A page's button starts it (AU-111). */
    page?: PageStart;
    /** «Reintentar» of one that another called (AU-112) or of one a failure started (AU-118): what it had. */
    call?: CallStart;
    failed?: FailedStart;
    change?: ChangeStart;
    /** The assistant starts it, as he asked in a conversation (AU-142); `seen` is told what the run did. */
    turn?: TurnStart;
    seen?: (e: Execution) => void;
    ended?: () => void;
    /** The app's word for this start (once.ts): sent again with no answer, it is the run it started. */
    once?: string;
  } = {},
): Promise<{ run: RunSummary } | RunRefusal | ServiceError> {
  if (o.once) {
    const { once, ...rest } = o;
    const r = await startedOnce(
      store,
      `${hand.device} ${id} ${once}`,
      () => startRun(store, id, request, hand, rest),
      (a) => ("run" in a && typeof a.run === "object" ? a.run.id : null),
    );
    if (!("again" in r)) return r;
    const was = store.journal.automationRun(r.again);
    return was ? { run: summaryOf(was) } : NOT_FOUND;
  }
  const asks =
    mayAsk({ ...o, startedBy: o.startedBy ?? "user" }) && asksWeb(store, id, request?.trigger);
  const no = cannotStart(store, id, hand, asks);
  if (no) return no;
  if (!validRequest(request)) return BAD;
  // A trigger that exists only in one of Boni's automations is started by its code (`runBoni`), never by a hand: as
  // the flow's «Ejecutar» was refused, so figures typed by hand never reach its steps (F16 S2c, AU-220).
  const trigger = publishedOf(store, id)?.automation.steps.find((s) => s.id === request.trigger);
  if (trigger && BONI_TRIGGER_OWNER[trigger.type]) return { refused: "invalid", problems: [] };
  // Nor «Falla una automatización» (AU-118): what failed is the code's to say.
  if (trigger?.type === FAILURE_TYPE && !o.failed) return { refused: "invalid", problems: [] };
  // Nor a change (AU-113): which row it was is the server's to say.
  if (isChangeType(trigger?.type) && !o.change) return { refused: "invalid", problems: [] };
  // A row of his goes by its id (AU-138): one of the collection the field asks for, still there.
  for (const f of trigger?.type === "manual" ? inputsOf(trigger.params.fields as Cell) : []) {
    const v = request.fields[f.key];
    if (f.type === ROW_FIELD && typeof v === "string" && !isRowOf(store, v, f.collection))
      return { refused: "no-row" };
  }
  return enqueue(store, id, request, hand, { ...o, startedBy: o.startedBy ?? "user" });
}

/** Who a scheduled run is in the store: no device and no hand; its trigger's row is the code's (the hour). */
const scheduledHand = (zone: string): RunHand => ({
  device: "",
  now: Date.now(),
  trust: "personal",
  zone,
});

/**
 * A «Programada» at its hour (AU-114): as «Ejecutar», in the account's lane, with `startedBy` `schedule`, the hour
 * that was due kept with the run (an hour the store already has is refused: it never runs twice) and given by the
 * trigger. Whatever it writes is decided as a run by hand is (AU-195). Refused: unpublished, off, or one under way.
 */
export async function startScheduledRun(
  store: UserStore,
  id: string,
  trigger: string,
  slot: number,
  zone: string,
  o: { box?: Box } = {},
): Promise<{ run: RunSummary } | RunRefusal | ServiceError> {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  if (row.published === null) return { refused: "unpublished" };
  if (!row.enabled) return { refused: "off" };
  const busy = store.journal.openAutomationRun(id);
  // One that asks a web does it at its hour, behind the run before it: that one may last for what his data says, and the
  // site would see an hour missing (D-120).
  if (busy && !asksWeb(store, id, trigger)) return { refused: "running", run: busy.id };
  return enqueue(store, id, { trigger, fields: { date: slot } }, scheduledHand(zone), {
    ...o,
    startedBy: "schedule",
    slot,
  });
}

/**
 * A run of one of Boni's automations, started by its code (F16 S2c: «Aviso del presupuesto» when the month's spending
 * passes the warning), in the account's lane as any run, with no device and no hand: its trigger's row is the one
 * Boni's code made (`BoniStart`), kept in the run's row as `request.fields`. It resolves once the run has ended (or
 * waits on a question a version of the owner's added), so the code that started it goes on as it did after a flow's run.
 * It is `schedule`'s, as Boni's runs of before are once copied (conversions.ts), so the policy treats it as a run
 * that started alone (AU-167). Refused before it started (off, unpublished, not Boni's), it says so and keeps nothing.
 */
export async function runBoni(
  store: UserStore,
  id: string,
  request: RunRequest,
  start: BoniStart,
  zone: string,
  /**
   * `startedBy`: `user` when his hand asked for it through Boni's code («Proponer tarea», «Otra vez» of a mail,
   * AU-253), so «Regla del remitente» does not skip it; by default `schedule`, a run that started alone (AU-167).
   */
  o: { box?: Box; startedBy?: StartedBy } = {},
): Promise<RunSummary | RunRefusal | ServiceError> {
  let ended = () => {};
  const over = new Promise<void>((r) => {
    ended = r;
  });
  const r = await enqueue(store, id, request, scheduledHand(zone), {
    ...(o.box ? { box: o.box } : {}),
    startedBy: o.startedBy ?? "schedule",
    boni: start,
    ended: () => ended(),
  });
  if ("refused" in r || "error" in r) return r;
  await over;
  const kept = store.journal.automationRun(r.run.id);
  return kept ? summaryOf(kept) : NOT_FOUND;
}

/**
 * A message of a page's chat, as its automation's run (AU-137): in the account's lane as any run, `user`'s, from the
 * device that sent it, its trigger's row `chatStart`'s over the stored version (runPublished). Any device of his
 * sends one, a shared one too (the chat is open wherever the page is): nothing it writes is saved without a «Sí» on a
 * personal device (A-45, A-46). It resolves once the run has ended or waits, with what it did; refused before it
 * started (unpublished, off, one under way, no chat of that page), it says so and keeps nothing.
 */
export async function runChat(
  store: UserStore,
  id: string,
  message: ChatMessage,
  hand: RunHand,
  o: { box?: Box } = {},
): Promise<{ run: string; execution: Execution | null } | RunRefusal | ServiceError> {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  if (row.published === null) return { refused: "unpublished" };
  if (!row.enabled) return { refused: "off" };
  const busy = store.journal.openAutomationRun(id);
  if (busy) return { refused: "running", run: busy.id };
  const doc = publishedOf(store, id)?.automation;
  const start = doc ? chatStart(doc, message) : null;
  if (!start) return { refused: "invalid", problems: [] };
  let execution: Execution | null = null;
  let ended = () => {};
  const over = new Promise<void>((r) => {
    ended = r;
  });
  const r = await enqueue(store, id, { trigger: start.trigger, fields: start.fields.json }, hand, {
    ...(o.box ? { box: o.box } : {}),
    startedBy: "user",
    chat: { message, seen: (e) => (execution = e) },
    ended: () => ended(),
  });
  if ("refused" in r || "error" in r) return r;
  await over;
  return { run: r.run.id, execution };
}

/**
 * An hour of a «Programada» past its margin (AU-114): kept as «No corrió», with no step, so «Ejecuciones» says it and
 * the hour is not tried again. False when the store already had that hour.
 */
export function missRun(
  store: UserStore,
  id: string,
  trigger: string,
  slot: number,
  now = Date.now(),
): boolean {
  const run = newRunId();
  const kept = store.journal.missAutomationRun({
    id: run,
    automation: id,
    version: store.journal.automation(id)?.published ?? null,
    trigger,
    fields: JSON.stringify({ date: slot }),
    slot,
    at: now,
  });
  if (kept) hasEnded(store, id, run, "missed");
  return kept;
}

/** In a run's row it is no test; the engine is told so by `runPublished` alone (AU-95). */
const REAL = false;

interface Asked {
  box?: Box;
  retryOf?: string;
  startedBy: StartedBy;
  slot?: number;
  /** Which situation of his starts it: kept apart from the run, to be forgotten (situations.ts). */
  situation?: Omit<Began, "run">;
  /** Boni's code starts it (`runBoni`), and is told when it has ended. */
  boni?: BoniStart;
  /** A page's chat's message starts it (`runChat`), which is told what the run did. */
  chat?: ChatRun;
  /** A page's button starts it: kept with the run. */
  page?: PageStart;
  call?: CallStart;
  failed?: FailedStart;
  change?: ChangeStart;
  turn?: TurnStart;
  /** Told what the run did. */
  seen?: (e: Execution) => void;
  /** Rows a change trigger left out: what they come through. */
  left?: Pick<ChangeStart, "chain" | "afterFailure">;
  /** Nobody waits for the answer: refused before its first step, the run says so instead of being let go. */
  alone?: true;
  ended?: () => void;
}

/** Whether the version published now asks a web when `trigger` starts it. */
export const asksWeb = (store: UserStore, id: string, trigger: string): boolean => {
  const doc = publishedOf(store, id)?.automation;
  return !!doc && websFrom(doc, trigger).length > 0;
};

/** The instant whose day goes in the address (IN-03): the hour that was due, also when his hand repeats that run. */
function webDayOf(store: UserStore, o: Asked): number {
  if (o.slot !== undefined) return o.slot;
  for (let of = o.retryOf ?? null, i = 0; of !== null && i < 100; i++) {
    const r = store.journal.automationRun(of);
    if (r?.slot != null) return r.slot;
    of = r?.retryOf ?? null;
  }
  return Date.now();
}

/** The port of a run for real, when what starts it may ask (IN-06): what counts is the version published at each request. */
function webOf(
  store: UserStore,
  id: string,
  trigger: string,
  hand: RunHand,
  o: Asked,
): WebPort | null {
  if (!mayAsk(o) || !asksWeb(store, id, trigger)) return null;
  return askingPort(store, {
    trigger,
    zone: hand.zone,
    own: automationLabel(id),
    retries: true,
    now: () => {
      const row = store.journal.automation(id);
      return row && !row.deleted && row.enabled && row.published !== null
        ? (publishedOf(store, id)?.automation ?? null)
        : null;
    },
  });
}

/** Keeps a run as asked and runs it in the account's lane (`startRun`, `startScheduledRun`). */
const enqueue = (store: UserStore, id: string, request: RunRequest, hand: RunHand, o: Asked) =>
  inLane(store, id, keepRun(store, id, request, hand, o), request, hand, o);

/** Writes a run asked for, queued (or `missed`, one that never runs); gives its id. */
function keepRun(
  store: UserStore,
  id: string,
  request: RunRequest,
  hand: Pick<RunHand, "device">,
  o: Omit<Asked, "box">,
  state: "queued" | "missed" = "queued",
): string {
  const version = store.journal.automation(id)?.published ?? null;
  const run = newRunId();
  const { page, call, failed, change, left, turn } = o;
  const why = Object.entries({ call, failed, change, left, turn }).find(([, v]) => v);
  const from = page ?? (why ? Object.fromEntries([why]) : null);
  store.journal.createAutomationRun({
    id: run,
    automation: id,
    version,
    test: REAL,
    state,
    trigger: request.trigger,
    fields: JSON.stringify(request.fields),
    startedBy: o.startedBy,
    device: hand.device || null,
    retryOf: o.retryOf ?? null,
    at: Date.now(),
    started: null,
    doc: null,
    ...(o.slot !== undefined ? { slot: o.slot } : {}),
    ...(from ? { page: JSON.stringify(from) } : {}),
  });
  if (o.turn?.run) keepRan(store, o.turn.run, run);
  // When it happened, not when it was told: a stretch of then that he deletes takes this with it.
  if (o.situation) beganRun(store, { ...o.situation, run });
  else if (o.retryOf && o.startedBy === SITUATION_TYPE) repeatedRun(store, run, o.retryOf);
  return run;
}

/**
 * Runs a kept run in the account's lane, when its turn comes. One that asks webs asks them all first, out of the lane
 * (IN-05): it is answered as started, it holds nobody up, and nobody's run says when it asks.
 */
async function inLane(
  store: UserStore,
  id: string,
  run: string,
  request: RunRequest,
  hand: RunHand,
  o: Asked,
): Promise<{ run: RunSummary } | RunRefusal | ServiceError> {
  const web = webOf(store, id, request.trigger, hand, o);
  const doc = web && publishedOf(store, id)?.automation;
  if (web && doc) {
    const lane = laneOf(store);
    const steps = websFrom(doc, request.trigger).map((s) => s.id);
    lane.runs.add(run);
    store.journal.startAutomationRun(run, Date.now());
    if (steps[0]) store.journal.setAutomationRunStep(run, steps[0]);
    told(store, { automation: id, run, state: "running" });
    const asking = web
      .ask(steps, webDayOf(store, o))
      .then(() => takeTurn(store, id, run, request, hand, { ...o, alone: true }, web))
      .catch((e) => console.error(`automation run ${run}:`, e))
      .finally(() => lane.asking.delete(asking));
    lane.asking.add(asking);
    const kept = store.journal.automationRun(run);
    return kept ? { run: summaryOf(kept) } : NOT_FOUND;
  }
  return takeTurn(store, id, run, request, hand, o);
}

async function takeTurn(
  store: UserStore,
  id: string,
  run: string,
  request: RunRequest,
  hand: RunHand,
  o: Asked,
  web?: WebPort,
): Promise<{ run: RunSummary } | RunRefusal | ServiceError> {
  const box = o.box ?? sandboxBox();
  const lane = laneOf(store);
  lane.with = { zone: hand.zone, box };
  const waiting = lane.pending > 0;
  lane.pending++;
  lane.runs.add(run);
  const begun = new Promise<RunRefusal | ServiceError | null>((resolve) => {
    lane.tail = lane.tail
      .then(() =>
        execute(store, id, run, request, hand, o.startedBy, box, waiting || !!o.alone, resolve, {
          ...(o.boni ? { boni: o.boni } : {}),
          ...(o.chat ? { chat: o.chat } : {}),
          ...(o.seen ? { seen: o.seen } : {}),
          ...(web ? { web } : {}),
        }),
      )
      .catch((e) => {
        console.error(`automation run ${run}:`, e);
        resolve({ error: "bad-request" });
      })
      .finally(() => {
        lane.pending--;
        lane.runs.delete(run);
        o.ended?.();
      });
  });
  if (!waiting) {
    const refused = await begun;
    if (refused) return refused;
  }
  const kept = store.journal.automationRun(run);
  return kept ? { run: summaryOf(kept) } : NOT_FOUND;
}

/** Runs a kept run inside a turn of the lane that `atTurn` gave. */
async function runHere(
  store: UserStore,
  id: string,
  run: string,
  request: RunRequest,
  hand: RunHand,
  o: Asked,
): Promise<void> {
  const box = o.box ?? sandboxBox();
  const lane = laneOf(store);
  lane.with = { zone: hand.zone, box };
  lane.runs.add(run);
  try {
    await execute(store, id, run, request, hand, o.startedBy, box, true, () => {});
  } finally {
    lane.runs.delete(run);
  }
}

/**
 * What a change of his data starts (changes.ts, AU-113, AU-117): the run, written with what says that it was started; and
 * its turn in the lane, once that is saved (the function it gives). It goes as a «Programada»: no device and no hand.
 */
export function startByChange(
  store: UserStore,
  id: string,
  watch: Pick<Watch, "step" | "type">,
  change: ChangeStart,
  o: { zone: string; box?: Box; inTurn?: true },
): () => Promise<unknown>[] {
  const request = { trigger: watch.step, fields: {} };
  const hand = scheduledHand(o.zone);
  const { box } = o;
  const asked: Asked = { startedBy: watch.type, change, alone: true, ...(box ? { box } : {}) };
  const run = keepRun(store, id, request, hand, asked);
  // In its turn already (`atTurn`), it runs here: asked for in the lane it would wait for itself.
  return () => [
    o.inTurn
      ? runHere(store, id, run, request, hand, asked)
      : inLane(store, id, run, request, hand, asked),
  ];
}

/**
 * A situation of his began or ended (situation.ts, D-127): a run as a «Programada»'s, with no device and no hand, that gives when it was;
 * `late`, a run that never starts, so «Ejecuciones» says it. Gives what resolves once it has begun, or null.
 */
export function startBySituation(
  store: UserStore,
  id: string,
  trigger: string,
  at: number,
  o: {
    situation: Omit<Began, "run" | "at">;
    zone: string;
    now: number;
    late: boolean;
    box?: Box;
  },
): Promise<unknown> | null {
  const request = { trigger, fields: { date: at } };
  const { box } = o;
  const asked: Asked = {
    startedBy: SITUATION_TYPE,
    situation: { ...o.situation, at },
    alone: true,
    ...(box ? { box } : {}),
  };
  const hand = scheduledHand(o.zone);
  if (!o.late) return enqueue(store, id, request, hand, asked);
  const run = keepRun(store, id, request, hand, asked, "missed");
  const none = { ms: 0, step: null, error: null, line: null };
  store.journal.endAutomationRun(run, { state: "missed", ended: o.now, ...none });
  hasEnded(store, id, run, "missed");
  return null;
}

/** The rows a trigger left out, too many at once (AU-113): one line of «Ejecuciones» that never ran, saying how many. */
export function keepMissed(
  store: UserStore,
  id: string,
  watch: Pick<Watch, "step" | "type">,
  { n, chain, afterFailure }: { n: number } & Pick<ChangeStart, "chain" | "afterFailure">,
  now: number,
): () => void {
  const request = { trigger: watch.step, fields: {} };
  const left = { chain, ...(afterFailure ? { afterFailure } : {}) };
  const asked = { startedBy: watch.type, left };
  const run = keepRun(store, id, request, { device: "" }, asked, "missed");
  store.journal.endAutomationRun(run, {
    state: "missed",
    ended: now,
    ms: 0,
    step: null,
    error: JSON.stringify({ message: "changes.many", step: null, left: n }),
    line: null,
  });
  return () => hasEnded(store, id, run, "missed");
}

/**
 * The runs a change started that a server before this one had only queued (`interruptRuns` left them): nothing of them was
 * done, so they take their turn again, and no change is lost nor told twice.
 */
export function queueKept(store: UserStore, o: { zone: string; box?: Box }): Promise<unknown>[] {
  const lane = laneOf(store);
  return store.journal
    .queuedAutomationRuns()
    .filter((r) => isChangeType(r.startedBy) && !lane.runs.has(r.id))
    .map((r) => {
      const request = { trigger: r.trigger, fields: JSON.parse(r.fields) as Record<string, Cell> };
      const hand = { ...scheduledHand(o.zone), device: r.device ?? "" };
      const startedBy = r.startedBy as StartedBy;
      return inLane(store, r.automation, r.id, request, hand, { ...o, startedBy, alone: true });
    });
}

/** Runs a kept run when its turn comes, keeping each step as it ends; `begun` is told once: started, or refused. */
async function execute(
  store: UserStore,
  id: string,
  run: string,
  request: RunRequest,
  hand: RunHand,
  startedBy: StartedBy,
  box: Box,
  queued: boolean,
  begun: (refused: RunRefusal | ServiceError | null) => void,
  {
    boni,
    chat,
    mostMs,
    seen,
    web,
  }: {
    boni?: BoniStart;
    chat?: ChatRun;
    mostMs?: number;
    seen?: (e: Execution) => void;
    web?: WebPort;
  } = {},
): Promise<void> {
  const started = Date.now();
  store.journal.startAutomationRun(run, started);
  let n = 0;
  let going = false;
  const onStep = (step: string, record: StepRecord, phase: "started" | "ended") => {
    if (!going) {
      going = true;
      told(store, { automation: id, run, state: "running" });
      begun(null);
    }
    if (phase === "started") {
      store.journal.setAutomationRunStep(run, step);
      return;
    }
    keepStep(store, run, n++, step, record);
    told(store, {
      automation: id,
      run,
      state: "running",
      step,
      out: Object.fromEntries(Object.entries(record.out).map(([k, v]) => [k, v.length])),
    });
  };
  let result: Execution | Refusal | ServiceError;
  try {
    result = await runPublished(
      store,
      id,
      request,
      hand,
      run,
      box,
      {
        onStep,
        calls: callPort(store, id, run, hand, box),
        ...(boni ? { boni } : {}),
        ...(chat ? { chat: chat.message } : {}),
        ...(mostMs === undefined ? {} : { mostMs }),
        ...(web ? { web } : {}),
      },
      startedBy,
    );
  } catch (e) {
    result = { error: "bad-request" };
    console.error(`automation run ${run}:`, e);
  }
  const ended = Date.now();
  if (isRefusal(result) || isError(result)) {
    if (!going) {
      // Refused before any step: nothing ran and nothing was saved. Asked now, the route says why and keeps nothing;
      // asked earlier and queued since, the run says it did not start.
      begun(result);
      if (!queued) {
        store.journal.dropAutomationRun(run);
        return;
      }
      store.journal.endAutomationRun(run, {
        state: "failed",
        ended,
        ms: 0,
        step: null,
        error: JSON.stringify({
          message: isRefusal(result) ? result.refused : result.error,
          step: null,
          refused: result,
        }),
        line: JSON.stringify(lineOf(store, run, [])),
      });
      hasEnded(store, id, run, "failed");
    }
    return;
  }
  chat?.seen(result);
  seen?.(result);
  if (result.state === "waiting") return wait(store, id, run, result, ended - started, ended);
  finish(store, id, run, result, ended - started, ended);
}

/** What `runChat` gives a run: the message, and where it is told what the run did. */
interface ChatRun {
  message: ChatMessage;
  seen: (e: Execution) => void;
}

// ---------------------------------------------------------------- one automation calls another (AU-112)

/** How the run `run` of `id` calls others: each a run of its own, inside this one's turn of the lane. */
function callPort(store: UserStore, id: string, run: string, hand: RunHand, box: Box): CallPort {
  return {
    shape: (to) => calledShape(store, id, to),
    call: (c) => callInside(store, id, run, c, hand, box),
    answer: (called) => answerOf(store, id, called, Date.now()),
    did: (called) => didSomething(store, called),
  };
}

/**
 * One call: what it runs (`calledNow`), as a run of its own with that automation's «Sí» and limits, kept as any other.
 */
async function callInside(
  store: UserStore,
  id: string,
  caller: string,
  c: Call,
  hand: RunHand,
  box: Box,
): Promise<CallAnswer> {
  const to = c.automation;
  const chain = [id];
  for (let up = callerOf(caller); up !== null; up = callerOf(up))
    chain.push(store.journal.automationRun(up)?.automation ?? "");
  const { version, trigger } = calledNow(store, chain, c);
  const direct = store.journal
    .automationRunsInside(caller)
    .filter((r) => callerOf(r.id) === caller).length;
  const run = `${caller}.${direct + 1}`;
  const by = store.journal.automationRun(caller);
  const inChat =
    !!callStartOf(by)?.chat || (!!by && startedInChat(store, caller, { trigger: by.trigger }));
  const start: CallStart = {
    automation: id,
    name: publishedOf(store, id)?.automation.name ?? "",
    run: caller,
    step: c.step,
    label: c.fields.label,
    fields: c.fields.fields,
    path: c.path,
    ...(c.outside ? { outside: true as const } : {}),
    ...(inChat || hand.overheard ? { chat: true as const } : {}),
  };
  const request = { trigger, fields: c.fields.json };
  store.journal.createAutomationRun({
    id: run,
    automation: to,
    version: version.n,
    test: REAL,
    state: "queued",
    trigger,
    fields: JSON.stringify(c.fields.json),
    startedBy: "automation",
    device: hand.device || null,
    retryOf: null,
    at: Date.now(),
    started: null,
    doc: null,
    page: JSON.stringify({ call: start }),
  });
  // `queued`: one refused before its first step stays, failed, saying why.
  await execute(store, to, run, request, hand, "automation", box, true, () => {}, {
    mostMs: c.left,
  });
  return answerOf(store, id, run, Date.now());
}

/**
 * A run reached a «Preguntar» (AU-203): it waits, keeping what it needs to go on, and its turn let go (the lane goes
 * on with the next). Its questions are in the run, and in the Bandeja and notified as each step's «Por dónde» says
 * (AU-246, AU-247: one notification per run of a step, marked in what it keeps). Nothing is proposed yet: its
 * proposal is made once, as it ends. `alone`: it had gone on by itself, after an hour or another automation, so
 * nobody is before it.
 */
function wait(
  store: UserStore,
  id: string,
  run: string,
  e: Execution,
  ms: number,
  now: number,
  alone = false,
): void {
  // A run a chat started asks in that chat, as a card of its turn (AU-222): never in the Bandeja, nor notified. One the
  // assistant started asks in its conversation (AU-142), and where its step says too once he is no longer there. A
  // chat's that had waited already has its turn kept: with none, its conversation was deleted meanwhile.
  const deleted = !!store.journal.automationWait(run) && !turnByRun(store, run);
  const inChat = (startedInChat(store, run, e) && !deleted) || (!alone && asksInTurn(store, run));
  if (!inChat) {
    const r = store.journal.automationRun(run);
    const name = (r && docOf(store, r)?.name) || "";
    notifyAsks(store, id, run, e, automationLabel(id), name, r?.startedBy);
  }
  store.journal.waitAutomationRun(run, {
    ms,
    line: JSON.stringify(lineOf(store, run, askedOfRun(e), e)),
    automation: id,
    until: e.waits?.until ?? untilOf(e),
    execution: JSON.stringify(e),
  });
  if (!inChat) addAskCards(store, id, run, e, now);
  told(store, { automation: id, run, state: "waiting" });
  // One it called was cancelled while this one still ran its other steps: nothing else would wake it (AU-112).
  const over = Object.values(e.steps).some((s) => {
    const called = s.state === "waiting" ? s.called?.pending?.run : undefined;
    const state = called && store.journal.automationRun(called)?.state;
    return called && state !== "waiting" && state !== "running" && state !== "queued";
  });
  const going = laneOf(store).with;
  if (over && going) {
    const { answers } = store.journal.automationWait(run) ?? { answers: "{}" };
    store.journal.setAutomationWaitAnswers(run, answers, true);
    void goOn(store, run, going);
  }
}

/**
 * The conversation where a waiting run asks is gone: what still has no answer goes to the Bandeja (AU-222), with no
 * notification, since he is there as he deletes it. How many of its questions wait there, those it had there before too.
 */
export function askInInbox(store: UserStore, run: string, now: number): number {
  const r = store.journal.automationRun(run);
  const w = r?.state === "waiting" ? store.journal.automationWait(run) : null;
  if (!r || !w) return 0;
  const given = keptAnswers(w.answers);
  const e = JSON.parse(w.execution) as Execution;
  addAskCards(store, r.automation, run, e, now, (step, i) => !(String(i) in (given[step] ?? {})));
  return store.journal.requests("pending").filter((x) => x.run === run && askPlace(x.view)).length;
}

/** Whether a run started in its automation's «Mensaje de chat» (AU-222): its trigger, in the version it runs. */
export function startedInChat(
  store: UserStore,
  run: string,
  e: Pick<Execution, "trigger">,
): boolean {
  const r = store.journal.automationRun(run);
  const doc = r ? docOf(store, r) : null;
  return doc?.steps.find((s) => s.id === e.trigger)?.type === BONI_TRIGGERS.chat;
}

/** A run ended, at once or after waiting: what it asked is one proposal (AU-193), its end is kept and told. */
function finish(
  store: UserStore,
  id: string,
  run: string,
  result: Execution,
  ms: number,
  ended: number,
  waited = false,
): void {
  const state = result.state === "failed" ? "failed" : "done";
  // What it asked of rows and of its chat's page (AU-137), kept together.
  const asked = askedOfRun(result);
  keepAsked(store, run, asked, result.reply);
  // What it asked is one proposal in the inbox, for the owner to accept or reject (AU-193).
  if (asked.length) proposeRun(store, id, run, asked);
  store.journal.endAutomationRun(run, {
    state,
    ended,
    ms,
    step: result.error?.step ?? null,
    error: result.error ? JSON.stringify(result.error) : null,
    line: JSON.stringify(lineOf(store, run, asked, result)),
  });
  // What it saved with «Sí» is one decision of each cell, judged later (AU-207).
  recordRun(store, run, result);
  hasEnded(store, id, run, state, waited);
}

// ---------------------------------------------------------------- a run that waits (AU-203)

/** By the «Preguntar»'s step, by the question's place: its answer, or null for none (put away). */
type KeptAnswers = Record<string, Record<string, GivenAnswer | null>>;
/** Beside a step's answers: one of them, or that it was put away, came from a device that is not his alone (D-180). */
const SHARED = "shared";

const keptAnswers = (text: string): KeptAnswers => {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as KeptAnswers) : {};
  } catch {
    return {};
  }
};

/**
 * A waiting run goes on (AU-203): in the account's lane, behind what is queued (its turn, as any run), from what it
 * kept. Called when a step's every question has an entry and when its limit passes (the scheduler); one that no
 * longer waits by its turn (it went on already, was cancelled or undone) does nothing.
 */
export function goOn(
  store: UserStore,
  run: string,
  o: { zone: string; box?: Box },
): Promise<Execution | null> {
  const lane = laneOf(store);
  lane.with = { zone: o.zone, box: o.box ?? lane.with?.box ?? sandboxBox() };
  const { box } = lane.with;
  lane.pending++;
  const going = lane.tail
    .then(() => carryOn(store, run, o.zone, box))
    .then((e) => {
      if (e || store.journal.automationRun(run)?.state === "failed") chatEnded(store, run, e);
      return e;
    })
    .catch((e) => {
      console.error(`automation run ${run}:`, e);
      return null;
    })
    .finally(() => {
      lane.pending--;
    });
  lane.tail = going.then(() => {});
  return going;
}

/**
 * Goes on with a waiting run by its turn: the version it started with, its steps as they were, and the lowest «Sí»
 * between that version's and the one published now (`lowerYes`: a step that is not the same in both asks, so waiting
 * never keeps a «Sí» the owner took back), and a cell paused since asks (AU-210). Off or deleted meanwhile, it is
 * cancelled.
 */
async function carryOn(
  store: UserStore,
  run: string,
  zone: string,
  box: Box,
): Promise<Execution | null> {
  const r = store.journal.automationRun(run);
  const w = store.journal.automationWait(run);
  if (!r || r.state !== "waiting" || !w) return null;
  const id = r.automation;
  const row = store.journal.automation(id);
  const v = r.version === null ? null : store.journal.automationVersion(id, r.version);
  if (!row || row.deleted || !row.enabled || !v) {
    cancelWait(store, r, Date.now());
    return null;
  }
  const had = JSON.parse(w.execution) as Execution;
  // What he closed to the models while it waited is closed to the steps that are left (AU-166).
  const steps = closeKept(store, parseAutomation(JSON.parse(v.doc)), had.steps, () => had.started);
  const kept: Execution = { ...had, steps };
  // The steps whose every question has an entry go on; the rest stay as they were, past their limit or not.
  const given = keptAnswers(w.answers);
  const answers: Record<string, (GivenAnswer | null)[]> = {};
  for (const [step, ask] of waitingAsks(kept)) {
    const got = given[step];
    if (got && ask.questions.every((_, i) => String(i) in got)) {
      if (SHARED in got) ask.shared = true;
      answers[step] = ask.questions.map((_, i) => got[String(i)] ?? null);
    }
  }
  const hand: RunHand = {
    device: r.device ?? "",
    now: Date.now(),
    trust: "personal",
    zone,
    // What it calls asks too (`callInside`).
    ...(wasOverheard(kept, answers) ? { overheard: true as const } : {}),
  };
  store.journal.resumeAutomationRun(run);
  told(store, { automation: id, run, state: "running" });
  let n = Object.keys(kept.steps).length;
  const onStep = (step: string, record: StepRecord, phase: "started" | "ended") => {
    if (phase === "started") {
      store.journal.setAutomationRunStep(run, step);
      return;
    }
    keepStep(store, run, n++, step, record);
    told(store, {
      automation: id,
      run,
      state: "running",
      step,
      out: Object.fromEntries(Object.entries(record.out).map(([k, v]) => [k, v.length])),
    });
  };
  let result: Execution;
  try {
    // Its version, read again by its number, and the lowest «Sí» are publish.ts's (AU-95: only it runs for real).
    const going = await resumePublished(
      store,
      id,
      {
        version: v.n,
        trigger: r.trigger,
        fields: JSON.parse(r.fields) as Record<string, Cell>,
        startedBy: r.startedBy as StartedBy,
      },
      hand,
      run,
      { kept, answers, box },
      { onStep, calls: callPort(store, id, run, hand, box) },
    );
    if (isError(going)) throw new CannotRun("its version is no longer kept");
    result = going;
  } catch (e) {
    // It cannot go on as it started (its version no longer valid, say): it fails saying so, nothing more runs.
    const ended = Date.now();
    store.journal.dropAutomationWait(run);
    endAskCards(store, run, "expired", ended);
    store.journal.endAutomationRun(run, {
      state: "failed",
      ended,
      ms: r.ms ?? 0,
      step: null,
      error: JSON.stringify({
        message: e instanceof CannotRun ? e.message : "it could not go on",
        step: null,
      }),
      line: r.line ?? JSON.stringify(lineOf(store, run, askedOfRun(kept))),
    });
    if (!(e instanceof CannotRun)) console.error(`automation run ${run}:`, e);
    hasEnded(store, id, run, "failed");
    return null;
  }
  const ended = Date.now();
  if (result.state === "waiting") {
    // What these answers were for is past: they stayed till now so that none was taken twice, and one given meanwhile
    // to another question stays, with its own turn behind this one.
    const left = keptAnswers(store.journal.automationWait(run)?.answers ?? "{}");
    for (const step of Object.keys(answers)) delete left[step];
    wait(store, id, run, result, result.ms, ended, !waitingAsks(kept).length);
    const whole = waitingAsks(result).some(([step, ask]) =>
      ask.questions.every((_, i) => String(i) in (left[step] ?? {})),
    );
    store.journal.setAutomationWaitAnswers(run, JSON.stringify(left), whole);
    return result;
  }
  store.journal.dropAutomationWait(run);
  // A question it no longer waits for (another failed and stopped it, say): its card ends as expired.
  endAskCards(store, run, "expired", ended);
  finish(store, id, run, result, result.ms, ended, true);
  return result;
}

/** What a card's answer may be, as the route reads it (the Bandeja's controls). */
export type AskGiven =
  | { yes: boolean }
  | { choice: number }
  | { choices: number[] }
  | { text: string }
  | { number: number }
  | { date: string }
  | { file: string };

/** What a question was answered with, as the Bandeja and «Ejecuciones» send it (`most`: the longest text); null when it is none of them. */
export function askGivenOf(b: unknown, most = 500): AskGiven | null {
  if (!b || typeof b !== "object") return null;
  const g = b as Record<string, unknown>;
  if (typeof g.yes === "boolean") return { yes: g.yes };
  if (Number.isInteger(g.choice)) return { choice: g.choice as number };
  if (Array.isArray(g.choices) && g.choices.length <= 100 && g.choices.every(Number.isInteger))
    return { choices: g.choices as number[] };
  if (typeof g.text === "string" && g.text.length > 0 && g.text.length <= most)
    return { text: g.text };
  if (typeof g.number === "number" && Number.isFinite(g.number)) return { number: g.number };
  if (typeof g.date === "string" && g.date.length === 10) return { date: g.date };
  // «Un archivo» (AU-222): the row of the file he uploaded from the card.
  if (typeof g.file === "string" && g.file.length > 0 && g.file.length <= 200)
    return { file: g.file };
  return null;
}

/** The answer's value for its question, or null when it does not fit (a number out of the options, say). */
function answerValue(
  store: UserStore,
  place: AskPlace,
  ask: AskRecord,
  given: unknown,
): Cell | null {
  const g = (given ?? {}) as Record<string, unknown>;
  const q = ask.questions[place.i];
  if (!q) return null;
  const option = (i: unknown) =>
    Number.isInteger(i) && (i as number) >= 0 ? q.options?.[i as number]?.value : undefined;
  let value: Cell | undefined;
  if (place.answer === "yesNo" && typeof g.yes === "boolean") value = g.yes;
  else if (place.answer === "one") value = option(g.choice);
  else if (place.answer === "several" && Array.isArray(g.choices)) {
    const values = g.choices.map(option);
    value = values.every((x) => x !== undefined) ? (values as string[]) : undefined;
  } else if (place.answer === "text" && typeof g.text === "string") value = g.text;
  else if (place.answer === "number" && typeof g.number === "number") value = g.number;
  else if (place.answer === "date" && typeof g.date === "string") value = g.date;
  // «Una fila de…» (AU-222): the row chosen among the offered, by its id.
  else if (place.answer === "row") value = option(g.choice);
  // «Un archivo»: a file of his «Archivos», by its row, never any other row.
  else if (place.answer === "file" && typeof g.file === "string" && isFileRow(store, g.file))
    value = g.file;
  return value !== undefined && answerFits(q, ask.answer, value) ? value : null;
}

/**
 * The label of an answer given on a device of the account (decision 26 of §10). On a personal device it is the owner's own
 * hand (`handLabel`). On a shared one anyone at it may have typed it, so it is not his hand: `ambient`, as the agent
 * labels a background question answered there, with the device as its source.
 */
export const answerLabel = (hand: RunHand) =>
  hand.trust === "personal"
    ? handLabel(hand.device)
    : label("ambient", "personal", [{ kind: "user-edit", id: `device:${hand.device}` }]);

/**
 * The owner answers a card of a «Preguntar» (AU-125, AU-203) from any device signed in to the account, unless its step
 * asks for a personal one (`mayAnswer`, decision 26 of §10); the rest of what a run's hand does stays personal-only
 * (decisions 13 and 15). The answer is kept with the wait, labelled by that device (`answerLabel`), and when every
 * question of its step has one the run goes on in its turn. `dismissed`: put away, it counts as no answer, by the same
 * rule. A card no longer pending, past its limit, or of a run that no longer waits is `gone`; `cancelled` when the owner
 * cancelled its run (decision 27 of §10).
 */
export function answerAsk(
  store: UserStore,
  card: string,
  given: AskGiven | null,
  hand: RunHand,
  box?: Box,
): { run: string } | { gone: true; cancelled?: true } | RunRefusal | ServiceError {
  const r = store.journal.request(card);
  const place = r ? askPlace(r.view) : null;
  if (!r || !place) return NOT_FOUND;
  if (r.status === "cancelled") return { gone: true, cancelled: true };
  if (r.status !== "pending" || r.expires <= hand.now) return { gone: true };
  return bare(answerPlace(store, place, given, hand, box));
}

/** An answer's outcome without the run going on: what a card, «Ejecuciones» and a tool say (it goes on alone). */
function bare<T>(r: T | Answered): T | { run: string } {
  return r && typeof r === "object" && "going" in r ? { run: (r as Answered).run } : r;
}

/**
 * The owner answers one question of a waiting run from the run itself (AU-247, decision 29 of §10: the question lives in
 * the run, wherever it was told): in «Ejecuciones», or from the notification that opens it. The same rules as its
 * card (`answerAsk`): who may (`mayAnswer`), the answer that fits, the label of the device; its card, if it has one,
 * ends answered too. A run that no longer waits for it is `gone`, `cancelled` when the owner cancelled it.
 */
export function answerRun(
  ...a: Parameters<typeof answerRunGoing>
): { run: string } | { gone: true; cancelled?: true } | RunRefusal | ServiceError {
  return bare(answerRunGoing(...a));
}

/** `answerRun`, with the run going on when the answer was its step's last: a chat waits for it (AU-222). */
export function answerRunGoing(
  store: UserStore,
  id: string,
  run: string,
  step: string,
  i: number,
  given: AskGiven | null,
  hand: RunHand,
  box?: Box,
): Answered | { gone: true; cancelled?: true } | RunRefusal | ServiceError {
  const r = runOf(store, id, run);
  if (!r || r.test) return NOT_FOUND;
  if (r.state === "cancelled") return { gone: true, cancelled: true };
  const w = store.journal.automationWait(run);
  // One that goes on with another answer still waits for this one (its wait is kept until it ends).
  if ((r.state !== "waiting" && r.state !== "running") || !w) return { gone: true };
  const ask = (JSON.parse(w.execution) as Execution).steps[step]?.ask;
  if (!ask || !Number.isInteger(i) || i < 0 || i >= ask.questions.length) return NOT_FOUND;
  return answerPlace(
    store,
    {
      automation: id,
      run,
      step,
      i,
      answer: ask.answer,
      ...(ask.personal ? { personal: true as const } : {}),
    },
    given,
    hand,
    box,
  );
}

/**
 * One answer, or none (`given` null: put away), to one question of a waiting run, from its card or from the run: kept
 * with the wait, labelled by the device (`answerLabel`); once every question of its step has one, the run goes on in
 * its turn. A question answered already, or past its step's limit, is `gone`.
 */
function answerPlace(
  store: UserStore,
  place: AskPlace,
  given: AskGiven | null,
  hand: RunHand,
  box?: Box,
): Answered | { gone: true } | RunRefusal | ServiceError {
  const w = store.journal.automationWait(place.run);
  if (!w) return { gone: true };
  if (!mayAnswer(place, hand.trust)) return { refused: "not-personal" };
  const ask = (JSON.parse(w.execution) as Execution).steps[place.step]?.ask;
  if (!ask || ask.ended || ask.until <= hand.now) return { gone: true };
  const answers = keptAnswers(w.answers);
  const step = answers[place.step] ?? {};
  if (String(place.i) in step) return { gone: true };
  const value = given === null ? null : answerValue(store, place, ask, given);
  if (given !== null && value === null) return BAD;
  // Its card, from wherever it was answered: it leaves the Bandeja as answered or put away.
  const card = store.journal.request(askCardId(place.run, place.step, place.i));
  if (card?.status === "pending")
    store.journal.setRequest(
      card.id,
      given === null ? "dismissed" : "answered",
      hand.now,
      given ?? undefined,
    );
  step[String(place.i)] =
    value === null
      ? null
      : {
          value,
          by: answerLabel(hand),
          ...(hand.overheard ? { overheard: true as const } : {}),
        };
  if (hand.trust !== "personal") step[SHARED] = null;
  answers[place.step] = step;
  const whole = ask.questions.every((_, i) => String(i) in step);
  store.journal.setAutomationWaitAnswers(place.run, JSON.stringify(answers), whole);
  if (whole) {
    const going = goOn(store, place.run, { zone: hand.zone, ...(box ? { box } : {}) });
    return { run: place.run, going };
  }
  return { run: place.run };
}

/**
 * An answer taken: its run, and, when it was the step's last, the run going on in its turn (a chat waits for it to
 * say how the run stands, AU-222; anything else lets it go).
 */
export interface Answered {
  run: string;
  /** The run as it then stands: waiting again, ended, or null when it could not go on. */
  going?: Promise<Execution | null>;
}

/** A question of a waiting run as its view shows it (AU-247): what it asks, whether it has its answer already. */
export interface RunQuestion {
  text: string;
  label: AskRecord["questions"][number]["label"];
  options?: AskRecord["questions"][number]["options"];
  /** It has its answer (or was put away) and waits for the step's other questions. */
  answered: boolean;
}
/** A waiting «Preguntar» of a run, as «Ejecuciones» paints it, with whether this device answers it (decision 26). */
export interface RunAsk {
  step: string;
  answer: AskRecord["answer"];
  until: number;
  questions: RunQuestion[];
  mayAnswer: boolean;
  /** «Llamada» is in its «Por dónde» (calls.ts). */
  byCall: boolean;
}

/** The questions a run waits for (AU-247), step by step, in the order of its steps; empty for one that waits not. */
export function runAsks(store: UserStore, run: string, trust: Trust): RunAsk[] {
  const w = store.journal.automationWait(run);
  if (!w) return [];
  const answers = keptAnswers(w.answers);
  // Branches reach their «Preguntar» in either order; the view keeps the document's, so it does not reshuffle.
  const r = store.journal.automationRun(run);
  const doc = r ? docOf(store, r) : null;
  const at = new Map((doc?.steps ?? []).map((s, i) => [s.id, i]));
  const place = (step: string) => at.get(step) ?? Number.MAX_SAFE_INTEGER;
  const waiting = waitingAsks(JSON.parse(w.execution) as Execution).sort(
    ([a], [b]) => place(a) - place(b),
  );
  return waiting.map(([step, ask]) => ({
    step,
    answer: ask.answer,
    until: ask.until,
    questions: ask.questions.map((q, i) => ({
      text: q.text,
      label: q.label,
      ...(q.options ? { options: q.options } : {}),
      answered: String(i) in (answers[step] ?? {}),
    })),
    mayAnswer: mayAnswer(ask, trust),
    byCall: !!ask.via?.includes("call"),
  }));
}

/** The waits past their limit go on, by «sin respuesta» (AU-203): the scheduler's, each tick, 50 at most. */
export function expireWaits(
  store: UserStore,
  o: { now: number; zone: string; box?: Box },
): Promise<void>[] {
  return store.journal
    .automationWaitsDue(o.now, 50)
    .map((run) =>
      goOn(store, run, { zone: o.zone, ...(o.box ? { box: o.box } : {}) }).then(() => {}),
    );
}

/**
 * A waiting run is cancelled (AU-203: «Cancelada»): nothing more of it runs, and its pending cards end `cancelled`, a
 * state apart from `expired`, which a card gets when its limit passes (decision 27 of §10; the screen's words are its
 * own).
 */
function cancelWait(store: UserStore, r: AutomationRunRow, now: number): void {
  store.journal.dropAutomationWait(r.id);
  endAskCards(store, r.id, "cancelled", now);
  store.journal.endAutomationRun(r.id, {
    state: "cancelled",
    ended: now,
    ms: r.ms ?? 0,
    step: null,
    error: null,
    line: r.line ?? JSON.stringify(lineOf(store, r.id, [])),
  });
  told(store, { automation: r.automation, run: r.id, state: "cancelled" });
  chatEnded(store, r.id, null);
  leftInside(store, r.id, now);
  wakeCaller(store, r.id);
}

/**
 * A run of a chat that went on after waiting: its turn in the chat is kept as it ended (AU-222), or with the question it
 * now waits on (`chatRunEnded`).
 */
function chatEnded(store: UserStore, run: string, e: Execution | null): void {
  const r = store.journal.automationRun(run);
  if (r && startedInChat(store, run, r)) chatRunEnded(store, run, e, r.ended ?? Date.now());
  else if (r) turnRunEnded(store, r, e);
}

/** Every waiting run of an automation is cancelled: it was turned off or deleted (AU-203). */
export function cancelWaits(store: UserStore, id: string, now = Date.now()): void {
  for (const r of store.journal.waitingAutomationRuns(id)) cancelWait(store, r, now);
}

/** How many times a mail's run cut as it went on after his answer goes on again: one that stops the server does not for ever. */
const CUTS = 3;

/**
 * A run of «Leer correo» that a restart cut as it went on after his answer keeps that answer (AU-203; task 253): it
 * waits again, already due, and the scheduler goes on with it. Only when it had saved nothing, so nothing is done
 * twice: its steps read and propose, and its proposal is made as it ends. Any other run cut is closed (AU-190).
 */
function mailWaitsAgain(store: UserStore): void {
  const r = store.journal.openAutomationRun(MAIL_FLOW);
  const w = r?.state === "running" ? store.journal.automationWait(r.id) : null;
  if (!r || !w || r.proposal || undoable(store, r.id)) return;
  const e = JSON.parse(w.execution) as Execution & { cuts?: number };
  // One it called since would be called again (AU-112).
  const known = new Set(Object.values(e.steps).flatMap((s) => s.called?.runs ?? []));
  if (
    store.journal
      .automationRunsInside(r.id)
      .some((x) => callerOf(x.id) === r.id && !known.has(x.id))
  )
    return;
  const cuts = (e.cuts ?? 0) + 1;
  if (cuts <= CUTS) store.journal.waitAutomationRunAgain(r.id, JSON.stringify({ ...e, cuts }));
}

/** The runs of «Leer correo» that wait for his answer, over the mails (by id) that `of` says. */
const mailWaitsOf = (store: UserStore, of: (mail: string) => boolean): AutomationRunRow[] =>
  store.journal.waitingAutomationRuns(MAIL_FLOW).filter((r) => {
    const id = (JSON.parse(r.fields) as { id?: unknown }).id;
    return typeof id === "string" && of(id);
  });
/** The runs of «Leer correo» over one of `mails` that wait for his answer. */
export const mailWaits = (store: UserStore, mails: ReadonlySet<string>): AutomationRunRow[] =>
  mailWaitsOf(store, (id) => mails.has(id));

/**
 * Puts away what «Leer correo» still asks of the invitation in a mail that was called off since (`off`, by its id):
 * answered, it would make a card of an event that is not. The other questions of its run go on waiting. How many.
 */
export function putAwayInvitations(
  store: UserStore,
  off: (mail: string) => boolean,
  now: number,
  zone: string,
): number {
  let n = 0;
  const { box } = laneOf(store).with ?? {};
  for (const r of mailWaitsOf(store, off)) {
    const w = store.journal.automationWait(r.id);
    const e = w && (JSON.parse(w.execution) as Execution);
    const arrows = docOf(store, r)?.arrows ?? [];
    for (const [step, ask] of e ? waitingAsks(e) : []) {
      const rows = arrows
        .filter((a) => a.to.step === step)
        .flatMap((a) => e?.steps[a.from.step]?.out[a.from.output] ?? []);
      if (ask.mode !== "perRow" || rows.length !== ask.questions.length) continue;
      rows.forEach((row, i) => {
        if (row.json.invitation !== true) return;
        const place = { automation: r.automation, run: r.id, step, i, answer: ask.answer };
        const hand = { ...scheduledHand(zone), now };
        const done = answerPlace(store, place, null, hand, box);
        if ("run" in done) n++;
      });
    }
  }
  return n;
}

/** Withdraws the questions of `mails`, which are to be read again: read twice, each would be asked twice. How many. */
export function withdrawMailWaits(store: UserStore, mails: ReadonlySet<string>, now: number) {
  const runs = mailWaits(store, mails);
  for (const r of runs) cancelWait(store, r, now);
  return runs.length;
}

/**
 * At start-up (AU-190, decision 12): every run still queued or running is closed as interrupted, saying the step
 * it was in; nothing is run again. Only one that a change started and was still queued stays (`queueKept`). What its finished steps saved stays, and is undone from it (AU-18). One that
 * waits for an answer is not cut (AU-203): it goes on waiting, and its cards stay.
 */
export function interruptRuns(store: UserStore, now = Date.now()): string[] {
  mailWaitsAgain(store);
  const ids = store.journal.interruptAutomationRuns(now, [CHANGE_TYPE, UPLOAD_TYPE]);
  // One that started alone counts as a failure of its streak (AU-102): it tells as one.
  for (const run of ids) {
    // Cut while it went on after a wait: its questions left go with it.
    endAskCards(store, run, "expired", now);
    // The conversation it was started from stops waiting for it.
    chatEnded(store, run, null);
    const notice = keepNotice(store, run);
    if (notice) told(store, { automation: notice.automation, run, state: "interrupted", notice });
    // What it had called and waits goes with it; the one that called it goes on, and what hears a failure starts, once
    // the scheduler ticks.
    leftInside(store, run, now);
    wakeCaller(store, run);
    tellFailure(store, run);
  }
  return ids;
}

/** A run of this automation, or not found. */
function runOf(store: UserStore, id: string, run: string): AutomationRunRow | null {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return null;
  const r = store.journal.automationRun(run);
  return r && r.automation === id ? r : null;
}

/** The title of a record, as the app names it: its type's title field. */
function titleOf(store: UserStore, entity: string): string {
  const e = store.get(entity);
  if (!e) return "";
  const def = store.schema().types[e.entity.type];
  const v = def ? e.entity.values[def.titleField] : undefined;
  return typeof v === "string" ? v : "";
}

/** A run and every run it called (AU-112): they are undone together. */
const wholeOf = (store: UserStore, run: string): string[] => [
  run,
  ...store.journal.automationRunsInside(run).map((r) => r.id),
];
/** Whether a run, or one it called, has something left to undo. */
export const undoable = (store: UserStore, run: string): boolean =>
  store.runUndoable(wholeOf(store, run));

/** The run of these that goes on now, as one called does while its caller waits: what it saves next would stay. */
const goingIn = (store: UserStore, whole: readonly string[]): string | undefined =>
  whole.find((x) => {
    const state = store.journal.automationRun(x)?.state;
    return state === "queued" || state === "running";
  });

/** Undoes all a run saved, with all the runs it called saved, or nothing: the refusal says why (AU-18). */
function undoAll(store: UserStore, r: AutomationRunRow, hand: Hand): RunRefusal | null {
  if (r.test) return { refused: "nothing" };
  const whole = wholeOf(store, r.id);
  const going = goingIn(store, whole);
  if (going) return { refused: "running", run: going };
  // Undoing one that waits cancels its wait (AU-203), whether or not it saved anything yet.
  const waiting = r.state === "waiting";
  if (r.undone !== null || !store.runUndoable(whole)) {
    if (!waiting) return { refused: "nothing" };
    cancelWait(store, r, hand.now);
    return null;
  }
  try {
    store.undoRun(whole, { actor: "user", device: hand.device });
  } catch (e) {
    if (e instanceof StoreError && e.code === "conflict" && e.target)
      return { refused: "changed", row: e.target, title: titleOf(store, e.target) };
    if (!(e instanceof StoreError && e.code === "undo")) throw e;
    // Nothing of it is left to undo (its rows were deleted for good, say): one that waits is cancelled all the same.
    if (!waiting) return { refused: "nothing" };
    cancelWait(store, r, hand.now);
    return null;
  }
  undone(store, whole, hand);
  if (waiting) cancelWait(store, r, hand.now);
  return null;
}

/** What goes with runs just undone: they say so, Boni learns of it, and what they proposed is no longer there to accept. */
function undone(store: UserStore, whole: readonly string[], hand: Hand): void {
  for (const run of whole) {
    const one = store.journal.automationRun(run);
    if (!one || one.undone !== null) continue;
    store.journal.setAutomationRunUndone(run, hand.now);
    // His hand undid it (a personal device: `undoAutomationRun`, `retryRun`): what it saved was wrong (AU-207).
    tellLearned(store, learnUndo(store, run, hand.now));
  }
  // What it still proposed goes with it: accepting it would save into a run undone (AU-193); each row's card of it
  // (AU-251) too, not only the one the run names.
  for (const run of whole) {
    const proposal = store.journal.automationRun(run)?.proposal;
    const named = proposal ? store.journal.proposal(proposal) : null;
    const cards =
      named && runRowOf(named) !== null ? store.journal.proposalsOf(named.run) : [named];
    for (const p of cards)
      if (p && store.journal.proposal(p.id)?.status === "pending")
        store.journal.setProposal(p.id, "stale", hand.now);
  }
}

/**
 * A turn of the conversation taken back with the runs it started (AU-142): all that it and they saved, in one
 * transaction or nothing, as a run is with the ones it called. Those that wait are cancelled, and what they proposed
 * goes. How many changes came back; null when none of its runs has anything to take back.
 */
export function undoWithTurn(
  store: UserStore,
  turn: string,
  runs: readonly string[],
  hand: Hand,
): number | RunRefusal | null {
  const rows = runs.flatMap((id) => {
    const r = store.journal.automationRun(id);
    return r && r.undone === null && !r.test ? [r] : [];
  });
  const whole = rows.flatMap((r) => wholeOf(store, r.id));
  const going = goingIn(store, whole);
  if (going) return { refused: "running", run: going };
  const waiting = rows.filter((r) => r.state === "waiting");
  const proposed = whole.some((id) => store.journal.automationRun(id)?.proposal);
  if (!waiting.length && !proposed && !(whole.length && store.runUndoable(whole))) return null;
  let n = 0;
  // The turn's own changes are tried first also when its runs saved nothing: refused, no question nor proposal goes.
  if (store.runUndoable([turn, ...whole]))
    try {
      n = store.undoRun([turn, ...whole], { actor: "user", device: hand.device }).length;
    } catch (e) {
      if (e instanceof StoreError && e.code === "conflict" && e.target)
        return { refused: "changed", row: e.target, title: titleOf(store, e.target) };
      if (!(e instanceof StoreError && e.code === "undo")) throw e;
    }
  undone(store, whole, hand);
  for (const r of waiting) cancelWait(store, r, hand.now);
  return n;
}

/**
 * «Deshacer lo que hizo» (AU-18, AU-100): all it saved, in one transaction, or nothing and why. With `wait`, «Cancelar la
 * espera» (AU-203): one that waits stops there, and what it saved stays, to be undone or not.
 */
export function undoAutomationRun(
  store: UserStore,
  id: string,
  run: string,
  hand: RunHand,
  o: { wait?: boolean } = {},
): { run: RunSummary } | RunRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const r = runOf(store, id, run);
  if (!r) return NOT_FOUND;
  if (o.wait) {
    if (r.test || r.state !== "waiting") return { refused: "not-waiting" };
    // The one it called goes on now: what it saves next would stay after saying that nothing more is done.
    const going = goingIn(store, wholeOf(store, r.id));
    if (going) return { refused: "running", run: going };
    cancelWait(store, r, hand.now);
  } else {
    const refused = undoAll(store, r, hand);
    if (refused) return refused;
  }
  return { run: summaryOf(store.journal.automationRun(run) as AutomationRunRow) };
}

/**
 * «Reintentar» and «Deshacer y reintentar» (AU-100): a new run by hand with that run's trigger and fields and the
 * version published now (`version`; `was`, the one it ran). A test is not retried. With `undo`, the run is undone
 * first, all or nothing. One that waits is cancelled once the new one started, or both would do what is left. What
 * refuses a start before anything (off, unpublished, a run in progress, a shared device) is checked before the undo, so
 * it undoes nothing; a refusal found only when the new run starts (its trigger's fields no longer valid, say) comes
 * after the undo, which stays. `once`: the app's word for it (once.ts), as `startRun`'s: sent again because its answer was
 * lost, it is the run it started.
 */
export async function retryRun(
  store: UserStore,
  id: string,
  run: string,
  o: { undo?: boolean; once?: string },
  hand: RunHand,
  box?: Box,
): Promise<Retried | RunRefusal | ServiceError> {
  if (!o.once) return repeat(store, id, run, o, hand, box);
  const r = await startedOnce(
    store,
    `${hand.device} ${id} ${run} ${o.once}`,
    () => repeat(store, id, run, o, hand, box),
    (a) => ("run" in a && typeof a.run === "object" ? a.run.id : null),
  );
  if (!("again" in r)) return r;
  const made = store.journal.automationRun(r.again);
  if (!made) return NOT_FOUND;
  const was = store.journal.automationRun(run)?.version ?? null;
  return { run: summaryOf(made), version: made.version ?? 0, was };
}
type Retried = { run: RunSummary; version: number; was: number | null };
async function repeat(
  store: UserStore,
  id: string,
  run: string,
  o: { undo?: boolean },
  hand: RunHand,
  box?: Box,
): Promise<Retried | RunRefusal | ServiceError> {
  const r = runOf(store, id, run);
  if (!r) return NOT_FOUND;
  if (r.test) return { refused: "test" };
  // With what started it forgotten (D-127), there is nothing to repeat it with.
  if (r.startedBy === FORGOTTEN) return { refused: "pruned" };
  const going = goingIn(store, wholeOf(store, r.id));
  if (going) return { refused: "running", run: going };
  // One that waits is run by the one that called it, which goes on with what it gives: run apart it would fail that one.
  const caller = r.state === "waiting" ? callerOf(r.id) : null;
  if (caller && store.journal.automationRun(caller)?.state === "waiting")
    return { refused: "running", run: caller };
  const no = cannotStart(store, id, hand, asksWeb(store, id, r.trigger));
  if (no) return no;
  const request = { trigger: r.trigger, fields: JSON.parse(r.fields) as Record<string, Cell> };
  // A mail's run (AU-220, AU-249) starts with that mail's row as Boni's code makes it, from outside, never with its
  // fields as if his hand had typed them; the mail gone, there is nothing to run it with.
  let row: BoniStart["row"] | null = null;
  if (mailTriggered(store, id, r.trigger)) {
    if (typeof request.fields.id !== "string") return NOT_FOUND;
    row = boniTestRow(store, id, BONI_TRIGGERS.mail, request.fields);
    if (!row) return NOT_FOUND;
  }
  const button = pageStartOf(store, r.id);
  const call = callStartOf(r);
  const failed = failedStartOf(r);
  const change = changeStartOf(r);
  const turn = turnStartOf(r);
  if (o.undo && r.undone === null && undoable(store, r.id)) {
    const refused = undoAll(store, r, hand);
    if (refused) return refused;
  }
  const started = await startRun(store, id, request, hand, {
    retryOf: r.id,
    ...(row ? { boni: { row } } : {}),
    // What a page's button passed is passed again as it was, with its label (AU-111); what he changed is counted from now,
    // and it is his press, whatever started that one.
    ...(button ? { page: { ...button, acts: true, ...nowOn(store, button.page) } } : {}),
    // It runs with that run's trigger data, so a branch over how it started goes the same way (AU-195).
    startedBy: STARTED_BY.find((x) => x === r.startedBy) ?? "user",
    // One that another called gets what it was given, with its labels; one a failure started, that failure; one a change
    // started, that row as it is now.
    ...(call ? { call: closedSince(store, r.at) ? closedCall(call) : call } : {}),
    ...(failed ? { failed } : {}),
    ...(change ? { change } : {}),
    // One the assistant started keeps the labels of what it was given; it is his press now, so it asks in the Bandeja.
    ...(turn ? { turn: { ...(closedSince(store, r.at) ? closedCall(turn) : turn), run: "" } } : {}),
    ...(box ? { box } : {}),
  });
  if ("refused" in started || isError(started)) return started;
  const was = store.journal.automationRun(r.id);
  if (was?.state === "waiting") cancelWait(store, was, hand.now);
  return {
    run: started.run,
    version: started.run.version ?? 0,
    was: r.version,
  };
}

/** What a call was given, closed to the models: he closed something since, and nothing says which of it that was (AU-166). */
const closedCall = <T extends Pick<CallStart, "label" | "fields">>(c: T): T => ({
  ...c,
  label: closedLabel(c.label),
  fields: Object.fromEntries(
    Object.entries(c.fields).map(([k, f]) => [k, { ...f, label: closedLabel(f.label) }]),
  ),
});

/** What the controls of a page hold now, for a run it starts again; nothing when the page went. */
const nowOn = (store: UserStore, page: string): Pick<PageStart, "now"> => {
  const p = getPage(store, page);
  return p ? { now: heldNow(controlsOf(p.spec.blocks)) } : {};
};

/** A page of an automation's runs (AU-99): 50, the newest first, by the index; no step and no row is read. */
export function runsOf(
  store: UserStore,
  id: string,
  q: { filter?: string; before?: string },
): { runs: RunSummary[]; next: string | null } | ServiceError {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  const filter = (q.filter ?? "all") as AutomationRunFilter;
  if (!["all", "failed", "tests"].includes(filter)) return BAD;
  const without = filter === "failed" ? notFailures(store, id) : undefined;
  const page = store.journal.automationRuns(id, {
    filter,
    ...(without ? { without } : {}),
    ...(q.before ? { before: q.before } : {}),
    limit: ROWS_PAGE + 1,
  });
  const held = heldOf(store, page);
  const runs = page.slice(0, ROWS_PAGE).map((r) => summaryOf(r, held));
  return { runs, next: page.length > ROWS_PAGE ? (runs.at(-1)?.id ?? null) : null };
}

/** The document a run ran: its version's, or a test's draft as it was. */
function docOf(store: UserStore, r: AutomationRunRow): Automation | null {
  if (r.doc) return parseAutomation(JSON.parse(r.doc));
  if (r.version === null) return null;
  const v = store.journal.automationVersion(r.automation, r.version);
  return v ? parseAutomation(JSON.parse(v.doc)) : null;
}

/** The records of a run's steps, by step id, without the one that holds what it asked. */
function stepsOf(store: UserStore, run: string): Map<string, RunRecord> {
  return new Map(
    store.journal
      .automationRunSteps(run)
      .filter((s) => s.step !== ASKED_STEP)
      .map((s) => [s.step, JSON.parse(s.record) as RunRecord]),
  );
}

/** The page a run opened last (AU-134), by its own steps or by the ones it called that ended well, in the order they ran. */
function pageOpenedBy(store: UserStore, run: string): string | undefined {
  let page: string | undefined;
  for (const s of stepsOf(store, run).values()) {
    if (s.pageOpen?.open) page = s.pageOpen.page;
    for (const x of s.called?.runs ?? [])
      if (store.journal.automationRun(x)?.state === "done") page = pageOpenedBy(store, x) ?? page;
  }
  return page;
}

/** One run (AU-99, AU-100): its summary, the version it ran, what it started with and each step's record. */
export function runView(
  store: UserStore,
  id: string,
  run: string,
):
  | {
      run: RunSummary;
      automation: Automation | null;
      trigger: string;
      fields: Record<string, Cell>;
      steps: Record<string, RunStepView>;
      undoable: boolean;
      wrote: boolean;
      published: number | null;
      /** Its proposal's state in the inbox (AU-193): waiting, accepted, rejected or no longer valid. */
      proposal: { id: string; status: string } | null;
      /** Its «Responder»'s reply, whole (AU-202). Absent when it gave none. */
      reply?: KeptReply;
      /** The runs its «Llamar automatización» made (AU-112), in order; theirs are in each. Absent with none. */
      called?: { run: string; automation: string; name: string; state: AutomationRunState }[];
      /** It waits, and «Cancelar la espera» stops it, whatever it saved before (`undoAutomationRun`, `wait`). */
      canStop?: true;
      /** The page for the app to open (AU-134): the last one it, or one it called, opened. Only once it ended well. */
      opens?: string;
      /** While it waits: it, or one it calls, may still open a page. */
      mayOpen?: true;
    }
  | ServiceError {
  const r = runOf(store, id, run);
  if (!r) return NOT_FOUND;
  const ended = r.state !== "queued" && r.state !== "running";
  const canUndo = !r.test && ended && r.undone === null && undoable(store, r.id);
  const reply = replyKept(store, r.id);
  const inside = store.journal
    .automationRunsInside(r.id)
    .filter((x) => callerOf(x.id) === r.id)
    .map((x) => ({
      run: x.id,
      automation: x.automation,
      name: store.journal.automationDraft(x.automation)?.name ?? "",
      state: x.state,
    }));
  const doc = docOf(store, r);
  // What it showed in a block, as his page says it (AU-134), as the test's.
  const steps = stepsOf(store, run);
  for (const s of steps.values())
    if (s.shown)
      s.shown = {
        ...s.shown,
        content: inHisWords(store, doc ?? undefined, s.shown.content).content,
      };
  const waiting = r.state === "waiting" && !r.test;
  const opens = r.state === "done" && !r.test ? pageOpenedBy(store, r.id) : undefined;
  return {
    run: summaryOf(r, heldOf(store, [r])),
    automation: doc,
    trigger: r.trigger,
    fields: JSON.parse(r.fields) as Record<string, Cell>,
    steps: Object.fromEntries(steps),
    undoable: canUndo,
    wrote: !r.test && wholeOf(store, r.id).some((x) => store.runOps(x).length > 0),
    ...(inside.length ? { called: inside } : {}),
    ...(waiting ? { canStop: true as const } : {}),
    ...(opens ? { opens } : {}),
    ...(waiting && doc && mayOpenPage(store, doc) ? { mayOpen: true as const } : {}),
    published: store.journal.automation(id)?.published ?? null,
    proposal: r.proposal
      ? { id: r.proposal, status: store.journal.proposal(r.proposal)?.status ?? "stale" }
      : null,
    ...(reply ? { reply } : {}),
  };
}

type StoredRow = {
  json: Record<string, Cell>;
  label: RowView["label"];
  fields?: Record<string, { label: RowView["label"] }>;
};
const viewOfRow = (k: StoredRow): RowView => ({
  json: k.json,
  label: k.label,
  ...(k.fields && Object.keys(k.fields).length
    ? { fields: Object.fromEntries(Object.entries(k.fields).map(([f, l]) => [f, l.label])) }
    : {}),
});

/**
 * «Ver todo» of what a run asked (AU-193): its rows as its card in the inbox paints them, 50 at a time from `offset`,
 * with how many it asked; of a run of this automation only.
 */
export function runAsked(
  store: UserStore,
  id: string,
  run: string,
  offset: number,
): { asked: AskedView[]; total: number } | ServiceError {
  if (!runOf(store, id, run)) return NOT_FOUND;
  if (!Number.isInteger(offset) || offset < 0) return BAD;
  return askedOf(store, run, offset) ?? NOT_FOUND;
}

/** Some rows of one step of a run (AU-99): of one of its outputs, or of what came in by one input, a page at a time. */
export function runRows(
  store: UserStore,
  id: string,
  run: string,
  at: { step: string; side: string; name: string; offset: number },
): { rows: RowView[]; total: number } | ServiceError {
  const r = runOf(store, id, run);
  if (!r) return NOT_FOUND;
  if ((at.side !== "in" && at.side !== "out") || !Number.isInteger(at.offset) || at.offset < 0)
    return BAD;
  const steps = stepsOf(store, run);
  const mine = steps.get(at.step);
  if (!mine) return NOT_FOUND;
  if (at.side === "out") {
    if (!(at.name in mine.out)) return BAD;
    const rows = store.journal.automationRunRows(run, at.step, at.name, at.offset, ROWS_PAGE);
    return { rows: (rows as StoredRow[]).map(viewOfRow), total: mine.out[at.name] ?? 0 };
  }
  if (!(at.name in mine.in)) return BAD;
  const a = docOf(store, r);
  if (!a) return NOT_FOUND;
  let order: string[];
  try {
    order = executionOrder(a, r.trigger);
  } catch {
    return BAD;
  }
  const parts = arrowsInto(a, order, at.step, at.name).map((arrow) => ({
    step: arrow.from.step,
    output: arrow.from.output,
    count: steps.get(arrow.from.step)?.out[arrow.from.output] ?? 0,
  }));
  const out: StoredRow[] = [];
  let seen = 0;
  for (const p of parts) {
    if (out.length >= ROWS_PAGE) break;
    const from = Math.max(0, at.offset + out.length - seen);
    if (from < p.count)
      out.push(
        ...(store.journal.automationRunRows(
          run,
          p.step,
          p.output,
          from,
          ROWS_PAGE - out.length,
        ) as StoredRow[]),
      );
    seen += p.count;
  }
  return { rows: out.map(viewOfRow), total: parts.reduce((n, p) => n + p.count, 0) };
}

/** The pins of the draft as the editor shows them, with the draft's prints of now. */
function pinsNow(store: UserStore, id: string): Record<string, PinView> | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const kept = keptTests(store, id);
  const tested = testedFields(store, o.automation, kept);
  return pinsView(store, id, o.automation, stepPrints(o.automation, tested, sha256), tested);
}

/**
 * «Fijar» (AU-93): pins the last tested output of a step on the draft, each row with its label; without a test of
 * it that ended done, `untested`. Pins live beside the draft, never in a version: a real run has none.
 */
export function pinStep(
  store: UserStore,
  id: string,
  step: string,
  hand: RunHand,
): { pins: Record<string, PinView> } | RunRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  if (!o.automation.steps.some((s) => s.id === step)) return NOT_FOUND;
  const t = keptTests(store, id).get(step);
  if (t?.kept.state !== "done") return { refused: "untested" };
  const rows: Record<string, string[]> = {};
  for (const [output, n] of Object.entries(t.kept.out))
    rows[output] = store.journal
      .automationTestRows(id, step, output, 0, n)
      .map((r) => JSON.stringify(r));
  store.journal.pinAutomationStep({
    id,
    step,
    print: t.print,
    at: t.at,
    record: t.record,
    rows,
  });
  const pins = pinsNow(store, id);
  return isError(pins) ? pins : { pins };
}

/** Releases a pin (AU-93): the next test runs the step again. */
export function unpinStep(
  store: UserStore,
  id: string,
  step: string,
  hand: RunHand,
): { pins: Record<string, PinView> } | RunRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  if (!open(store, id)) return NOT_FOUND;
  store.journal.unpinAutomationStep(id, step);
  const pins = pinsNow(store, id);
  return isError(pins) ? pins : { pins };
}

/**
 * «Abrir en el editor con estos datos» (AU-100): pins on the draft the output the trigger gave in that run, so the
 * next «Probar» starts from it (AU-93). A test has it too. The draft must still have that trigger.
 */
export function pinFromRun(
  store: UserStore,
  id: string,
  run: string,
  hand: RunHand,
): { pins: Record<string, PinView>; trigger: string } | RunRefusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const r = runOf(store, id, run);
  if (!r) return NOT_FOUND;
  if (r.pruned !== null || r.startedBy === FORGOTTEN) return { refused: "pruned" };
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const output = triggerOutput(o.automation, r.trigger);
  const record = stepsOf(store, run).get(r.trigger);
  if (!output || !record) return NOT_FOUND;
  const rows: Record<string, string[]> = {};
  for (const [name, n] of Object.entries(record.out))
    rows[name] = store.journal
      .automationRunRows(run, r.trigger, name, 0, n)
      .map((x) => JSON.stringify(x));
  const [first] = store.journal.automationRunRows(run, r.trigger, output, 0, 1) as StoredRow[];
  const tested = testedFields(store, o.automation, keptTests(store, id));
  const { writes: _w, ...rest } = record;
  store.journal.pinAutomationStep({
    id,
    step: r.trigger,
    print: triggerPrint(o.automation, tested, r.trigger, first?.json ?? {}, sha256),
    at: r.started ?? r.at,
    record: JSON.stringify({ ...rest, wouldWrite: 0, trigger: r.trigger }),
    rows,
  });
  const pins = pinsNow(store, id);
  return isError(pins) ? pins : { pins, trigger: r.trigger };
}
