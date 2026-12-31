/**
 * «Revisar instrucciones» over an «Agente» (docs/automatizaciones.md AU-211, part 2b, second PR): the same automation
 * of Boni and its switch that reviews «Leer correo», here over the «Instrucciones» of an «Agente» of one of his
 * automations. It starts from his hand: his «Aceptar», correction or «Rechazar» of what that step proposed (the
 * signals of AU-207, one decision per cell), once the step has gathered «Cada cuántas decisiones» new ones. The
 * «Revisora» (quarantined, no tools) reads the cases he corrected or rejected, marked as from outside, with the
 * step's text, and may rewrite it, or name the cases that would teach the step best as examples (D-118), which code
 * makes (agentExamples.ts). Code refuses a text that copies the cases (`copiesOutside`), measures the change by
 * repeating the published step over up to 20 of his cases with the steps before it pinned from each case's own run
 * (a test: nothing written; the reviewer's cap of 45 a day), and keeps it as a suggestion of the draft only when it
 * gets more of them right. Nothing here touches a published version or sets a «Sí».
 *
 * What it keeps beside the suggestion is one setting of his store (D-02): when it last reviewed, and each step's.
 */

import { randomUUID } from "node:crypto";
import type { Trust } from "@boni/agent";
import {
  AGENT_EXAMPLES,
  AGENT_PARAMS,
  AGENT_TYPE,
  type Automation,
  agentExamplesOf,
  BONI_PARAMS,
  BONI_TRIGGERS,
  type Cell,
  cellPrint,
  cellsOfStep,
  STARTED_BY,
  type Step,
  type StepRecord,
  type WriteAction,
} from "@boni/automations";
import { type Label, label } from "@boni/entities";
import type { DecisionRow, UserStore } from "@boni/store";
import { REVIEW_FLOW } from "../boniIds.ts";
import { MAIL_EXTENSION } from "../extensions.ts";
import {
  DAY,
  GUIDE_AREA,
  GUIDE_COST,
  learningOn,
  markSuggested,
  maySuggest,
  reviewEvery,
} from "../learning.ts";
import { MEASURE, sameThing } from "../mailReview.ts";
import { sha256 } from "../sha256.ts";
import { proposalLevels } from "../wouldBe.ts";
import { runRowOf } from "./acceptRunName.ts";
import { exampleOfRun, readOfRun } from "./agentExamples.ts";
import { type BoniRow, boniEnabled, boniOf, setReviewedText } from "./boni.ts";
import { runReadClosed } from "./closed.ts";
import { copiesOutside } from "./copies.ts";
import { cellArea } from "./learning.ts";
import { ACCEPT_RUN } from "./proposal.ts";
import { publishedOf } from "./published.ts";
import { ASKED_STEP } from "./record.ts";
import { repeatStep, reviewerCap, reviewMeasureKey } from "./repeat.ts";
import {
  type InstructionsSuggestion,
  keepSuggestion,
  parkedItems,
  pendingSuggestion,
  type SuggestedCase,
  textItem,
  withSuggestion,
} from "./review.ts";
import { type AgentReviewCtx, agentReviewOf, mailReviewing, setAgentReview } from "./reviewing.ts";
import { runBoni } from "./runs.ts";

/** How many new decisions of his on a step make it look, when «Cada cuántas decisiones» says nothing (as the mail's). */
const EVERY_DEFAULT = 20;
/** The cases one review reads back (its newest decisions), of which up to `MEASURE` are measured. */
const CASES_READ = 60;
/** What one case says of what the step read and proposed, at most (the «Revisora»'s lines stay short). */
const SAID = 300;
/** The examples one suggestion adds, at most (D-118): each is read by every run of the step. */
const EXAMPLES_ASKED = 2;
/** Where it keeps when it last reviewed, and each step's last review (by `textItem`). */
const STATE = "automations/review-agents";

