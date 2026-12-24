/**
 * What Boni learns from the owner's answers to an automation (docs/automatizaciones.md §5.15, phase F15 S3: AU-207,
 * AU-209, AU-210, AU-212), outside the automation (decision 10 of §10): nothing here writes a draft, a version or a
 * step, and no model reads or moves a count.
 *
 * - **Signals** (AU-207): one decision per cell and run, kept where the decisions of docs/fiabilidad.md are, with the
 *   cell as its area (`cellArea`: automation, step, collection, action and the step's print, so a changed step starts
 *   another count). A run that saved with «Sí» is one decision to judge (`recordRun`); the owner's «Aceptar» or
 *   «Rechazar» of its proposal on a personal device judges it at once (`learnAnswer`), and so does «Deshacer lo que
 *   hizo» (`learnUndo`). Once a day the operation log is read by each run's operations and their rows (`judgeCells`):
 *   his hand on a personal device changing the same fields of a row, or trashing one, within 7 days makes it wrong;
 *   untouched for 7 days, what was saved with «Sí» is right. Another run, an assistant or an import moves nothing.
 * - **The suggestion** (AU-209): at 20 judged with 95 % right in a cell in «Preguntar», once, at most one a day for
 *   every learner (`maySuggest`), never for «Eliminar», never again after a «No» while the step stays the same. It is
 *   a notice: it never sets a «Sí», in the version or the draft (decision 13).
 * - **The pause** (AU-210, decision 16): when a «Sí» fails and the cell's last results go back (`backOff`: three in a
 *   row, or a fifth of the last 20), the runs treat it as «Preguntar» (`pausedDoc`, read by publish.ts with the
 *   version). The published version does not change, and a pause only lowers. Only his hand lifts it (`unpause`).
 * - **The limits** (AU-212): with «Aprender» off, decisions are still kept (they are his) and nothing is suggested
 *   or paused.
 *
 * What it keeps beside the decisions is one setting of his store (D-02): the pauses, the suggestions made and the
 * «No» given, by cell; and the day it last judged. Each pause, «Quitar pausa», «No» and «Deshacer» of these is also a
 * line of the audit (`note`), and his two answers are undone (`repause`, `undecline`).
 */

import { randomUUID } from "node:crypto";
import { BACK_OFF, backOff, earned, type Trust } from "@boni/agent";
import {
  type Automation,
  CREATE_CHOSEN,
  cellPrint,
  type Execution,
  lowerCells,
  parseAutomation,
  stepCell,
  type WriteAction,
  writeCells,
} from "@boni/automations";
import type { AutomationRunRow, DecisionRow, LogRow, UserStore } from "@boni/store";
import { mailDecisions } from "../autoAccept.ts";
import { CELL_AREA, DAY, learningOn, markSuggested, maySuggest } from "../learning.ts";
import { corrected as correctedOn } from "../proposalEdits.ts";
import { runRowOf } from "./acceptRunName.ts";
import type { AutomationNotice } from "./notices.ts";
import { ACCEPT_RUN, type AskedCell, askedCells, type RunProposalView } from "./proposal.ts";
import { publishedOf, sha256 } from "./service.ts";

export { CELL_AREA };

/** A cell's decisions are of class B (they write his data), as docs/fiabilidad.md counts them. */
const CELL_COST = "B" as const;
/** How long his hand may correct what a run saved and make it wrong (AU-207). */
export const CORRECTED_WITHIN = 7 * DAY;
/** The judged decisions a count reads: the last 20 (docs/fiabilidad.md). */
const LAST = BACK_OFF.last;
/** How far back a judge looks at most when the server was off for long: a month past the 7 days. */
const CATCH_UP = 30 * DAY;

const STATE = "automations/learning";
const JUDGED = "automations/learning-judged";

/** A cell as the counts know it. */
export interface CellKey {
  automation: string;
  step: string;
  collection: string;
  action: WriteAction;
  /** The step's print (`cellPrint`): another one is another count. */
  print: string;
}

export const cellArea = (c: CellKey): string =>
  CELL_AREA + JSON.stringify([c.automation, c.step, c.collection, c.action, c.print]);

export function cellOfArea(area: string): CellKey | null {
  if (!area.startsWith(CELL_AREA)) return null;
  try {
    const v = JSON.parse(area.slice(CELL_AREA.length)) as unknown;
    if (!Array.isArray(v) || v.length !== 5 || !v.every((x) => typeof x === "string")) return null;
    const [automation, step, collection, action, print] = v as string[];
    if (action !== "create" && action !== "update" && action !== "remove") return null;
    return {
      automation: automation as string,
      step: step as string,
      collection: collection as string,
      action,
      print: print as string,
    };
  } catch {
    return null;
  }
}

