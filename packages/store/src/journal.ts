import { createHash } from "node:crypto";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { QUARTER } from "./audit.ts";
import { type AutomationPackagesJournal, automationPackagesJournal } from "./automationPackages.ts";
import { type AutomationRunsJournal, automationRunsJournal } from "./automationRuns.ts";
import { type AutomationsJournal, automationsJournal } from "./automations.ts";
import { type ConversionsJournal, conversionsJournal, NOT_CONVERTED_SQL } from "./conversions.ts";
import { type PageShownJournal, pageShownJournal } from "./pageShown.ts";
import { type SavedFunctionsJournal, savedFunctionsJournal } from "./savedFunctions.ts";

/**
 * The agent's journal in the user's database (docs/nucleo.md, 7.6 and 7.7): runs and what each step
 * decided (with the rule), every model call in full, the proposals inbox, the confirmations (bound to
 * a hash of the resolved arguments, used once, expiring) and the daily budgets of background work.
 * Plain records: what they mean is the agent's (packages/agent); here they are only kept.
 */
export interface RunRow {
  id: string;
  turn: string | null;
  origin: string;
  device: string | null;
  status: string;
  plan: unknown;
  started: number;
  finished: number | null;
  /** The flow and the version it executed (docs/flujos.md), or null for a plan the planner or code made alone. */
  flow: string | null;
  flowVersion: number | null;
  /** The record that triggered it (a mail's id), bound to the plan as `$mail`. */
  input: string | null;
  /** An «accepted» run: the proposal it applied («¿De dónde viene?», docs/sistema.md §4.4); null before 2026-11-06. */
  proposal: string | null;
}
/**
 * What a run's plan says that Boni's «Ejecuciones» shows, kept beside the plan when it is written (task 168): the
 * reader of its first step, whether a step creates a record, and the record its first step reads (a mail's reading).
 */
export interface PlanGist {
  reader: string | null;
  creates: boolean;
  mail: string | null;
}
/** A run without its plan, read without reading the plan (`runsSince`). */
export type RunGist = Omit<RunRow, "plan"> & { gist: PlanGist | null };
/**
 * A plan's gist in SQL, from the plan's JSON in `x` (a column or a parameter): one definition for the migration that
 * fills it and the writes that keep it.
 */
export const gistSql = (x: string) =>
  `CASE WHEN json_valid(${x}) AND json_type(${x}, '$.steps') = 'array' THEN json_object(
     'reader', json_extract(${x}, '$.steps[0].reader'),
     'creates', instr(json_extract(${x}, '$.steps'), 'entities.create') > 0,
     'mail', CASE WHEN json_extract(${x}, '$.steps[0].tool') = 'entities.get'
       AND json_type(${x}, '$.steps[0].args.id.lit') = 'text' THEN json_extract(${x}, '$.steps[0].args.id.lit') END) END`;
/** Where a reader of the runs left off (`runsSince`): the last row it saw and the latest finish. */
export interface RunMark {
  rowid: number;
  finished: number;
}
/** A flow (docs/flujos.md): a plan with a trigger, kept as data; a row per version, the latest one is the flow. */
export interface FlowRow {
  id: string;
  version: number;
  name: string;
  /** What starts it: `{ created: "correo" }`, `{ schedule: "…" }`, `{ manual: true }`. */
  trigger: unknown;
  /** What the trigger binds to the plan by name (`$mail`, `$text`, `$guide`…), each with what it is. */
  inputs: unknown;
  plan: unknown;
  /** Where the user left each node (presentation only), or null. */
  layout: unknown | null;
  /** Who wrote this version: Boni's preset, the user, or an extension. */
  by: string;
  enabled: boolean;
  /** A hash of the plan: the same plan is not saved twice as two versions. */
  hash: string;
  created: number;
}
/**
 * A flow's draft (docs/flujos.md §6, decision 6): what the editor changed since the version it started from, kept
 * as he changes it so that leaving, closing the app or another device lose nothing. It is no version: no trigger,
 * run or assistant reads it; «Guardar» makes it one, «Descartar» drops it.
 */
export interface FlowDraftRow {
  id: string;
  /** The version it started from: «Guardar» is refused when another was saved since. */
  base: number;
  trigger: unknown;
  plan: unknown;
  /** The device that wrote it last. */
  device: string | null;
  updated: number;
}
export interface StepRow {
  run: string;
  seq: number;
  step: string;
  kind: string;
  decision: string;
  rule: string | null;
  detail: unknown;
  at: number;
}
export interface ModelCallRow {
  run: string;
  role: string;
  provider: string;
  model: string;
  promptHash: string;
  request: unknown;
  response: unknown;
  usage: unknown;
  at: number;
  /** The step of the run it answered in (a reader, the decider of a fill or a choice); none for the planner. */
  step?: string | null;
  /** It answered in place of the model chosen, whose provider refused the account (task 133): that one, and the code. */
  instead?: { of: string; why: string } | null;
}
export interface ProposalRow {
  id: string;
  run: string;
  tool: string;
  args: unknown;
  view: unknown;
  sources: string[];
  status: "pending" | "accepted" | "rejected" | "postponed" | "stale";
  created: number;
  decided: number | null;
  /** What the owner changed when accepting it (`{ type?: { from, to }, values?: { key: { from, to } } }`). */
  edits: ProposalEdits | null;
  /** What an earlier proposal of the same thread of mail said, when this one changed its day or hours (task 46). */
  before: ProposalBefore | null;
}
export interface ProposalBefore {
  /** The earlier proposal, now stale (or decided, when the owner had already taken it). */
  proposal: string;
  day: string | null;
  start: string | null;
  end: string | null;
}
export interface ProposalEdits {
  type?: { from: string; to: string };
  values?: Record<string, { from: unknown; to: unknown }>;
  /** The record the proposal went into instead of a new one («Es el mismo», task 58). */
  into?: string;
}
/**
 * A decision Boni took for the owner (docs/fiabilidad.md): in which area («choice», «fill», «mail.accept»…), what being
 * wrong costs, how sure it was (`p`), the way out it took, and, once the owner decided, whether it was right.
 */