/** The cases' lines as the «Revisora» reads them: what other text and a model wrote, never trusted (A-01). */
export const CASES_LABEL: Label = label("external", "personal", [
  { kind: "model", id: "agent-review" },
]);

interface AgentReviewState {
  at: number | null;
  steps: Record<string, number>;
}
function stateOf(store: UserStore): AgentReviewState {
  try {
    const v = JSON.parse(store.setting(STATE) ?? "null") as Partial<AgentReviewState> | null;
    return {
      at: typeof v?.at === "number" ? v.at : null,
      steps: v?.steps && typeof v.steps === "object" ? v.steps : {},
    };
  } catch {
    return { at: null, steps: {} };
  }
}
const saveState = (store: UserStore, s: AgentReviewState) =>
  store.setSetting(STATE, JSON.stringify(s));

/** One case: a run of the step and one of its cells, with what he wanted of it. */
export interface AgentCase {
  run: string;
  collection: string;
  action: WriteAction;
  /** `none`: he rejected every card of it; `some`: he accepted at least one, as it was or corrected. */
  want: "none" | "some";
  /** The values he corrected before accepting, by field key: what a write of the repeated step should hold. */
  corrected: Record<string, Cell>;
  /** What each of those said before he changed it: a write that says it again has not learned the correction. */
  was: Record<string, Cell>;
  /** Judged wrong: he rejected or corrected it. */
  wrong: boolean;
  /** What the step proposed, by field key (the first card's), for the «Revisora»'s line. */
  proposed: Record<string, Cell>;
}

/** A step of his automation the review looks at: its id, its text and the areas of its cells as published now. */
interface Reviewed {
  automation: string;
  doc: Automation;
  step: Step;
  text: string;
  areas: { area: string; collection: string; action: WriteAction }[];
}

/** The «Agente» steps of a published automation of his whose text the review may change. */
export function reviewedSteps(store: UserStore, automation: string): Reviewed[] {
  if (boniOf(store, automation)) return [];
  const doc = publishedOf(store, automation)?.automation;
  if (!doc) return [];
  return doc.steps.flatMap((step) => {
    if (step.type !== AGENT_TYPE) return [];
    const t = step.params[AGENT_PARAMS.instructions];
    // A text with an expression is his to write, and one with none has nothing to rewrite (the «Revisora» answers
    // null then): only plain text is rewritten.
    if (typeof t !== "string" || !t.trim()) return [];
    const print = cellPrint(doc, step.id, sha256);
    const areas = cellsOfStep(step).map((c) => ({
      area: cellArea({
        automation,
        step: step.id,
        collection: c.collection,
        action: c.action,
        print,
      }),
      collection: c.collection,
      action: c.action,
    }));
    return areas.length ? [{ automation, doc, step, text: t, areas }] : [];
  });
}

/** His hand's decisions on what the step proposed (`learnAnswer`): judged, with the proposal they came from. */
function handDecisions(store: UserStore, area: string, limit = CASES_READ): DecisionRow[] {
  return store.journal
    .decisions(area, limit)
    .filter(
      (d) =>
        d.outcome === "ask" &&
        d.result !== null &&
        typeof (d.detail as { proposal?: unknown } | null)?.proposal === "string",
    );
}

/** The values a run's proposal shows for one cell (its first card's), as the inbox has them. */
function proposedOf(view: unknown, collection: string, action: WriteAction): Record<string, Cell> {
  const first = (view as { run?: { first?: unknown } } | null)?.run?.first;
  if (!Array.isArray(first)) return {};
  const want = action === "remove" ? "trash" : action;
  const a = first.find(
    (x) =>
      x &&
      typeof x === "object" &&
      (x as { collection?: unknown }).collection === collection &&
      (x as { action?: unknown }).action === want,
  ) as { values?: Record<string, { value?: Cell }> } | undefined;
  return Object.fromEntries(
    Object.entries(a?.values ?? {}).map(([k, v]) => [k, (v?.value ?? null) as Cell]),
  );
}