/** What is kept of a cell beside its decisions. */
interface CellState extends CellKey {
  /** Paused (AU-210): when, why and which run's failure did it. */
  paused?: { at: number; why: "inARow" | "share"; run: string };
  /** When it was suggested (AU-209). */
  suggested?: number;
  /** When the owner answered «No» to its suggestion. */
  declined?: number;
  /** When his hand last lifted a pause: a new pause counts only what came after. */
  lifted?: number;
  /** What his last «Quitar pausa» took, for its «Deshacer»; one lifted before this was kept has none. */
  took?: { paused: NonNullable<CellState["paused"]>; lifted?: number };
}

type LearningState = Record<string, CellState>;

function stateOf(store: UserStore): LearningState {
  try {
    const v = JSON.parse(store.setting(STATE) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as LearningState) : {};
  } catch {
    return {};
  }
}

const saveState = (store: UserStore, s: LearningState) =>
  store.setSetting(STATE, Object.keys(s).length ? JSON.stringify(s) : null);

/** What the audit tells of a cell: Boni's pause, his two answers and the «Deshacer» of each (AU-209, AU-210). */
export const LEARN_TOOL = "automations.learn.";
type Told = "pause" | "unpause" | "decline" | "repause" | "undecline";

/** One line of the audit («Auditoría»), with the cell by its ids: `cellWords` names it when it is read. */
const note = (store: UserStore, key: CellKey, what: Told, by: string, at: number) =>
  store.audit.record({
    at,
    by,
    tool: LEARN_TOOL + what,
    target: {
      automation: key.automation,
      step: key.step,
      collection: key.collection,
      action: key.action,
    },
    decision: "allow",
  });

// ---------------------------------------------------------------- what a run saved

/** The run and the version it ran, as kept: a test, or one without a version, teaches nothing. */
function ranOf(store: UserStore, run: string): { r: AutomationRunRow; doc: Automation } | null {
  const r = store.journal.automationRun(run);
  if (!r || r.test || r.version === null) return null;
  const v = store.journal.automationVersion(r.automation, r.version);
  if (!v) return null;
  try {
    return { r, doc: parseAutomation(JSON.parse(v.doc)) };
  } catch {
    return null;
  }
}

/** The print of each step of one document, worked out once. */
function printer(doc: Automation): (step: string) => string {
  const kept = new Map<string, string>();
  return (step) => {
    let p = kept.get(step);
    if (p === undefined) {
      p = cellPrint(doc, step, sha256);
      kept.set(step, p);
    }
    return p;
  };
}

const ACTION_OF: Record<string, WriteAction | undefined> = {
  create: "create",
  update: "update",
  delete: "remove",
};

const cellOf = (collection: string, action: WriteAction) => `${collection}\u0000${action}`;

/** The fields an operation wrote (its after), the body as `$body`. */
function fieldsOf(op: LogRow): string[] {
  const after = op.after as {
    entity?: { values?: Record<string, unknown>; body?: unknown };
    values?: Record<string, unknown>;
    body?: unknown;
  } | null;
  const values = op.kind === "create" ? after?.entity?.values : after?.values;
  const body = op.kind === "create" ? after?.entity?.body : after?.body;
  return [...Object.keys(values ?? {}), ...(body !== undefined ? ["$body"] : [])];
}

/** What a run saved of one collection and action: each row with the fields it wrote, and when it last saved. */
interface Saved {
  rows: Map<string, { fields: Set<string>; trashed: boolean }>;
  seqs: Set<number>;
  at: number;
}

/** What a run saved, by collection and action, from its operations (AU-18: they all carry its id). */
function savedOf(store: UserStore, run: string): Map<string, Saved> {
  const out = new Map<string, Saved>();
  const types = store.schema().types;
  const ops = store.log({ run });
  // The rows' types in one query, not one read of each row (a run that saved thousands, A-15).
  const typeOf = store.typesOf([...new Set(ops.map((op) => op.target))]);
  for (const op of ops) {
    const action = ACTION_OF[op.kind];
    if (!action || op.undoes !== null) continue;
    const type = typeOf.get(op.target);
    const collection = type ? types[type]?.key : undefined;
    if (!collection) continue;
    const k = cellOf(collection, action);
    const s = out.get(k) ?? { rows: new Map(), seqs: new Set(), at: op.at };
    const row = s.rows.get(op.target) ?? { fields: new Set<string>(), trashed: false };
    for (const f of fieldsOf(op)) row.fields.add(f);
    if (op.kind === "delete") row.trashed = true;
    s.rows.set(op.target, row);
    s.seqs.add(op.seq);
    s.at = Math.max(s.at, op.at);
    out.set(k, s);
  }
  return out;
}

// ---------------------------------------------------------------- the signals (AU-207)

/**
 * A run for real ended: each cell in «Sí» that saved is one decision, judged later (undone, corrected or left for 7
 * days). A cell paused at the time asked instead, and its answer is what counts.
 */