export interface DecisionRow {
  id: string;
  run: string;
  area: string;
  cost: "A" | "B" | "C";
  p: number;
  outcome: "do" | "ask" | "nothing";
  /** What it was about (a field's key, a proposal's id), for linking the result. */
  detail: unknown;
  at: number;
  result: "right" | "wrong" | null;
  resultAt: number | null;
}
/** A question to the owner from a run with no turn of his (the panel of requests). */
export interface RequestRow {
  id: string;
  run: string;
  /** What the panel paints (the agent's `Pending` view, labelled values). */
  view: unknown;
  /** `cancelled`: its run was cancelled while it waited (decision 27 of docs/automatizaciones.md §10). */
  status: "pending" | "answered" | "expired" | "dismissed" | "cancelled";
  created: number;
  expires: number;
  decided: number | null;
  answer: unknown;
}
/** What model calls cost in a period, per role, provider and model (the «Modelos» page). */
export interface ModelCallUse {
  /** Its row in the journal: stable, for the collection's row id. */
  n: number;
  run: string;
  role: string;
  provider: string;
  model: string;
  input: number;
  output: number;
  /** US dollars; null when unknown. */
  cost: number | null;
  at: number;
}
export interface CallsByKindRow {
  role: string;
  provider: string;
  model: string;
  kind: string | null;
  calls: number;
  /** US dollars, of the calls whose cost is known. */
  cost: number;
  /** When the last of them was. */
  last: number;
}
export interface SpendRow {
  role: string;
  provider: string;
  model: string;
  calls: number;
  input: number;
  output: number;
  /** US dollars, of the calls whose cost is known. */
  cost: number;
  /** Calls with no known cost (an older call, a provider that does not say). */
  unpriced: number;
}
export interface ConfirmationRow {
  id: string;
  run: string;
  tool: string;
  hash: string;
  view: unknown;
  expires: number;
  used: number | null;
}