/**
 * His cases on a step, newest first: each run and cell once, from his decisions on its proposals (rejected, accepted
 * as it was, or corrected); a run no longer kept whole (keep.ts) cannot be repeated and is left out.
 */
export function casesOf(store: UserStore, r: Pick<Reviewed, "areas">): AgentCase[] {
  const byKey = new Map<string, AgentCase>();
  const level = proposalLevels(store, true);
  const shut = new Set<string>();
  const all = r.areas.flatMap((a) => handDecisions(store, a.area).map((d) => ({ a, d })));
  all.sort((x, y) => y.d.at - x.d.at);
  for (const { a, d } of all) {
    const p = store.journal.proposal((d.detail as { proposal: string }).proposal);
    if (!p || p.tool !== ACCEPT_RUN) continue;
    if (p.status !== "accepted" && p.status !== "rejected") continue;
    const key = `${d.run}\u0000${a.collection}\u0000${a.action}`;
    // What it proposed, as a row his rules close to the models: the «Revisora» gets nothing of that case, which with one
    // of its rows left out would say another thing (D-175).
    if (level(p) !== "visible") shut.add(key);
    if (shut.has(key)) {
      byKey.delete(key);
      continue;
    }
    let c = byKey.get(key);
    if (!c) {
      // What it read may be closed to the models since: the «Revisora» gets nothing of it (AU-166).
      if (runReadClosed(store, d.run)) continue;
      if (!store.journal.automationRunSteps(d.run).some((s) => s.step !== ASKED_STEP)) continue;
      c = {
        run: d.run,
        collection: a.collection,
        action: a.action,
        want: "none",
        corrected: {},
        was: {},
        wrong: false,
        proposed: proposedOf(p.view, a.collection, a.action),
      };
      byKey.set(key, c);
    }
    if (p.status === "accepted") {
      c.want = "some";
      // One card per row (AU-251): what he changed of it, by field key.
      if (runRowOf(p) !== null)
        for (const [k, v] of Object.entries(p.edits?.values ?? {})) {
          c.corrected[k] = v.to as Cell;
          c.was[k] = v.from as Cell;
        }
    }
    if (d.result === "wrong") c.wrong = true;
  }
  return [...byKey.values()];
}

const said = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > SAID ? `${s.slice(0, SAID)}…` : s;
};
const valuesSaid = (values: Record<string, Cell>) =>
  said(
    Object.entries(values)
      .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join("; "),
  );

/** What the step read in a case: the rows it got from the step before it, as its run kept them. */
function readOf(store: UserStore, doc: Automation, step: string, run: string): string {
  const from = doc.arrows.filter((a) => a.to.step === step);
  const rows = from.flatMap((a) =>
    store.journal
      .automationRunRows(run, a.from.step, a.from.output, 0, 3)
      .map((x) => (typeof x === "string" ? JSON.parse(x) : x) as { json?: unknown }),
  );
  return said(rows.map((r) => r.json ?? null));
}

/**
 * «Tus decisiones» for an «Agente»: one line per case he corrected or rejected, numbered as the «Revisora» numbers
 * decisions (d1, d2…): the collection, what the step read, what it proposed, and what he did.
 */
export function caseLines(store: UserStore, r: Reviewed, cases: readonly AgentCase[]): string {
  const types = Object.values(store.schema().types);
  const nameOf = (key: string) => types.find((t) => t.key === key)?.name ?? key;
  return readCases(cases)
    .map((c, i) =>
      [
        `d${i + 1}`,
        nameOf(c.collection),
        c.action,
        `read: ${readOf(store, r.doc, r.step.id, c.run)}`,
        `proposed: ${valuesSaid(c.proposed)}`,
        c.want === "none"
          ? "rejected"
          : `accepted, corrected to: ${valuesSaid(c.corrected) || "(as proposed)"}`,
      ].join(" | "),
    )
    .join("\n");
}