export function recordRun(store: UserStore, run: string, ran: Execution): void {
  const x = ranOf(store, run);
  if (!x) return;
  const doc = pausedDoc(store, x.r.automation, x.doc);
  // Only a cell in «Sí» whose step ran can have saved alone: no other run's log is read.
  const yes = writeCells(doc).filter((c) => c.mode === "yes" && ran.steps[c.step]);
  if (!yes.length) return;
  const saved = savedOf(store, run);
  const print = printer(doc);
  for (const c of yes) {
    const s = saved.get(cellOf(c.collection, c.action));
    if (!s) continue;
    const key: CellKey = {
      automation: x.r.automation,
      step: c.step,
      collection: c.collection,
      action: c.action,
      print: print(c.step),
    };
    store.journal.addDecision({
      id: randomUUID(),
      run,
      area: cellArea(key),
      cost: CELL_COST,
      p: 1,
      outcome: "do",
      detail: { version: x.r.version },
      at: s.at,
    });
  }
}

/**
 * The owner answered a run's proposal (AU-207): on a personal device, each cell it asked for is one decision, right when
 * accepted and wrong when rejected. Only his act counts, whatever the rows say (P9). An answer already counted, a
 * shared device, or a proposal that is not a run's count nothing; one he took back («Deshacer» of a «Rechazar»,
 * `unlearnAnswer`) is judged by what he answers after.
 */
export function learnAnswer(
  store: UserStore,
  proposal: string,
  trust: Trust,
  now: number,
): AutomationNotice[] {
  if (trust !== "personal") return [];
  const p = store.journal.proposal(proposal);
  if (!p || p.tool !== ACCEPT_RUN) return [];
  if (p.status !== "accepted" && p.status !== "rejected") return [];
  const run = (p.view as { run?: { run?: unknown } } | null)?.run?.run;
  if (typeof run !== "string") return [];
  const before = store.journal.decisionsOf(run);
  if (before.some((d) => detailOf(d).proposal === proposal && d.result !== null)) return [];
  const x = ranOf(store, run);
  if (!x) return [];
  // One row's card (AU-251) is one decision of its own cell: accepted as it was, right; corrected or discarded, wrong.
  // It keeps the row it made, so what he does later to another of the run's says nothing of this one.
  const kept = new Set(before.map((d) => detailOf(d).made));
  const row = runRowOf(p);
  const right = p.status === "accepted" && (row === null || !correctedOn(store, p));
  const saved = p.status === "accepted" ? savedOf(store, run) : null;
  const print = printer(x.doc);
  const notices: AutomationNotice[] = [];
  for (const c of askedCells(store, run, row ?? undefined)) {
    const key: CellKey = {
      automation: x.r.automation,
      step: c.step,
      collection: c.collection,
      action: c.action,
      print: print(c.step),
    };
    const s = saved?.get(cellOf(c.collection, c.action));
    // The last row the run's log has of its cell, just saved by this acceptance.
    const made = s && row !== null ? [...s.rows.keys()].filter((r) => !kept.has(r)).at(-1) : null;
    const id = randomUUID();
    store.journal.addDecision({
      id,
      run,
      area: cellArea(key),
      cost: CELL_COST,
      p: 1,
      outcome: "ask",
      detail: { version: x.r.version, proposal, ...(made ? { made } : {}) },
      at: s?.at ?? now,
    });
    store.journal.setDecisionResult(id, right ? "right" : "wrong", now);
    const n = right ? suggest(store, key, run, now) : pause(store, key, run, now);
    if (n) notices.push(n);
  }
  return notices;
}

/** What an answer's decision keeps: the proposal, and the row it made when it is one card's. */
const detailOf = (d: DecisionRow) => (d.detail ?? {}) as { proposal?: string; made?: string };

/** «Deshacer» of a «Rechazar»: the card waits again, and his «No» counts no more; his next answer is what does. */
export function unlearnAnswer(store: UserStore, proposal: string): void {
  const p = store.journal.proposal(proposal);
  if (p?.status !== "pending" || p.tool !== ACCEPT_RUN) return;
  const run = (p.view as { run?: { run?: unknown } } | null)?.run?.run;
  if (typeof run !== "string") return;
  for (const d of store.journal.decisionsOf(run))
    if (d.area.startsWith(CELL_AREA) && detailOf(d).proposal === proposal)
      store.journal.unjudgeDecision(d.id);
}

/** «Deshacer lo que hizo» (AU-207): every decision of the run is wrong, the last of his acts being what counts. */
export function learnUndo(store: UserStore, run: string, now: number): AutomationNotice[] {
  const notices: AutomationNotice[] = [];
  const areas = new Set<string>();
  for (const d of store.journal.decisionsOf(run)) {
    if (!d.area.startsWith(CELL_AREA) || d.result === "wrong") continue;
    // An answer he took back, whose card still waited: he said nothing of it.
    if (d.outcome === "ask" && d.result === null) continue;
    store.journal.reviseDecision(d.id, "wrong", now);
    areas.add(d.area);
  }
  for (const area of areas) {
    const key = cellOfArea(area);
    const n = key ? pause(store, key, run, now) : null;
    if (n) notices.push(n);
  }
  return notices;
}