export interface Journal
  extends AutomationsJournal,
    AutomationRunsJournal,
    PageShownJournal,
    AutomationPackagesJournal,
    SavedFunctionsJournal,
    ConversionsJournal {
  startRun(
    r: Omit<
      RunRow,
      "finished" | "status" | "plan" | "flow" | "flowVersion" | "input" | "proposal"
    > &
      Partial<Pick<RunRow, "flow" | "flowVersion" | "input" | "proposal">>,
  ): void;
  finishRun(id: string, status: string, plan: unknown, at: number): void;
  setPlan(id: string, plan: unknown): void;
  run(id: string): RunRow | null;
  runs(limit?: number): RunRow[];
  /** Each run that started in the period, oldest first (the read-only collection «Ejecuciones»). */
  runsIn(from: number, to: number): RunRow[];
  /** How many runs started in the period, but those of `except` origin: counted, never read (task 108). */
  countRunsIn(from: number, to: number, except?: string): number;
  /** The flows (docs/flujos.md), each at its latest version, by name. */
  flows(): FlowRow[];
  /** A flow at its latest version, or at `version`. */
  flow(id: string, version?: number): FlowRow | null;
  /** Every version of a flow, the newest first. */
  flowVersions(id: string): FlowRow[];
  /** A new version of a flow (the first when it is new); the hash of its plan is computed here. */
  saveFlow(f: Omit<FlowRow, "version" | "hash">): FlowRow;
  /** Turns a flow on or off (its latest version). */
  setFlowEnabled(id: string, enabled: boolean): void;
  /** A flow the user deleted: out of the list, its versions kept for the runs that name them. */
  setFlowDeleted(id: string, deleted: boolean): void;
  /** A flow's draft, or null (task 80): only the editor reads it. */
  flowDraft(id: string): FlowDraftRow | null;
  /** Keeps a flow's draft, over the one it had. */
  saveFlowDraft(d: FlowDraftRow): void;
  /** Drops a flow's draft («Guardar» made it a version, or «Descartar»). */
  deleteFlowDraft(id: string): void;
  /** How many runs a flow had, and when the last started. */
  flowRuns(id: string): { runs: number; last: number | null };
  /** A flow's runs, the newest first, its tries («Probar») left out; every flow's when `id` is null. */
  runsOfFlow(id: string | null, limit: number): RunRow[];
  /** The steps of a flow's runs in a period, counted by step and decision. */
  stepCountsOf(
    flow: string,
    from: number,
    to: number,
  ): { step: string; decision: string; n: number }[];
  /**
   * The calls of tools with one effect that went through, by run and step: in the runs a period started, or in one
   * run. A call went through when it was allowed (or confirmed) and its tool did not refuse it afterwards (the tool's
   * error is the step's next line). Each line says its own tool's effect, so neither a step's name nor the version of
   * the flow matters. A «Probar» is no run of its flow (as in `stepCountsOf`): none of its calls, nor any line that
   * says it was only tried.
   */
  callsDone(
    effect: string,
    of: { from: number; to: number } | { run: string },
  ): { run: string; step: string; n: number }[];
  step(r: Omit<StepRow, "seq">): void;
  steps(run: string): StepRow[];
  /** Keeps a model call; gives its number (the audit's action refers to it). */
  modelCall(r: ModelCallRow): number;
  /** Whether a model answered a call of a run: none was made, or none came back, when it did not. */
  modelAnswered(run: string): boolean;
  modelCalls(run: string): ModelCallRow[];
  /** The models that answered in a run in place of the chosen ones (`ModelCallRow.instead`), each once, at most eight. */
  standIns(run: string): { model: string; of: string; why: string }[];
  /** One model call by its number (the audit's action names it). */
  modelCallById(id: number): ModelCallRow | null;
  addProposal(p: Omit<ProposalRow, "status" | "decided" | "edits" | "before">): void;
  proposal(id: string): ProposalRow | null;
  proposals(status?: ProposalRow["status"]): ProposalRow[];
  /** The proposals refused since `from`, newest first, at most `limit` (by `proposals_decided`: never every one). */
  rejectedSince(from: number, limit: number): ProposalRow[];
  /** How many proposals were made in the period, and how many of them were accepted: counted, never read. */
  countProposalsIn(from: number, to: number): { made: number; accepted: number };
  /** The proposals one run made, oldest first (its trace, task 52). */
  proposalsOf(run: string): ProposalRow[];
  /** How many proposals of each state every run made: one count, never the proposals themselves (task 43). */
  proposalCounts(): { run: string; status: ProposalRow["status"]; n: number }[];
  /** The pending proposals' ids in one string: cheap to compare every second (Boni Calendar polls it). */
  pendingKey(): string;
  setProposal(
    id: string,
    status: ProposalRow["status"],
    at: number,
    edits?: ProposalEdits | null,
  ): void;
  /** What an earlier proposal of the thread said before this one changed it (null: nothing). */
  setProposalBefore(id: string, before: ProposalBefore | null): void;
  /**
   * A decided proposal (accepted or rejected) waits again, as if the owner had not decided («Deshacer»); or one a correction
   * left stale, when the plan that took its turn back stopped after (task 120).
   */
  reopenProposal(id: string): void;
  /** A run's decisions judged no more (its proposal was taken back): the owner's next decision judges them. */
  unjudge(run: string): void;
  addConfirmation(c: Omit<ConfirmationRow, "used">): void;
  confirmation(id: string): ConfirmationRow | null;
  /** Marks it used; false when it was used already, expired or is not that hash. */
  useConfirmation(id: string, hash: string, at: number): boolean;
  addRequest(r: Omit<RequestRow, "status" | "decided" | "answer">): void;
  request(id: string): RequestRow | null;
  requests(status?: RequestRow["status"]): RequestRow[];
  setRequest(id: string, status: RequestRow["status"], at: number, answer?: unknown): void;
  addDecision(d: Omit<DecisionRow, "result" | "resultAt">): void;
  /** What came of a decision, once the owner decided (the first result stays). */
  setDecisionResult(id: string, result: "right" | "wrong", at: number): void;
  /**
   * What came of it, again: where the last of the owner's acts is what counts (AU-207: a proposal accepted and then
   * undone or corrected is one decision, wrong). Only `right` to `wrong`, or a first result: never back to `right`.
   */
  reviseDecision(id: string, result: "wrong", at: number): void;
  /** A decision waits for its result again: the owner took back what he answered. */
  unjudgeDecision(id: string): void;
  /** The decisions of the areas that start with `prefix`, taken from `since` on, oldest first (by `decisions_at`). */
  decisionsSince(prefix: string, since: number): DecisionRow[];
  /** A run's decisions, oldest first (to link what the owner decided of its proposal). */
  decisionsOf(run: string): DecisionRow[];
  /** An area's last decisions, newest last (the Registro's counts; an area's thresholds and «Solo»). */
  decisions(area: string, limit?: number): DecisionRow[];
  /**
   * The results of an area's last judged decisions (a result given), taken after `after`, newest last: what a count
   * reads when many of the newest still wait for theirs (an hourly «Sí» judged 7 days later, AU-207), by
   * `decisions_area`. Only the result: the Bandeja reads one area after another (A-15).
   */
  judgedResults(area: string, limit: number, after?: number): ("right" | "wrong")[];
  /** The areas with any decision, by name. */
  decisionAreas(): string[];
  /** Model calls from `from` to `to` (ms), grouped by role, provider and model. */
  spending(from: number, to: number): SpendRow[];
  /** The calls of a period by role, model and the reader the request names (null before 0.8.103): «Modelos» (task 59b). */
  callsByKind(from: number, to: number): CallsByKindRow[];
  /** The steps of a period, counted by kind and decision; `turns` only: of runs the user asked for. */
  stepCounts(
    from: number,
    to: number,
    o?: { turns?: boolean },
  ): { kind: string; decision: string; n: number }[];
  /** The proposals made in a period, and those decided in it by what was decided. */
  proposalsMade(from: number, to: number): number;
  proposalsDecided(from: number, to: number): Record<string, number>;
  /** The proposal accepted closest to `at`, within `ms`: what an «accepted» run applied when it did not keep it (its
   * run starts as the proposal is decided). */
  proposalAcceptedNear(at: number, ms: number): ProposalRow | null;
  /** The runs that applied a proposal accepted at `decided`, by the index of when they started. */
  runsAccepting(id: string, decided: number): string[];
  /** The proposals decided in a period, by the run that made them and what was decided (whose decisions teach). */
  proposalsDecidedByRun(from: number, to: number): { run: string; status: string; n: number }[];
  /** A flow's model calls of a period by the step they answered in, with their cost (US dollars); no dry runs. */
  callsByStep(
    flow: string,
    from: number,
    to: number,
  ): { step: string; calls: number; cost: number }[];
  /**
   * The proposals made in a period by their run, the collection they propose in (its key, as the tool's arguments
   * say it) and what became of them (the map's arrows: each run's owner, a flow or the conversation, says whose).
   */
  proposalsByRun(
    from: number,
    to: number,
  ): { run: string; type: string | null; status: string; n: number }[];
  /** Each model call in a period (oldest first): what Boni shows as its read-only collection «Llamadas a modelos». */
  modelCallsIn(from: number, to: number): ModelCallUse[];
  /**
   * The model calls recorded after the one numbered `n` (`ModelCallUse.n`), in the order they were recorded: a reader
   * that keeps the calls reads only the new ones (task 173, A-49: «Llamadas a modelos» read the window's calls on
   * every rebuild). Calls are never changed once recorded.
   */
  modelCallsAfter(n: number): ModelCallUse[];
  /** The last model call's number (0 with none): it changes whenever one is recorded. */
  lastModelCall(): number;
  /** A fingerprint of the runs: it changes when one starts or finishes. Two index lookups, never the runs (A-47). */
  lastRun(): number;
  /**
   * The runs that started or finished after `mark`, those still going and those of `ids`, with the mark to ask from
   * next time (`{ rowid: 0, finished: 0 }`: every run). Their gists, never their plans: the plan is the table's last
   * column, so nothing before it is read with it (A-47). A reader that keeps the runs reads only what changed (task
   * 168: Boni's own records read a year of runs, plans included, every time one was recorded).
   */
  runsSince(mark: RunMark, ids?: string[]): { runs: RunGist[]; mark: RunMark };
  /**
   * The runs started in a period with their gists, never their plans (`runsIn` without the plan: task 173, A-49): what
   * Boni's map and the diagnosis count, a year of runs at a time.
   */
  gistsIn(from: number, to: number): RunGist[];
  /** How many runs there are and their plans' bytes, from each row's header (the plans not read): `diagnose`. */
  planBytes(): { runs: number; bytes: number };
  /**
   * The plans of the conversation's turns started in a period, one at a time as they are read (AU-256, `diagnose`):
   * runs of origin `turn` with no flow (a page's chat and a flow by hand have one) and a plan. Nothing else of the run
   * is read, and no plan is kept after its turn of the loop.
   */
  turnPlans(from: number, to: number): Iterable<{ id: string; plan: unknown }>;
  /** Their cost per day ("YYYY-MM-DD") as `dayOf` reads an instant (the account's zone), in dollars. */
  spendingByDay(
    from: number,
    to: number,
    dayOf: (ms: number) => string,
  ): { day: string; cost: number; byModel: Record<string, number> }[];
  /** A waiting run's state (the agent's, as JSON), kept so it survives a restart. */
  saveRunState(run: string, state: unknown, at: number): void;
  runState(run: string): unknown;
  /** Whether there was one: two servers over one store that drop the same, only one had it. */
  dropRunState(run: string): boolean;
  /** The states kept before `at`: nobody answered them in their days. */
  runStatesBefore(at: number): string[];
  /** How much of a daily budget (`key`, e.g. "reader" or "reader:<sender>") was spent on `day`. */
  spent(day: string, key: string): number;
  spend(day: string, key: string, n: number): void;
}