/** Up to `n` cases to measure, newest first: half of them (or fewer) of those he corrected or rejected, the rest right. */
export function measuredCases(cases: readonly AgentCase[], n: number): AgentCase[] {
  const wrong = cases.filter((c) => c.wrong);
  const right = cases.filter((c) => !c.wrong);
  const w = wrong.slice(0, Math.max(Math.ceil(n / 2), n - right.length));
  return [...w, ...right.slice(0, n - w.length)];
}

/** A kept row without what a test said it would do: the row as the engine gave it (record.ts `rowOf`). */
const rowOf = (k: Record<string, unknown>) => {
  const { would: _w, before: _b, ...row } = k;
  return row;
};

/** The steps a case's run kept, but `step`, as the engine takes pinned ones: they do not run again. */
function pinnedOf(
  store: UserStore,
  doc: Automation,
  run: string,
  step: string,
): Record<string, StepRecord> {
  const ids = new Set(doc.steps.map((s) => s.id));
  const out: Record<string, StepRecord> = {};
  for (const s of store.journal.automationRunSteps(run)) {
    if (s.step === ASKED_STEP || s.step === step || !ids.has(s.step)) continue;
    const k = JSON.parse(s.record) as { state?: string; out?: Record<string, number> } & Record<
      string,
      unknown
    >;
    if (k.state !== "done") continue;
    const rows: Record<string, unknown[]> = {};
    for (const [output, n] of Object.entries(k.out ?? {}))
      rows[output] = store.journal
        .automationRunRows(run, s.step, output, 0, n)
        .map((x) => rowOf((typeof x === "string" ? JSON.parse(x) : x) as Record<string, unknown>));
    const { out: _o, writes: _w, ...rest } = k;
    out[s.step] = { ...rest, state: "done", out: rows } as unknown as StepRecord;
  }
  return out;
}

/** The trigger's row of a case's run, as it started: its fields and their label. */
function triggerRowOf(
  store: UserStore,
  run: string,
  trigger: string,
): { json: Record<string, Cell>; label: Label } | null {
  const steps = store.journal.automationRunSteps(run);
  const rec = steps.find((s) => s.step === trigger);
  if (!rec) return null;
  const out = (JSON.parse(rec.record) as { out?: Record<string, number> }).out ?? {};
  for (const [output, n] of Object.entries(out)) {
    if (!n) continue;
    const [x] = store.journal.automationRunRows(run, trigger, output, 0, 1);
    const row = (typeof x === "string" ? JSON.parse(x) : x) as { json?: unknown; label?: Label };
    if (row?.json && typeof row.json === "object" && row.label)
      return { json: row.json as Record<string, Cell>, label: row.label };
  }
  return null;
}

/** An instant as a field keeps it: its `T` and its `Z` are no words. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?$/;

/** The words of a text that say something: of three letters or more, and every figure. */
const telling = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2 || /\p{N}/u.test(w)),
  );

/**
 * Whether a value written again is the one he left. A text says the same thing in other words (`sameThing`); a date, an
 * hour or a figure is the same or it is not. Where he corrected it (`was`), it also has what he put and nothing of what
 * he took out: «Revisar el acta» names the same thing as «Revisar el acta de la junta», and is what he corrected.
 */
function asLeft(got: string, want: string, was: Cell | undefined): boolean {
  if (INSTANT.test(want)) {
    // The same moment, however it is written.
    const [a, b] = [Date.parse(got), Date.parse(want)];
    return Number.isNaN(a) ? got === want : a === b;
  }
  if (!/\p{L}/u.test(want)) return got.trim() === want.trim();
  if (!sameThing(got, want)) return false;
  if (typeof was !== "string") return true;
  const [has, left, before] = [telling(got), telling(want), telling(was)];
  return (
    [...left].every((w) => before.has(w) || has.has(w)) &&
    [...before].every((w) => left.has(w) || !has.has(w))
  );
}

/**
 * Whether what a repetition would write of the case's cell is what he wanted of it: nothing there when he rejected it;
 * when he accepted it, a write that holds what he accepted (what the step proposed, with what he corrected over it).
 */