/** His hand: an operation of the log made by hand (no run) on a personal device. */
const byHand = (op: LogRow, personal: ReadonlySet<string>) =>
  op.actor === "user" && op.run === null && op.device !== null && personal.has(op.device);

/**
 * The day's look at the operation log (AU-207): the decisions of the last days still standing, each run's
 * operations once and its hand on their rows in one query, by their indexes. Corrected by his hand within 7 days, a
 * decision is wrong; what was saved with «Sí» and left 7 days is right. `personal`: his personal devices' names.
 * Gives what it judged and what it paused.
 */
export function judgeCells(
  store: UserStore,
  now: number,
  personal: ReadonlySet<string>,
): { judged: number; notices: AutomationNotice[] } {
  const last = Number(store.setting(JUDGED)) || null;
  const since =
    last === null
      ? now - CORRECTED_WITHIN - DAY
      : Math.max(last - CORRECTED_WITHIN - DAY, now - CORRECTED_WITHIN - CATCH_UP);
  const standing = store.journal
    .decisionsSince(CELL_AREA, since)
    .filter((d) => d.result !== "wrong" && (d.outcome === "do" || d.result === "right"));
  const byRun = new Map<string, DecisionRow[]>();
  for (const d of standing) byRun.set(d.run, [...(byRun.get(d.run) ?? []), d]);
  /** His hand's operations on a run's rows in the days looked at, by row: one query a run (A-15). */
  const handOn = (run: string) => {
    const byRow = new Map<string, LogRow[]>();
    for (const op of store.handOpsOnRun(run, since, now))
      if (byHand(op, personal)) byRow.set(op.target, [...(byRow.get(op.target) ?? []), op]);
    return byRow;
  };
  /** When his hand first corrected what was saved (`ofIt`: the rows of the decision), after `from` and up to `to`, or null. */
  const corrected = (
    s: Saved,
    hand: Map<string, LogRow[]>,
    from: number,
    to: number,
    ofIt: (row: string) => boolean,
  ): number | null => {
    let first: number | null = null;
    for (const [row, ops] of hand) {
      if (!ofIt(row)) continue;
      const w = s.rows.get(row);
      if (!w) continue;
      for (const op of ops) {
        if (op.at <= from || op.at > to) continue;
        const hit =
          op.undoes !== null
            ? s.seqs.has(op.undoes)
            : op.kind === "delete" ||
              (op.kind === "restore" && w.trashed) ||
              (op.kind === "update" && fieldsOf(op).some((f) => w.fields.has(f)));
        if (hit && (first === null || op.at < first)) first = op.at;
      }
    }
    return first;
  };
  let judged = 0;
  const notices: AutomationNotice[] = [];
  for (const [run, ds] of byRun) {
    const saved = savedOf(store, run);
    const hand = handOn(run);
    // A card's decision is of the row it made; the others, what a «Sí» saved, of the rest.
    const cards = new Set(store.journal.decisionsOf(run).map((d) => detailOf(d).made));
    for (const d of ds) {
      const key = cellOfArea(d.area);
      if (!key) continue;
      const s = saved.get(cellOf(key.collection, key.action));
      const { made } = detailOf(d);
      const ofIt = (row: string) => (made ? row === made : !cards.has(row));
      const until = Math.min(d.at + CORRECTED_WITHIN, now);
      const hit = s ? corrected(s, hand, d.at, until, ofIt) : null;
      if (hit !== null) {
        store.journal.reviseDecision(d.id, "wrong", hit);
        judged++;
        const n = pause(store, key, run, now);
        if (n) notices.push(n);
      } else if (d.result === null && now - d.at >= CORRECTED_WITHIN) {
        store.journal.setDecisionResult(d.id, "right", d.at + CORRECTED_WITHIN);
        judged++;
      }
    }
  }
  store.setSetting(JUDGED, String(now));
  return { judged, notices };
}

/** Whether a day passed since the last look (the scheduler's tick asks it every minute: one setting). */
export function judgeDue(store: UserStore, now: number): boolean {
  const last = Number(store.setting(JUDGED)) || null;
  return last === null || now - last >= DAY;
}

// ---------------------------------------------------------------- the counts, the suggestion and the pause

/** A cell's last judged results, newest last (true = right), by its area's index; taken after `after`. */
function resultsOf(store: UserStore, area: string, after = 0): boolean[] {
  return store.journal.judgedResults(area, LAST, after).map((r) => r === "right");
}

/** The cell as the version published now has it, when it is the same step (by its print); else null. */
function publishedCell(store: UserStore, key: CellKey) {
  const pub = publishedOf(store, key.automation);
  if (!pub) return null;
  const cell = stepCell(pub.automation, key.step, key.collection, key.action);
  if (!cell || cellPrint(pub.automation, key.step, sha256) !== key.print) return null;
  return { cell, automation: pub.automation };
}