/**
 * Each step's model calls of a flow in a period (the map, a flow's page): the flow's runs of the period by their index
 * (flow, started), then their calls by `model_calls_step`, which covers what is summed, so no row with a model's
 * texts is read (A-15). Its query plan is checked in `journal.test.ts`.
 */
export const CALLS_BY_STEP = `SELECT c.step AS step, count(*) AS calls, sum(coalesce(json_extract(c.usage, '$.cost'), 0)) AS cost
  FROM runs r JOIN model_calls c ON c.run = r.id
  WHERE r.flow = ? AND r.started >= ? AND r.started < ? AND r.origin != 'test' AND c.step IS NOT NULL
  GROUP BY c.step`;

const j = (v: unknown) => JSON.stringify(v ?? null);
const p = (s: unknown) => (typeof s === "string" ? JSON.parse(s) : null);

export function openJournal(db: DatabaseSync): Journal {
  const runOf = (r: Record<string, unknown>): RunRow => ({
    id: r.id as string,
    turn: (r.turn as string | null) ?? null,
    origin: r.origin as string,
    device: (r.device as string | null) ?? null,
    status: r.status as string,
    plan: p(r.plan),
    started: r.started as number,
    finished: (r.finished as number | null) ?? null,
    flow: (r.flow as string | null) ?? null,
    flowVersion: (r.flow_version as number | null) ?? null,
    input: (r.input as string | null) ?? null,
    proposal: (r.proposal as string | null) ?? null,
  });
  /** A run read with its gist and without its plan (`runsSince`, `gistsIn`). */
  const gistRun = (r: Record<string, unknown>): RunGist => {
    const { plan: _, ...run } = runOf(r);
    const g = p(r.gist) as { reader?: unknown; creates?: unknown; mail?: unknown } | null;
    return {
      ...run,
      gist: g && {
        reader: typeof g.reader === "string" ? g.reader : null,
        creates: !!g.creates,
        mail: typeof g.mail === "string" ? g.mail : null,
      },
    };
  };
  const callUse = (r: Record<string, unknown>): ModelCallUse => ({
    n: Number(r.n),
    run: r.run as string,
    role: r.role as string,
    provider: r.provider as string,
    model: r.model as string,
    input: Number(r.input),
    output: Number(r.output),
    cost: r.cost === null ? null : Number(r.cost),
    at: Number(r.at),
  });
  const flowOf = (r: Record<string, unknown>): FlowRow => ({
    id: r.id as string,
    version: Number(r.version),
    name: r.name as string,
    trigger: p(r.trigger),
    inputs: p(r.inputs) ?? [],
    plan: p(r.plan),
    layout: p(r.layout),
    by: r.by as string,
    enabled: Number(r.enabled) === 1,
    hash: r.hash as string,
    created: Number(r.created),
  });
  const proposalOf = (r: Record<string, unknown>): ProposalRow => ({
    id: r.id as string,
    run: r.run as string,
    tool: r.tool as string,
    args: p(r.args),
    view: p(r.view),
    sources: p(r.sources) ?? [],
    status: r.status as ProposalRow["status"],
    created: r.created as number,
    decided: (r.decided as number | null) ?? null,
    edits: p(r.edits),
    before: p(r.before),
  });
  const requestOf = (r: Record<string, unknown>): RequestRow => ({
    id: r.id as string,
    run: r.run as string,
    view: p(r.view),
    status: r.status as RequestRow["status"],
    created: r.created as number,
    expires: r.expires as number,
    decided: (r.decided as number | null) ?? null,
    answer: p(r.answer),
  });
  // Prepared once: the Bandeja and the daily pass read one area after another (A-15).
  let judged: StatementSync | undefined;
  const judgedQuery = (): StatementSync => {
    if (!judged)
      judged = db.prepare(
        "SELECT result FROM decisions WHERE area = ? AND at > ? AND result IS NOT NULL ORDER BY at DESC, rowid DESC LIMIT ?",
      );
    return judged;
  };
  const decisionOf = (r: Record<string, unknown>): DecisionRow => ({
    id: r.id as string,
    run: r.run as string,
    area: r.area as string,
    cost: r.cost as DecisionRow["cost"],
    p: r.p as number,
    outcome: r.outcome as DecisionRow["outcome"],
    detail: p(r.detail),
    at: r.at as number,
    result: (r.result as DecisionRow["result"]) ?? null,
    resultAt: (r.result_at as number | null) ?? null,
  });
  return {
    ...automationsJournal(db),
    ...automationRunsJournal(db),
    ...pageShownJournal(db),
    ...automationPackagesJournal(db),
    ...savedFunctionsJournal(db),
    ...conversionsJournal(db),
    addDecision: (d) =>
      void db
        .prepare(
          "INSERT INTO decisions (id, run, area, cost, p, outcome, detail, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(d.id, d.run, d.area, d.cost, d.p, d.outcome, j(d.detail), d.at),
    setDecisionResult: (id, result, at) =>
      void db
        .prepare("UPDATE decisions SET result = ?, result_at = ? WHERE id = ? AND result IS NULL")
        .run(result, at, id),
    reviseDecision: (id, result, at) =>
      void db
        .prepare(
          "UPDATE decisions SET result = ?, result_at = ? WHERE id = ? AND (result IS NULL OR result = 'right')",
        )
        .run(result, at, id),
    unjudgeDecision: (id) =>
      void db.prepare("UPDATE decisions SET result = NULL, result_at = NULL WHERE id = ?").run(id),
    decisionsSince: (prefix, since) =>
      (
        db
          .prepare(
            "SELECT * FROM decisions WHERE at >= ? AND substr(area, 1, ?) = ? ORDER BY at, rowid",
          )
          .all(since, prefix.length, prefix) as Record<string, unknown>[]
      ).map(decisionOf),
    decisionsOf: (run) =>
      (
        db.prepare("SELECT * FROM decisions WHERE run = ? ORDER BY at, rowid").all(run) as Record<
          string,
          unknown
        >[]
      ).map(decisionOf),
    decisionAreas: () =>
      (
        db.prepare("SELECT DISTINCT area FROM decisions ORDER BY area").all() as { area: string }[]
      ).map((r) => r.area),
    decisions: (area, limit = 200) =>
      (
        db
          .prepare(
            "SELECT * FROM (SELECT *, rowid AS seq FROM decisions WHERE area = ? ORDER BY at DESC, rowid DESC LIMIT ?) ORDER BY at, seq",
          )
          .all(area, limit) as Record<string, unknown>[]
      ).map(decisionOf),
    judgedResults: (area, limit, after = 0) =>
      (judgedQuery().all(area, after, limit) as { result: "right" | "wrong" }[])
        .map((r) => r.result)
        .reverse(),
    startRun: (r) =>
      void db
        .prepare(
          "INSERT INTO runs (id, turn, origin, device, status, started, flow, flow_version, input, proposal) VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?)",
        )
        .run(
          r.id,
          r.turn,
          r.origin,
          r.device,
          r.started,
          r.flow ?? null,
          r.flowVersion ?? null,
          r.input ?? null,
          r.proposal ?? null,
        ),
    flows: () =>
      (
        db
          .prepare(
            `SELECT f.* FROM flows f
             JOIN (SELECT id, max(version) AS version FROM flows GROUP BY id) l
               ON l.id = f.id AND l.version = f.version
             WHERE f.deleted = 0 AND ${NOT_CONVERTED_SQL}
             ORDER BY f.name, f.id`,
          )
          .all() as Record<string, unknown>[]
      ).map(flowOf),
    flow: (id, version) => {
      const r = (
        version === undefined
          ? db.prepare("SELECT * FROM flows WHERE id = ? ORDER BY version DESC LIMIT 1").get(id)
          : db.prepare("SELECT * FROM flows WHERE id = ? AND version = ?").get(id, version)
      ) as Record<string, unknown> | undefined;
      return r ? flowOf(r) : null;
    },
    flowVersions: (id) =>
      (
        db.prepare("SELECT * FROM flows WHERE id = ? ORDER BY version DESC").all(id) as Record<
          string,
          unknown
        >[]
      ).map(flowOf),
    saveFlow: (f) => {
      const version =
        Number(
          (
            db
              .prepare("SELECT coalesce(max(version), 0) AS v FROM flows WHERE id = ?")
              .get(f.id) as {
              v: number;
            }
          ).v,
        ) + 1;
      const hash = createHash("sha256").update(j(f.plan)).digest("hex").slice(0, 16);
      db.prepare(
        `INSERT INTO flows (id, version, name, trigger, inputs, plan, layout, by, enabled, hash, created)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        f.id,
        version,
        f.name,
        j(f.trigger),
        j(f.inputs),
        j(f.plan),
        f.layout === null || f.layout === undefined ? null : j(f.layout),
        f.by,
        f.enabled ? 1 : 0,
        hash,
        f.created,
      );
      return { ...f, layout: f.layout ?? null, version, hash };
    },
    setFlowDeleted: (id, deleted) =>
      void db.prepare("UPDATE flows SET deleted = ? WHERE id = ?").run(deleted ? 1 : 0, id),
    setFlowEnabled: (id, enabled) =>
      void db
        .prepare(
          "UPDATE flows SET enabled = ? WHERE id = ? AND version = (SELECT max(version) FROM flows WHERE id = ?)",
        )
        .run(enabled ? 1 : 0, id, id),
    flowDraft: (id) => {
      const r = db.prepare("SELECT * FROM flow_drafts WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
      return r
        ? {
            id: r.id as string,
            base: Number(r.base),
            trigger: p(r.trigger),
            plan: p(r.plan),
            device: (r.device as string | null) ?? null,
            updated: Number(r.updated),
          }
        : null;
    },
    saveFlowDraft: (d) =>
      void db
        .prepare(
          `INSERT INTO flow_drafts (id, base, trigger, plan, device, updated) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET base = excluded.base, trigger = excluded.trigger, plan = excluded.plan,
             device = excluded.device, updated = excluded.updated`,
        )
        .run(d.id, d.base, j(d.trigger), j(d.plan), d.device, d.updated),
    deleteFlowDraft: (id) => void db.prepare("DELETE FROM flow_drafts WHERE id = ?").run(id),
    flowRuns: (id) => {
      const r = db
        .prepare(
          "SELECT count(*) AS n, max(started) AS last FROM runs WHERE flow = ? AND origin != 'test'",
        )
        .get(id) as { n: number; last: number | null };
      return { runs: Number(r.n), last: r.last === null ? null : Number(r.last) };
    },
    runsOfFlow: (id, limit) =>
      (id === null
        ? db
            .prepare(
              "SELECT * FROM runs WHERE flow IS NOT NULL AND origin != 'test' ORDER BY started DESC, rowid DESC LIMIT ?",
            )
            .all(limit)
        : db
            .prepare(
              "SELECT * FROM runs WHERE flow = ? AND origin != 'test' ORDER BY started DESC, rowid DESC LIMIT ?",
            )
            .all(id, limit)
      ).map(runOf),
    stepCountsOf: (flow, from, to) =>
      (
        db
          .prepare(
            `SELECT s.step, s.decision, count(*) AS n FROM run_steps s JOIN runs r ON r.id = s.run
             WHERE r.flow = ? AND r.started >= ? AND r.started < ? AND r.origin != 'test'
             GROUP BY s.step, s.decision`,
          )
          .all(flow, from, to) as { step: string; decision: string; n: number }[]
      ).map((r) => ({ step: r.step, decision: r.decision, n: Number(r.n) })),
    // The runs first, then each one's own lines by their key (`CROSS JOIN` keeps that order): left to itself SQLite
    // read the whole journal for a week's runs (55 ms against 4 with 40,000 runs and 181,000 lines, 2026-11-11).
    callsDone: (effect, of) =>
      (
        db
          .prepare(
            `SELECT s.run AS run, s.step AS step, count(*) AS n FROM runs r CROSS JOIN run_steps s ON s.run = r.id
             WHERE ${"run" in of ? "r.id = ?" : "r.started >= ? AND r.started < ?"} AND r.origin != 'test'
               AND s.kind = 'call' AND s.decision IN ('allow', 'confirmed')
               AND json_extract(s.detail, '$.effect') = ? AND json_extract(s.detail, '$.dry') IS NULL
               AND NOT EXISTS (
                 SELECT 1 FROM run_steps e
                 WHERE e.run = s.run AND e.seq = s.seq + 1 AND e.step = s.step AND e.kind = 'error'
                   AND json_extract(e.detail, '$.code') LIKE 'tool-%')
             GROUP BY s.run, s.step ORDER BY r.started, r.rowid, min(s.seq)`,
          )
          .all(...("run" in of ? [of.run] : [of.from, of.to]), effect) as {
          run: string;
          step: string;
          n: number;
        }[]
      ).map((r) => ({ run: r.run, step: r.step, n: Number(r.n) })),
    finishRun: (id, status, plan, at) =>
      void db
        .prepare(
          `UPDATE runs SET status = ?1, plan = ?2, gist = ${gistSql("?2")}, finished = ?3 WHERE id = ?4`,
        )
        .run(status, j(plan), at, id),
    setPlan: (id, plan) =>
      void db
        .prepare(`UPDATE runs SET plan = ?1, gist = ${gistSql("?1")} WHERE id = ?2`)
        .run(j(plan), id),
    run: (id) => {
      const r = db.prepare("SELECT * FROM runs WHERE id = ?").get(id);
      return r ? runOf(r) : null;
    },
    runs: (limit = 50) =>
      db.prepare("SELECT * FROM runs ORDER BY started DESC LIMIT ?").all(limit).map(runOf),
    countRunsIn: (from, to, except) =>
      Number(
        (
          db
            .prepare(
              "SELECT count(*) AS n FROM runs WHERE started >= ? AND started < ? AND origin IS NOT ?",
            )
            .get(from, to, except ?? null) as { n: number }
        ).n,
      ),
    runsIn: (from, to) =>
      db
        .prepare("SELECT * FROM runs WHERE started >= ? AND started < ? ORDER BY started, rowid")
        .all(from, to)
        .map(runOf),
    step: (r) => {
      const seq = (
        db
          .prepare("SELECT coalesce(max(seq), 0) + 1 AS n FROM run_steps WHERE run = ?")
          .get(r.run) as { n: number }
      ).n;
      db.prepare(
        "INSERT INTO run_steps (run, seq, step, kind, decision, rule, detail, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(r.run, seq, r.step, r.kind, r.decision, r.rule, j(r.detail), r.at);
    },
    steps: (run) =>
      db
        .prepare("SELECT * FROM run_steps WHERE run = ? ORDER BY seq")
        .all(run)
        .map((r) => ({
          run: r.run as string,
          seq: r.seq as number,
          step: r.step as string,
          kind: r.kind as string,
          decision: r.decision as string,
          rule: (r.rule as string | null) ?? null,
          detail: p(r.detail),
          at: r.at as number,
        })),
    modelCall: (r) =>
      Number(
        db
          .prepare(
            "INSERT INTO model_calls (run, role, provider, model, prompt_hash, request, response, usage, at, step, instead) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .run(
            r.run,
            r.role,
            r.provider,
            r.model,
            r.promptHash,
            j(r.request),
            j(r.response),
            j(r.usage),
            r.at,
            r.step ?? null,
            r.instead ? j(r.instead) : null,
          ).lastInsertRowid,
      ),
    standIns: (run) =>
      db
        .prepare(
          `SELECT DISTINCT model, instead FROM model_calls INDEXED BY model_calls_instead
           WHERE run = ? AND instead IS NOT NULL ORDER BY model, instead LIMIT 8`,
        )
        .all(run)
        .map((r) => ({
          model: r.model as string,
          ...(p(r.instead) as NonNullable<ModelCallRow["instead"]>),
        })),
    modelAnswered: (run) =>
      db
        .prepare(
          "SELECT 1 FROM model_calls WHERE run = ? AND json_extract(response, '$.error') IS NULL LIMIT 1",
        )
        .get(run) !== undefined,
    modelCalls: (run) =>
      db
        .prepare("SELECT * FROM model_calls WHERE run = ? ORDER BY rowid")
        .all(run)
        .map((r) => ({
          run: r.run as string,
          role: r.role as string,
          provider: r.provider as string,
          model: r.model as string,
          promptHash: r.prompt_hash as string,
          request: p(r.request),
          response: p(r.response),
          usage: p(r.usage),
          at: r.at as number,
          step: (r.step as string | null) ?? null,
          ...(r.instead ? { instead: p(r.instead) as ModelCallRow["instead"] } : {}),
        })),
    modelCallById: (id) => {
      const r = db.prepare("SELECT * FROM model_calls WHERE rowid = ?").get(id);
      return r
        ? {
            run: r.run as string,
            role: r.role as string,
            provider: r.provider as string,
            model: r.model as string,
            promptHash: r.prompt_hash as string,
            request: p(r.request),
            response: p(r.response),
            usage: p(r.usage),
            at: r.at as number,
            ...(r.instead ? { instead: p(r.instead) as ModelCallRow["instead"] } : {}),
          }
        : null;
    },
    addProposal: (x) =>
      void db
        .prepare(
          "INSERT INTO proposals (id, run, tool, args, view, sources, status, created) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
        )
        .run(x.id, x.run, x.tool, j(x.args), j(x.view), j(x.sources), x.created),
    proposal: (id) => {
      const r = db.prepare("SELECT * FROM proposals WHERE id = ?").get(id);
      return r ? proposalOf(r) : null;
    },
    proposals: (status) =>
      (status
        ? db.prepare("SELECT * FROM proposals WHERE status = ? ORDER BY created, id").all(status)
        : db.prepare("SELECT * FROM proposals ORDER BY created, id").all()
      ).map(proposalOf),
    rejectedSince: (from, limit) =>
      db
        .prepare(
          "SELECT * FROM proposals WHERE decided >= ? AND status = 'rejected' ORDER BY decided DESC, id LIMIT ?",
        )
        .all(from, limit)
        .map(proposalOf),
    countProposalsIn: (from, to) => {
      const r = db
        .prepare(
          `SELECT count(*) AS made, coalesce(sum(status = 'accepted'), 0) AS accepted FROM proposals
           WHERE created >= ? AND created < ?`,
        )
        .get(from, to) as { made: number; accepted: number };
      return { made: Number(r.made), accepted: Number(r.accepted) };
    },
    proposalsOf: (run) =>
      (
        db.prepare("SELECT * FROM proposals WHERE run = ? ORDER BY created, id").all(run) as Record<
          string,
          unknown
        >[]
      ).map(proposalOf),
    proposalCounts: () =>
      db.prepare("SELECT run, status, COUNT(*) AS n FROM proposals GROUP BY run, status").all() as {
        run: string;
        status: ProposalRow["status"];
        n: number;
      }[],
    pendingKey: () =>
      String(
        (
          db
            .prepare(
              "SELECT group_concat(id, ',') AS k FROM (SELECT id FROM proposals WHERE status = 'pending' ORDER BY id)",
            )
            .get() as { k: string | null }
        ).k ?? "",
      ),
    setProposal: (id, status, at, edits) =>
      void db
        .prepare("UPDATE proposals SET status = ?, decided = ?, edits = ? WHERE id = ?")
        .run(status, at, edits ? j(edits) : null, id),
    setProposalBefore: (id, before) =>
      void db
        .prepare("UPDATE proposals SET before = ? WHERE id = ?")
        .run(before ? j(before) : null, id),
    reopenProposal: (id) =>
      void db
        .prepare(
          "UPDATE proposals SET status = 'pending', decided = NULL, edits = NULL WHERE id = ? AND status IN ('accepted', 'rejected', 'stale')",
        )
        .run(id),
    unjudge: (run) =>
      void db
        .prepare("UPDATE decisions SET result = NULL, result_at = NULL WHERE run = ?")
        .run(run),
    addConfirmation: (c) =>
      void db
        .prepare(
          "INSERT INTO confirmations (id, run, tool, hash, view, expires) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(c.id, c.run, c.tool, c.hash, j(c.view), c.expires),
    confirmation: (id) => {
      const r = db.prepare("SELECT * FROM confirmations WHERE id = ?").get(id);
      return r
        ? {
            id: r.id as string,
            run: r.run as string,
            tool: r.tool as string,
            hash: r.hash as string,
            view: p(r.view),
            expires: r.expires as number,
            used: (r.used as number | null) ?? null,
          }
        : null;
    },
    useConfirmation: (id, hash, at) => {
      // This one waits for the disk, as others do not (A-60): after a power cut a spent «Sí» must not count again, when
      // what it let through may have left the server.
      db.exec("PRAGMA synchronous = FULL");
      try {
        return (
          db
            .prepare(
              "UPDATE confirmations SET used = ? WHERE id = ? AND hash = ? AND used IS NULL AND expires > ?",
            )
            .run(at, id, hash, at).changes > 0
        );
      } finally {
        db.exec("PRAGMA synchronous = NORMAL");
      }
    },
    addRequest: (r) =>
      void db
        .prepare(
          "INSERT INTO requests (id, run, view, status, created, expires) VALUES (?, ?, ?, 'pending', ?, ?)",
        )
        .run(r.id, r.run, j(r.view), r.created, r.expires),
    request: (id) => {
      const r = db.prepare("SELECT * FROM requests WHERE id = ?").get(id);
      return r ? requestOf(r) : null;
    },
    requests: (status) =>
      (status
        ? db.prepare("SELECT * FROM requests WHERE status = ? ORDER BY created, rowid").all(status)
        : db.prepare("SELECT * FROM requests ORDER BY created, rowid").all()
      ).map(requestOf),
    setRequest: (id, status, at, answer) =>
      void db
        .prepare("UPDATE requests SET status = ?, decided = ?, answer = ? WHERE id = ?")
        .run(status, at, answer === undefined ? null : j(answer), id),
    lastModelCall: () =>
      (db.prepare("SELECT coalesce(max(rowid), 0) AS n FROM model_calls").get() as { n: number }).n,
    // Each max its own subquery: SQLite finds a lone max at the end of an index, two in one SELECT scan the table.
    lastRun: () =>
      (
        db
          .prepare(
            `SELECT coalesce((SELECT max(rowid) FROM runs), 0)
               + coalesce((SELECT max(finished) FROM runs), 0) AS n`,
          )
          .get() as { n: number }
      ).n,
    planBytes: () => {
      const r = db
        .prepare("SELECT count(*) AS runs, coalesce(sum(octet_length(plan)), 0) AS bytes FROM runs")
        .get() as { runs: number; bytes: number };
      return { runs: Number(r.runs), bytes: Number(r.bytes) };
    },
    *turnPlans(from, to) {
      const rows = db
        .prepare(
          `SELECT id, plan FROM runs
           WHERE started >= ? AND started < ? AND origin = 'turn' AND flow IS NULL AND plan IS NOT NULL
           ORDER BY started, rowid`,
        )
        .iterate(from, to) as Iterable<{ id: string; plan: string }>;
      for (const r of rows) yield { id: r.id, plan: p(r.plan) };
    },
    runsSince: (mark, ids = []) => {
      // Index searches joined (MULTI-INDEX OR); an ORDER BY here makes SQLite read the runs whole in rowid order
      // instead, so the few rows are sorted here. A finish at the mark's own instant is read again: one row twice is
      // harmless, one missed is not.
      const rows = db
        .prepare(
          `SELECT rowid AS seq, id, turn, origin, device, status, started, finished, flow, flow_version, input, proposal,
             gist FROM runs
           WHERE rowid > ? OR finished >= ? OR finished IS NULL OR id IN (SELECT value FROM json_each(?))`,
        )
        .all(mark.rowid, mark.finished, JSON.stringify(ids))
        .sort((a, b) => Number(a.seq) - Number(b.seq));
      let { rowid, finished } = mark;
      for (const r of rows) {
        rowid = Math.max(rowid, Number(r.seq));
        if (r.finished !== null) finished = Math.max(finished, Number(r.finished));
      }
      return { runs: rows.map(gistRun), mark: { rowid, finished } };
    },
    gistsIn: (from, to) =>
      db
        .prepare(
          `SELECT id, turn, origin, device, status, started, finished, flow, flow_version, input, proposal, gist
           FROM runs WHERE started >= ? AND started < ? ORDER BY started, rowid`,
        )
        .all(from, to)
        .map(gistRun),
    modelCallsIn: (from, to) =>
      db
        .prepare(
          `SELECT rowid AS n, run, role, provider, model, at,
             coalesce(json_extract(usage, '$.input'), 0) AS input,
             coalesce(json_extract(usage, '$.output'), 0) AS output,
             json_extract(usage, '$.cost') AS cost
           FROM model_calls WHERE at >= ? AND at < ? ORDER BY at, rowid`,
        )
        .all(from, to)
        .map(callUse),
    modelCallsAfter: (n) =>
      db
        .prepare(
          `SELECT rowid AS n, run, role, provider, model, at,
             coalesce(json_extract(usage, '$.input'), 0) AS input,
             coalesce(json_extract(usage, '$.output'), 0) AS output,
             json_extract(usage, '$.cost') AS cost
           FROM model_calls WHERE rowid > ? ORDER BY rowid`,
        )
        .all(n)
        .map(callUse),
    spending: (from, to) =>
      db
        .prepare(
          `SELECT role, provider, model, count(*) AS calls,
             coalesce(sum(json_extract(usage, '$.input')), 0) AS input,
             coalesce(sum(json_extract(usage, '$.output')), 0) AS output,
             coalesce(sum(json_extract(usage, '$.cost')), 0) AS cost,
             sum(json_extract(usage, '$.cost') IS NULL) AS unpriced
           FROM model_calls WHERE at >= ? AND at < ?
           GROUP BY role, provider, model ORDER BY cost DESC, calls DESC`,
        )
        .all(from, to)
        .map((r) => ({
          role: r.role as string,
          provider: r.provider as string,
          model: r.model as string,
          calls: Number(r.calls),
          input: Number(r.input),
          output: Number(r.output),
          cost: Number(r.cost),
          unpriced: Number(r.unpriced),
        })),
    spendingByDay: (from, to, dayOf) => {
      const days = new Map<
        string,
        { day: string; cost: number; byModel: Record<string, number> }
      >();
      for (const r of db
        .prepare(
          // By quarters of an hour, the step of every zone's offset, then each quarter in its day.
          `SELECT at / ${QUARTER} AS q, model, coalesce(sum(json_extract(usage, '$.cost')), 0) AS cost
           FROM model_calls WHERE at >= ? AND at < ? GROUP BY q, model ORDER BY q`,
        )
        .all(from, to)) {
        const day = dayOf(Number(r.q) * QUARTER);
        const d = days.get(day) ?? { day, cost: 0, byModel: {} };
        const model = r.model as string;
        d.cost += Number(r.cost);
        d.byModel[model] = (d.byModel[model] ?? 0) + Number(r.cost);
        days.set(d.day, d);
      }
      return [...days.values()];
    },
    callsByKind: (from, to) =>
      db
        .prepare(
          `SELECT role, provider, model, json_extract(request, '$.kind') AS kind, count(*) AS calls,
             coalesce(sum(json_extract(usage, '$.cost')), 0) AS cost, max(at) AS last
           FROM model_calls WHERE at >= ? AND at < ? GROUP BY role, provider, model, kind`,
        )
        .all(from, to)
        .map((r) => ({
          role: r.role as string,
          provider: r.provider as string,
          model: r.model as string,
          kind: typeof r.kind === "string" ? r.kind : null,
          calls: Number(r.calls),
          cost: Number(r.cost),
          last: Number(r.last),
        })),
    stepCounts: (from, to, o = {}) =>
      db
        .prepare(
          o.turns
            ? `SELECT s.kind, s.decision, count(*) AS n FROM run_steps s JOIN runs r ON r.id = s.run
               WHERE s.at >= ? AND s.at < ? AND r.turn IS NOT NULL GROUP BY s.kind, s.decision`
            : `SELECT kind, decision, count(*) AS n FROM run_steps WHERE at >= ? AND at < ? GROUP BY kind, decision`,
        )
        .all(from, to)
        .map((r) => ({ kind: r.kind as string, decision: r.decision as string, n: Number(r.n) })),
    proposalsMade: (from, to) =>
      Number(
        (
          db
            .prepare("SELECT count(*) AS n FROM proposals WHERE created >= ? AND created < ?")
            .get(from, to) as { n: number }
        ).n,
      ),
    proposalsByRun: (from, to) =>
      db
        .prepare(
          // The collection's key: where it was accepted when the user moved it to another (`edits.type.to`), else
          // where it was proposed (the agent stores a labelled value: `values.type.value`).
          `SELECT run, coalesce(
               CASE WHEN status = 'accepted' THEN json_extract(edits, '$.type.to') END,
               json_extract(args, '$.values.type.value'), json_extract(args, '$.values.type')) AS type,
             status, count(*) AS n
           FROM proposals WHERE created >= ? AND created < ? GROUP BY run, type, status`,
        )
        .all(from, to)
        .map((r) => ({
          run: r.run as string,
          type: typeof r.type === "string" ? r.type : null,
          status: r.status as string,
          n: Number(r.n),
        })),
    runsAccepting: (id, decided) =>
      db
        .prepare(
          "SELECT id FROM runs WHERE started BETWEEN ? AND ? AND origin = 'accepted' AND proposal = ?",
        )
        .all(decided - 2000, decided + 2000, id)
        .map((r) => r.id as string),
    proposalAcceptedNear: (at, ms) => {
      const r = db
        .prepare(
          "SELECT * FROM proposals WHERE status = 'accepted' AND decided BETWEEN ? AND ? ORDER BY abs(decided - ?), decided, id LIMIT 1",
        )
        .get(at - ms, at + ms, at) as Record<string, unknown> | undefined;
      return r ? proposalOf(r) : null;
    },
    callsByStep: (flow, from, to) =>
      db
        .prepare(CALLS_BY_STEP)
        .all(flow, from, to)
        .map((r) => ({ step: r.step as string, calls: Number(r.calls), cost: Number(r.cost) })),
    proposalsDecidedByRun: (from, to) =>
      db
        .prepare(
          "SELECT run, status, count(*) AS n FROM proposals WHERE decided >= ? AND decided < ? GROUP BY run, status",
        )
        .all(from, to)
        .map((r) => ({ run: r.run as string, status: r.status as string, n: Number(r.n) })),
    proposalsDecided: (from, to) =>
      Object.fromEntries(
        (
          db
            .prepare(
              "SELECT status, count(*) AS n FROM proposals WHERE decided >= ? AND decided < ? GROUP BY status",
            )
            .all(from, to) as { status: string; n: number }[]
        ).map((r) => [r.status, Number(r.n)]),
      ),
    saveRunState: (run, state, at) =>
      void db
        .prepare(
          "INSERT INTO waiting_runs (run, state, saved) VALUES (?, ?, ?) ON CONFLICT(run) DO UPDATE SET state = excluded.state, saved = excluded.saved",
        )
        .run(run, j(state), at),
    runState: (run) => {
      const r = db.prepare("SELECT state FROM waiting_runs WHERE run = ?").get(run) as
        | { state: string }
        | undefined;
      return r ? p(r.state) : null;
    },
    dropRunState: (run) =>
      db.prepare("DELETE FROM waiting_runs WHERE run = ?").run(run).changes > 0,
    runStatesBefore: (at) =>
      (db.prepare("SELECT run FROM waiting_runs WHERE saved < ?").all(at) as { run: string }[]).map(
        (r) => r.run,
      ),
    spent: (day, key) =>
      (
        db.prepare("SELECT n FROM budgets WHERE day = ? AND key = ?").get(day, key) as
          | { n: number }
          | undefined
      )?.n ?? 0,
    spend: (day, key, n) =>
      void db
        .prepare(
          "INSERT INTO budgets (day, key, n) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET n = n + excluded.n",
        )
        .run(day, key, n),
  };
}