export function rightFor(
  c: AgentCase,
  records: readonly { collection: string; action: string; after?: Record<string, unknown> }[],
): boolean {
  const mine = records.filter((w) => w.collection === c.collection && w.action === c.action);
  if (c.want === "none") return mine.length === 0;
  if (!mine.length) return false;
  return Object.entries({ ...c.proposed, ...c.corrected }).every(([k, want]) =>
    mine.some((w) => {
      const got = w.after?.[k];
      return typeof want === "string" && typeof got === "string"
        ? asLeft(got, want, c.was[k])
        : JSON.stringify(got ?? null) === JSON.stringify(want);
    }),
  );
}

/** Past the reviewer's cap: the measure stops, and nothing is suggested. */
export class ReviewCapped extends Error {}

/** Repeats the step over one case with `doc` (published, or with the change): whether it gets it right. */
async function repeatCase(
  store: UserStore,
  r: Reviewed,
  doc: Automation,
  c: AgentCase,
  zone: string,
  cap: () => boolean,
): Promise<boolean> {
  const ran = store.journal.automationRun(c.run);
  if (!ran) return false;
  const fields = triggerRowOf(store, c.run, ran.trigger);
  if (!fields) return false;
  const ex = await repeatStep(store, {
    id: r.automation,
    doc,
    trigger: ran.trigger,
    fields,
    step: r.step.id,
    startedBy: STARTED_BY.find((x) => x === ran.startedBy) ?? "user",
    pinned: pinnedOf(store, doc, c.run, r.step.id),
    zone,
    cap,
  });
  const rec = ex?.steps[r.step.id];
  if (!rec) return false;
  if (rec.state === "failed") {
    const why = String(rec.error?.failure?.code ?? rec.error?.rule ?? "");
    if (why.includes("daily-cap")) throw new ReviewCapped();
    return false;
  }
  return rightFor(c, rec.writes?.records ?? []);
}

/** What a review would change of a step: its text, examples (D-118), or both. */
export interface StepChange {
  text: string | null;
  examples: SuggestedCase[];
}

/** The suggestion a change makes of a step, before it is measured. */
const suggestionOf = (r: Reviewed, c: StepChange): InstructionsSuggestion => ({
  id: "",
  automation: r.automation,
  rules: [],
  examples: [],
  text: c.text === null ? null : { step: r.step.id, before: r.text, after: c.text },
  cases: c.examples.length ? { step: r.step.id, add: c.examples } : null,
  before: 0,
  after: 0,
  total: 0,
  at: 0,
  run: null,
});

/** The cases the «Revisora» reads, in the order of its lines (d1, d2…): those he corrected or rejected. */
const readCases = (cases: readonly AgentCase[]) => cases.filter((c) => c.wrong).slice(0, MEASURE);

/**
 * What code keeps of the «Revisora»'s answer, or null when nothing is left. Its text: not the same, nor one that
 * copies the cases. Its examples (D-118): the runs of the lines it named, each made by code, new to the step, and as
 * many as its «Ejemplos» still hold.
 */
export function changeOf(
  store: UserStore,
  r: Reviewed,
  cases: readonly AgentCase[],
  lines: string,
  asked: { text: string | null; examples: readonly string[] },
  zone: string,
): StepChange | null {
  const t = asked.text;
  const text = t?.trim() && t !== r.text && !copiesOutside(t, [lines], r.text) ? t : null;
  const have = agentExamplesOf(r.step.params[AGENT_PARAMS.examples]);
  const read = readCases(cases);
  const runs = new Set(
    asked.examples.flatMap((id) => read[Number(/^d(\d{1,3})$/.exec(id)?.[1] ?? 0) - 1]?.run ?? []),
  );
  const examples: SuggestedCase[] = [];
  for (const run of runs) {
    if (examples.length >= Math.min(EXAMPLES_ASKED, AGENT_EXAMPLES.max - have.length)) break;
    const e = exampleOfRun(store, r.doc, r.step, run, zone);
    if (e && ![...have, ...examples].some((x) => x.read === e.read && x.want === e.want))
      examples.push({ run, ...e });
  }
  return text === null && !examples.length ? null : { text, examples };
}