const collectionName = (store: UserStore, key: string): string =>
  Object.values(store.schema().types).find((t) => t.key === key)?.name ?? key;

const stepName = (a: Automation, step: string): string =>
  a.steps.find((s) => s.id === step)?.name ?? "";

const noticeOf = (
  kind: "paused" | "suggested",
  text: string,
  automation: string,
  run: string,
): AutomationNotice => ({ kind, text, automation, run });

/**
 * A «Sí» failed (AU-210): with «Aprender» on, its cell paused when its last results go back (`backOff`). Only a cell
 * the published version has in «Sí» for the same step; one already paused stays as it is. Nothing is written into
 * the version or the draft.
 */
function pause(store: UserStore, key: CellKey, run: string, now: number): AutomationNotice | null {
  if (!learningOn(store)) return null;
  const pub = publishedCell(store, key);
  if (!pub || pub.cell.mode !== "yes") return null;
  const area = cellArea(key);
  const state = stateOf(store);
  if (state[area]?.paused) return null;
  // After «Quitar pausa», the failures before it were already heard.
  const results = resultsOf(store, area, state[area]?.lifted ?? 0);
  if (!backOff(results)) return null;
  const tail = results.slice(-BACK_OFF.inARow);
  const why = tail.length === BACK_OFF.inARow && tail.every((r) => !r) ? "inARow" : "share";
  const { took: _took, ...kept }: CellState = state[area] ?? key;
  state[area] = { ...kept, ...key, paused: { at: now, why, run } };
  store.batch(() => {
    saveState(store, state);
    note(store, key, "pause", "agent", now);
  });
  const wrong = results.filter((r) => !r).length;
  const said =
    why === "inARow"
      ? `${BACK_OFF.inARow} seguidas deshechas, rechazadas o corregidas`
      : `${wrong} de las últimas ${results.length} deshechas, rechazadas o corregidas`;
  return noticeOf(
    "paused",
    `Boni vuelve a preguntar en «${stepName(pub.automation, key.step)}» · ${collectionName(store, key.collection)}: ${said}`,
    key.automation,
    run,
  );
}

/**
 * An answer was right (AU-209): with «Aprender» on, a cell in «Preguntar» whose last 20 judged are 95 % right is
 * suggested once, within every learner's day (`maySuggest`). Never for «Eliminar», never after a «No» for the same
 * step, never twice. It is a notice and nothing else: no «Sí», in the version or the draft.
 */
function suggest(
  store: UserStore,
  key: CellKey,
  run: string,
  now: number,
): AutomationNotice | null {
  if (key.action === "remove" || !maySuggest(store, now)) return null;
  const pub = publishedCell(store, key);
  if (!pub || pub.cell.mode !== "ask") return null;
  const area = cellArea(key);
  const state = stateOf(store);
  if (state[area]?.declined || state[area]?.suggested) return null;
  const results = resultsOf(store, area);
  const right = results.filter(Boolean).length;
  if (!earned(results.length, right)) return null;
  state[area] = { ...state[area], ...key, suggested: now };
  saveState(store, state);
  markSuggested(store, now);
  return noticeOf(
    "suggested",
    `Has aceptado ${right} de ${results.length} propuestas de «${stepName(pub.automation, key.step)}» en ${collectionName(store, key.collection)}. ¿Quieres que guarde sin preguntar?`,
    key.automation,
    run,
  );
}

/**
 * The version a run of `automation` runs with its paused cells lowered to «Preguntar» (AU-210): only cells in «Sí»
 * whose step is the one paused (by its print), and only lowered. The same document when none is paused.
 */
export function pausedDoc(store: UserStore, automation: string, doc: Automation): Automation {
  const paused = Object.values(stateOf(store)).filter(
    (c) => c.automation === automation && c.paused,
  );
  if (!paused.length) return doc;
  const print = printer(doc);
  return lowerCells(doc, (step, collection, action) =>
    paused.some(
      (c) =>
        c.step === step &&
        c.collection === collection &&
        c.action === action &&
        c.print === print(step),
    ),
  );
}

// ---------------------------------------------------------------- what the app reads and his hand does

/** One cell of the published version with its count (AU-208 paints it; P2/P3). */
export interface CellLearning extends CellKey {
  mode: "yes" | "ask";
  /** Its last judged decisions (at most 20) and how many were right. */
  decided: number;
  right: number;
  paused: { at: number; why: "inARow" | "share" } | null;
  suggested: number | null;
  declined: number | null;
  /** When his hand last lifted its pause. */
  lifted: number | null;
  /** What «Deshacer» takes back now: his «No», or his «Quitar pausa»; null when there is nothing to. */
  undo: "undecline" | "repause" | null;
}