/**
 * «Medir repitiendo» of an «Agente»: the published step and the step with only the change, each repeated over the same
 * cases (paired), never one an example was made from, nor one that got the very same: it would only be read back.
 */
export async function measureChange(
  store: UserStore,
  r: Reviewed,
  cases: readonly AgentCase[],
  c: StepChange,
  n: number,
  zone: string,
): Promise<{ before: number; after: number; total: number } | null> {
  const doc = withSuggestion(r.doc, suggestionOf(r, c));
  if (doc === r.doc) return null;
  const cap = reviewerCap(store, reviewMeasureKey(MAIL_EXTENSION.id), zone);
  const shown = new Set(c.examples.map((x) => x.read));
  const on = measuredCases(
    shown.size
      ? cases.filter((x) => !shown.has(readOfRun(store, r.doc, r.step, x.run)?.text ?? ""))
      : cases,
    n,
  );
  let before = 0;
  let after = 0;
  for (const c of on) {
    if (await repeatCase(store, r, r.doc, c, zone, cap)) before++;
    if (await repeatCase(store, r, doc, c, zone, cap)) after++;
  }
  return { before, after, total: on.length };
}

/** Why a review did not start: for the logs and the tests. */
export type AgentReviewSkip =
  | "not-personal"
  | "learning-off"
  | "budget"
  | "waiting"
  | "reviewer-off"
  | "busy"
  | "not-his"
  | "today"
  | "few"
  | "nothing-wrong"
  | "not-started";

/**
 * After his answer to a run's proposal (agent.ts `learned`): when one of the «Agente» steps it came from has gathered
 * «Cada cuántas decisiones» new decisions of his, «Revisar instrucciones» reviews its text, and what it measured
 * better waits for him as a suggestion. The suggestion, or why there is none.
 */
export async function reviewAfterAnswer(
  store: UserStore,
  proposal: string,
  hand: { trust: Trust; now: number; zone: string },
): Promise<{ suggestion: InstructionsSuggestion | null } | { skip: AgentReviewSkip }> {
  if (hand.trust !== "personal") return { skip: "not-personal" };
  if (!learningOn(store)) return { skip: "learning-off" };
  if (!maySuggest(store, hand.now)) return { skip: "budget" };
  if (pendingSuggestion(store)) return { skip: "waiting" };
  if (!boniEnabled(store, REVIEW_FLOW)) return { skip: "reviewer-off" };
  if (mailReviewing(store) || agentReviewOf(store)) return { skip: "busy" };
  const p = store.journal.proposal(proposal);
  const run = (p?.view as { run?: { run?: unknown } } | null)?.run?.run;
  const ran = typeof run === "string" ? store.journal.automationRun(run) : null;
  if (!p || p.tool !== ACCEPT_RUN || !ran) return { skip: "not-his" };
  const steps = reviewedSteps(store, ran.automation);
  if (!steps.length) return { skip: "not-his" };
  const state = stateOf(store);
  // At most one review of an «Agente» a day.
  if (state.at !== null && hand.now - state.at < DAY) return { skip: "today" };
  const published = publishedOf(store, REVIEW_FLOW)?.automation;
  const every = reviewEvery(
    published?.steps.find((x) => x.type === BONI_TRIGGERS.decisions)?.params[BONI_PARAMS.every],
    EVERY_DEFAULT,
  );
  const n = Math.min(
    MEASURE,
    Math.max(
      1,
      Number(
        published?.steps.find((x) => x.type === "boni.guideMeasure")?.params[BONI_PARAMS.mails] ??
          MEASURE,
      ) || MEASURE,
    ),
  );
  const parked = parkedItems(store, hand.now);
  let why: AgentReviewSkip = "few";
  for (const r of steps) {
    const item = textItem(r.automation, r.step.id);
    if (parked.has(item)) continue;
    const since = state.steps[item] ?? 0;
    const fresh = r.areas
      .flatMap((a) => handDecisions(store, a.area, Math.max(CASES_READ, every)))
      .filter((d) => d.at > since).length;
    if (fresh < every) continue;
    const cases = casesOf(store, r);
    const lines = caseLines(store, r, cases);
    if (!lines) {
      why = "nothing-wrong";
      continue;
    }
    // Looked at: the next look waits a day, and this step until it gathers as many again.
    saveState(store, { at: hand.now, steps: { ...state.steps, [item]: hand.now } });
    return { suggestion: await review(store, r, cases, lines, n, hand) };
  }
  return { skip: why };
}