/** The cells of an automation's published version with their counts: one query per cell, by the area's index. */
export function learningOf(store: UserStore, automation: string): CellLearning[] {
  const pub = publishedOf(store, automation);
  if (!pub) return [];
  return countedCells(
    store,
    automation,
    pub.automation,
    printer(pub.automation),
    stateOf(store),
    mailDecisions(store),
  );
}

function countedCells(
  store: UserStore,
  automation: string,
  doc: Automation,
  print: (step: string) => string,
  state: LearningState,
  before: (collection: string) => boolean[],
  only: (c: { step: string; collection: string; action: WriteAction }) => boolean = () => true,
): CellLearning[] {
  return writeCells(doc).flatMap((c) => {
    if ((c.mode !== "yes" && c.mode !== "ask") || !only(c)) return [];
    const key: CellKey = {
      automation,
      step: c.step,
      collection: c.collection,
      action: c.action,
      print: print(c.step),
    };
    const area = cellArea(key);
    // «Crear en la elegida» (AU-250): his decisions on the mail's proposals of before count under its cell too.
    const old =
      c.action === "create" && doc.steps.find((x) => x.id === c.step)?.type === CREATE_CHOSEN
        ? before(c.collection)
        : [];
    const results = [...old, ...resultsOf(store, area)].slice(-LAST);
    const s = state[area];
    return [
      {
        ...key,
        mode: c.mode,
        decided: results.length,
        right: results.filter(Boolean).length,
        paused: s?.paused ? { at: s.paused.at, why: s.paused.why } : null,
        suggested: s?.suggested ?? null,
        declined: s?.declined ?? null,
        lifted: s?.lifted ?? null,
        undo: undoneBy(s, c.mode),
      },
    ];
  });
}

/**
 * What «Deshacer» would take back of a cell in this mode: his «No» while it asks, his «Quitar pausa» while it is in
 * «Sí» and Boni has not paused it again. A «No» kept by an earlier server is undone too; a pause lifted then is not,
 * since what it was is no longer known.
 */
const undoneBy = (s: CellState | undefined, mode: "yes" | "ask"): CellLearning["undo"] =>
  mode === "ask" ? (s?.declined ? "undecline" : null) : s?.took && !s.paused ? "repause" : null;

/** What his hand may do to a pause or a suggestion: only from a personal device (decision 13). */
export type LearningRefusal = { refused: "not-personal" } | { refused: "nothing" };

/** His hand on a cell: the device's trust, its name for the audit, and when. */
export interface CellHand {
  trust: Trust;
  device: string;
  now: number;
}

/** One answer of his hand: `next` gives the cell as it is after it, or null when there is nothing to answer. */
function answered(
  store: UserStore,
  key: CellKey,
  hand: CellHand,
  what: Told,
  next: (s: CellState) => CellState | null,
): LearningRefusal | null {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const area = cellArea(key);
  const state = stateOf(store);
  const now = state[area] ? next(state[area]) : null;
  if (!now) return { refused: "nothing" };
  state[area] = now;
  store.batch(() => {
    saveState(store, state);
    note(store, key, what, `user:${hand.device}`, hand.now);
  });
  return null;
}

/** «Quitar pausa» (AU-210): the cell asks no more because of the pause; the version was never changed. */
export const unpause = (store: UserStore, key: CellKey, hand: CellHand): LearningRefusal | null =>
  answered(store, key, hand, "unpause", ({ paused, lifted, ...rest }) =>
    paused ? { ...rest, lifted: hand.now, took: { paused, ...(lifted ? { lifted } : {}) } } : null,
  );

/** «No» to a suggestion (AU-209): it is not made again while the step stays the same. */
export const declineSuggestion = (
  store: UserStore,
  key: CellKey,
  hand: CellHand,
): LearningRefusal | null =>
  answered(store, key, hand, "decline", (s) =>
    s.suggested && !s.declined ? { ...s, declined: hand.now } : null,
  );

/** What «Deshacer» takes back of a cell as the version published now has it. */
const undoNow = (store: UserStore, key: CellKey, s: CellState) => {
  const mode = publishedCell(store, key)?.cell.mode;
  return mode ? undoneBy(s, mode) : null;
};

/** «Deshacer» of a «Quitar pausa»: the pause as it was, unless Boni paused the cell again or it is in «Sí» no more. */
export const repause = (store: UserStore, key: CellKey, hand: CellHand): LearningRefusal | null =>
  answered(store, key, hand, "repause", (s) => {
    if (undoNow(store, key, s) !== "repause") return null;
    const { took, lifted: _lifted, ...rest } = s;
    return { ...rest, ...took };
  });

/** «Deshacer» of a «No»: the suggestion waits again, with the day it was made. It never sets a «Sí». */
export const undecline = (store: UserStore, key: CellKey, hand: CellHand): LearningRefusal | null =>
  answered(store, key, hand, "undecline", (s) => {
    if (undoNow(store, key, s) !== "undecline") return null;
    const { declined: _declined, ...rest } = s;
    return rest;
  });

/**
 * The cell his hand names on the screen (AU-209, AU-210): the screen sends the step, the collection and the action,
 * and the print is the published version's, worked out here; null when that version has no such cell.
 */
export function learningKey(
  store: UserStore,
  automation: string,
  cell: { step: string; collection: string; action: string },
): CellKey | null {
  const { step, collection, action } = cell;
  if (action !== "create" && action !== "update" && action !== "remove") return null;
  const pub = publishedOf(store, automation);
  if (!pub || !stepCell(pub.automation, step, collection, action)) return null;
  return { automation, step, collection, action, print: cellPrint(pub.automation, step, sha256) };
}

/** A pause or a suggestion waiting in the Bandeja (AU-209, AU-210): the app words it, from these fields. */
export interface LearningNotice extends Omit<CellKey, "print"> {
  kind: "paused" | "suggested";
  /** The names the published version and his collections give: his own text, painted as plain text. */
  name: string;
  stepName: string;
  collectionName: string;
  /** A pause's reason; null for a suggestion. */
  why: "inARow" | "share" | null;
  /** The judged decisions it counts (after the last «Quitar pausa», for a pause) and how many were right. */
  decided: number;
  right: number;
  at: number;
}

/**
 * The pauses and the suggestions that still wait (AU-209, AU-210): a pause while the published cell is still «Sí»
 * for the same step, a suggestion not answered «No» while it is still «Preguntar». Once he publishes the cell
 * changed (his «Sí», from a personal device), lifts the pause or says «No», it is not listed; nor is a suggestion
 * while «Aprender» is off (AU-212), which comes back with it. The newest first.
 * One version read per automation that has one, whatever its cells.
 */
type Kept = { n: number; a: Automation; print: (step: string) => string };
/**
 * A published version never changes: its document read and its steps' prints are kept per store, by automation and
 * version, for the Bandeja's list, which asks again every time it looks (A-15). Read only, never handed out.
 */
const keptVersions = new WeakMap<UserStore, Map<string, Kept>>();

/** The published versions of a store by automation, each read once while it is the one that runs. */
function publishedReader(store: UserStore): (id: string) => Kept | null {
  let kept = keptVersions.get(store);
  if (!kept) {
    kept = new Map();
    keptVersions.set(store, kept);
  }
  const versions = kept;
  return (id) => {
    const row = store.journal.automation(id);
    if (!row || row.deleted || row.published === null) return null;
    const was = versions.get(id);
    if (was?.n === row.published) return was;
    try {
      const pub = publishedOf(store, id);
      if (!pub) return null;
      const now = { n: pub.n, a: pub.automation, print: printer(pub.automation) };
      versions.set(id, now);
      return now;
    } catch {
      // a version that does not read is not listed
      return null;
    }
  };
}

export function learningNotices(store: UserStore): LearningNotice[] {
  const pubOf = publishedReader(store);
  // The collections' names once for the list, not once per notice.
  const types = Object.values(store.schema().types);
  const nameOf = (key: string) => types.find((t) => t.key === key)?.name ?? key;
  const learns = learningOn(store);
  const out: LearningNotice[] = [];
  for (const [area, s] of Object.entries(stateOf(store))) {
    const kind = s.paused ? "paused" : learns && s.suggested && !s.declined ? "suggested" : null;
    if (!kind) continue;
    const pub = pubOf(s.automation);
    const cell = pub && stepCell(pub.a, s.step, s.collection, s.action);
    if (!pub || !cell || pub.print(s.step) !== s.print) continue;
    if (cell.mode !== (kind === "paused" ? "yes" : "ask")) continue;
    const results = resultsOf(store, area, kind === "paused" ? (s.lifted ?? 0) : 0);
    out.push({
      kind,
      automation: s.automation,
      step: s.step,
      collection: s.collection,
      action: s.action,
      name: pub.a.name,
      stepName: stepName(pub.a, s.step),
      collectionName: nameOf(s.collection),
      why: s.paused?.why ?? null,
      decided: results.length,
      right: results.filter(Boolean).length,
      at: s.paused?.at ?? s.suggested ?? 0,
    });
  }
  return out.sort((x, y) => y.at - x.at);
}

/** A cell as Settings › Decisiones lists it (AU-209): its count and his last answer, with the names now. */
export interface LearnedCell {
  automation: string;
  step: string;
  collection: string;
  action: WriteAction;
  name: string;
  stepName: string;
  collectionName: string;
  mode: "yes" | "ask";
  decided: number;
  right: number;
  paused: CellLearning["paused"];
  declined: number | null;
  lifted: number | null;
  undo: CellLearning["undo"];
}