/** One run of «Revisar instrucciones» over a step: its pieces read `ctx` (mail.ts `piecesFor`) while it runs. */
async function review(
  store: UserStore,
  r: Reviewed,
  cases: readonly AgentCase[],
  lines: string,
  n: number,
  hand: { now: number; zone: string },
): Promise<InstructionsSuggestion | null> {
  const decisions = cases.length;
  const types = Object.values(store.schema().types);
  let change: StepChange | null = null;
  const ctx: AgentReviewCtx = {
    lines,
    label: CASES_LABEL,
    // The reader asks for its options (the collections a rule may send to): the step's own, by name. No rule of
    // what it answers is used here; only the text.
    options: [
      ...new Set(
        r.areas.map((a) => types.find((t) => t.key === a.collection)?.name ?? a.collection),
      ),
    ],
    decisions,
    measure: async (asked, most) => {
      change = changeOf(store, r, cases, lines, asked, hand.zone);
      const m = change && (await measureChange(store, r, cases, change, most ?? n, hand.zone));
      if (!change || !m) return null;
      ctx.measured = { text: change.text !== null, examples: change.examples.length, ...m };
      return ctx.measured;
    },
  };
  const trigger =
    publishedOf(store, REVIEW_FLOW)?.automation.steps.find(
      (x) => x.type === BONI_TRIGGERS.decisions,
    )?.id ?? "trigger";
  const row: BoniRow = {
    json: { decisions },
    label: label("user", "personal", [{ kind: "code", id: "review" }]),
  };
  setAgentReview(store, ctx);
  // The «Revisora» gets the step's text it may rewrite, bound by code (as the «Lectora»'s, part 2b's first PR).
  setReviewedText(store, r.text);
  let started: string | null = null;
  try {
    const out = await runBoni(
      store,
      REVIEW_FLOW,
      { trigger, fields: row.json },
      { row },
      hand.zone,
    );
    started = "id" in out && typeof out.id === "string" ? out.id : null;
    if (!started)
      console.warn(
        `«Revisar instrucciones» over an «Agente» did not start (${"refused" in out ? out.refused : "error"})`,
      );
  } finally {
    setAgentReview(store, null);
    setReviewedText(store, null);
  }
  const m = ctx.measured;
  if (!started || !ctx.chosen || !change || !m || m.after <= m.before) return null;
  const suggestion: InstructionsSuggestion = {
    ...suggestionOf(r, change),
    id: `a-${hand.now}-${started.slice(0, 8)}`,
    before: m.before,
    after: m.after,
    total: m.total,
    at: hand.now,
    run: started,
  };
  keepSuggestion(store, suggestion);
  markSuggested(store, hand.now);
  // A suggestion is a decision of docs/fiabilidad.md (class B, always asked): his answer judges it (review.ts `judge`).
  store.journal.addDecision({
    id: randomUUID(),
    run: started,
    area: GUIDE_AREA,
    cost: GUIDE_COST,
    p: m.total ? m.after / m.total : 0,
    outcome: "ask",
    detail: {
      suggestion: suggestion.id,
      rules: 0,
      examples: m.examples,
      text: m.text,
      step: r.step.id,
    },
    at: hand.now,
  });
  return suggestion;
}