/** Every published cell with an answer of his or a pause, by its automation's name and in its version's order. */
export function learnedCells(store: UserStore): LearnedCell[] {
  const pubOf = publishedReader(store);
  const state = stateOf(store);
  const before = mailDecisions(store);
  const types = Object.values(store.schema().types);
  const nameOf = (key: string) => types.find((t) => t.key === key)?.name ?? key;
  return store.journal
    .automations()
    .flatMap((row) => {
      const pub = pubOf(row.id);
      return pub ? [{ id: row.id, pub }] : [];
    })
    .sort((x, y) => x.pub.a.name.localeCompare(y.pub.a.name, "es"))
    .flatMap(({ id, pub }) =>
      countedCells(store, id, pub.a, pub.print, state, before)
        // A pause is of a «Sí»: turned to «Preguntar» since, the cell asks because he said so.
        .map((c) => ({ ...c, paused: c.mode === "yes" ? c.paused : null }))
        .filter((c) => c.decided || c.paused || c.undo)
        .map((c) => ({
          automation: id,
          step: c.step,
          collection: c.collection,
          action: c.action,
          name: pub.a.name,
          stepName: stepName(pub.a, c.step),
          collectionName: nameOf(c.collection),
          mode: c.mode,
          decided: c.decided,
          right: c.right,
          paused: c.paused,
          declined: c.declined,
          lifted: c.lifted,
          undo: c.undo,
        })),
    );
}

/** One line of a run's proposal (AU-208): how many of his last answers to that step there were a «Sí». */
export interface AcceptedLine extends AskedCell {
  stepName: string;
  collectionName: string;
  decided: number;
  right: number;
}

/**
 * What the card of a run's proposal counts (AU-208), for the list of the Bandeja: each of its cells in «Preguntar» with
 * its answers, by the version that ran (its print is what its next answer adds to). A cell in «Sí» that asked all the
 * same (a pause, the policy) gives none: its count is of what it saved, not of what he accepted. Each version is read
 * once and each cell counted once per call of this, however many proposals wait (A-15).
 */
export function acceptedReader(
  store: UserStore,
): (p: { tool: string; view: unknown }) => AcceptedLine[] {
  const types = Object.values(store.schema().types);
  const nameOf = (key: string) => types.find((t) => t.key === key)?.name ?? key;
  const pubOf = publishedReader(store);
  const state = stateOf(store);
  const before = mailDecisions(store);
  const versions = new Map<string, Kept | null>();
  const versionOf = (id: string, n: number): Kept | null => {
    const pub = pubOf(id);
    if (pub?.n === n) return pub;
    const k = `${id}\u0000${n}`;
    let was = versions.get(k);
    if (was === undefined) {
      was = null;
      const row = store.journal.automationVersion(id, n);
      try {
        const a = row ? parseAutomation(JSON.parse(row.doc)) : null;
        if (a) was = { n, a, print: printer(a) };
      } catch {
        // a version that does not read counts nothing
      }
      versions.set(k, was);
    }
    return was;
  };
  const lines = new Map<string, AcceptedLine | null>();
  return (p) => {
    const run = p.tool === ACCEPT_RUN ? (p.view as Partial<RunProposalView> | null)?.run : null;
    if (!run || run.version === null) return [];
    const { automation, version } = run;
    const seen = new Set<string>();
    // One kept before its cells were: the cells of the changes it shows.
    const cells =
      run.cells ??
      run.first
        .filter((a) => a.collection)
        .map(
          (a): AskedCell => ({
            step: a.step,
            collection: a.collection,
            action: a.action === "trash" ? "remove" : a.action,
          }),
        );
    return cells.flatMap((cell) => {
      const k = JSON.stringify([automation, version, cell.step, cell.collection, cell.action]);
      if (seen.has(k)) return [];
      seen.add(k);
      let line = lines.get(k);
      if (line === undefined) {
        const kept = versionOf(automation, version);
        const [c] = kept
          ? countedCells(
              store,
              automation,
              kept.a,
              kept.print,
              state,
              before,
              (x) =>
                x.step === cell.step &&
                x.collection === cell.collection &&
                x.action === cell.action,
            )
          : [];
        line =
          kept && c?.mode === "ask" && c.decided
            ? {
                step: cell.step,
                collection: cell.collection,
                action: cell.action,
                stepName: stepName(kept.a, cell.step),
                collectionName: nameOf(cell.collection),
                decided: c.decided,
                right: c.right,
              }
            : null;
        lines.set(k, line);
      }
      return line ? [line] : [];
    });
  };
}

/** The cell a line of the audit is about, in words: «Ordenar tareas · Analista · Tareas», with the names that are left. */
export function cellWords(store: UserStore, target: unknown): string {
  const c = (target ?? {}) as Partial<Record<"automation" | "step" | "collection", unknown>>;
  if (typeof c.automation !== "string") return "";
  const pub = publishedReader(store)(c.automation);
  return [
    pub?.a.name ?? "",
    pub && typeof c.step === "string" ? stepName(pub.a, c.step) : "",
    typeof c.collection === "string" ? collectionName(store, c.collection) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
