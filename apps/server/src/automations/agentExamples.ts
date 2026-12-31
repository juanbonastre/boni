/**
 * An example for an «Agente», made by code of one run of the step he already answered (docs/automatizaciones.md AU-211;
 * D-118): what came into the step and what he left saved of it. «Revisar instrucciones» measures it and suggests it for
 * the step's «Ejemplos» (agentReview.ts); no model writes a word of it.
 *
 * An «Agente» plans, so nothing from outside may reach it as text (A-01, AU-197). An example holds only values a planner
 * may see: one from outside, or kept from the models, is «…». What he corrected has no label that says whether he took it
 * from one of those (a word, a figure), so it is shown only when the run read none at all. A run whose example would show
 * nothing of what came in gives none.
 */

import { closedNow } from "@boni/agent";
import {
  AGENT_EXAMPLES,
  AGENT_PARAMS,
  type AgentExample,
  type AgentRecord,
  type Automation,
  arrowAncestors,
  type Cell,
  isPageAsked,
  type Step,
} from "@boni/automations";
import { type Label, plannerMaySee } from "@boni/entities";
import type { ProposalRow, UserStore } from "@boni/store";
import { runRowOf } from "./acceptRunName.ts";
import { runReadClosed } from "./closed.ts";
import { askedRows } from "./proposal.ts";
import { dayOf } from "./repeat.ts";

/** What stands for a value the step's model never saw. */
export const HIDDEN = "…";
/** The rows an example shows at most: a longer table teaches a sum, not a case. */
const ROWS = 5;
/** One value, at most: a long text is cut, and says so with `HIDDEN`. */
const VALUE = 300;
/** A field's key as a collection has it: one a «Código» made of someone else's words is not shown. */
const KEY = /^[\p{L}\p{N}_-]{1,40}$/u;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const asText = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v ?? null));
const said = (v: unknown) => {
  const s = asText(v).replace(/\s+/g, " ").trim();
  return s.length > VALUE ? `${s.slice(0, VALUE)}${HIDDEN}` : s;
};
const empty = (v: unknown) => v === null || v === undefined || v === "";

interface KeptRow {
  json?: unknown;
  label?: Label;
  fields?: Record<string, { label?: Label }>;
}
const rowsKept = (store: UserStore, run: string, step: string, output: string, limit: number) =>
  store.journal
    .automationRunRows(run, step, output, 0, limit)
    .map((x) => (typeof x === "string" ? JSON.parse(x) : x) as KeptRow);

/** The rows that came into the step in a run, as its run kept them; null when they are more than an example shows. */
function cameIn(store: UserStore, doc: Automation, step: Step, run: string): KeptRow[] | null {
  const rows = doc.arrows
    .filter((a) => a.to.step === step.id)
    .flatMap((a) => rowsKept(store, run, a.from.step, a.from.output, ROWS + 1));
  // «Una vez por fila»: which row each write came from is not kept, so only a run of one row is a case.
  const most = step.params[AGENT_PARAMS.mode] === "perRow" ? 1 : ROWS;
  return rows.length && rows.length <= most ? rows : null;
}

const mayShow = (l: Label | undefined) => l !== undefined && plannerMaySee(l);

/**
 * What came into the step in a run, as an example says it, and whether any of it is shown; null when it is more than an
 * example holds.
 */
export function readOfRun(
  store: UserStore,
  doc: Automation,
  step: Step,
  run: string,
): { text: string; shown: boolean } | null {
  const rows = cameIn(store, doc, step, run);
  if (!rows) return null;
  let shown = false;
  const text = rows
    .map((r) =>
      (isObj(r.json) ? Object.entries(r.json) : ([["", r.json]] as [string, unknown][]))
        .filter(([, v]) => !empty(v))
        .map(([key, v]) => {
          const mine = mayShow(r.fields?.[key]?.label ?? r.label);
          if (mine) shown = true;
          return `${key ? `${KEY.test(key) ? key : HIDDEN}: ` : ""}${mine ? said(v) : HIDDEN}`;
        })
        .join("\n"),
    )
    .join("\n\n");
  return { text, shown };
}

/** The lines of what a step's model read by itself. */
const READS: ReadonlySet<string> = new Set(["find", "get", "count", "sum", "code", "tool"]);
/** The rows of one step looked at for something hidden, at most: with more, it counts as hidden. */
const LOOKED = 200;

/**
 * Whether nothing the run had read when the step proposed is kept from a planner: every row of the steps before it, and
 * what the step's model searched by itself.
 */
function readNothingHidden(store: UserStore, doc: Automation, step: Step, run: string): boolean {
  const before = arrowAncestors(doc, step.id);
  return store.journal.automationRunSteps(run).every((s) => {
    const record = JSON.parse(s.record) as {
      out?: Record<string, number>;
      agent?: AgentRecord;
    };
    if (s.step === step.id)
      return (record.agent?.units ?? []).every(
        // A run from before `handles` was kept does not say what its reads were.
        (u) =>
          !u.more &&
          u.lines.every((l) => (READS.has(l.op) ? u.handles === false : l.op !== "hidden")),
      );
    return (
      !before.has(s.step) ||
      Object.entries(record.out ?? {}).every(
        ([output, n]) =>
          n <= LOOKED &&
          rowsKept(store, run, s.step, output, n).every((r) =>
            [r.label, ...Object.values(r.fields ?? {}).map((f) => f.label)].every(mayShow),
          ),
      )
    );
  });
}

/** The rows a run saved, as they are now. */
const savedBy = (store: UserStore, run: string) =>
  store
    .log({ run })
    .filter((op) => op.kind === "create" && op.undoes === null)
    .map((op) => op.target);

/** Whether he keeps from the models now something a run read, or a row it saved: no example is made of it, or given. */
export function runClosed(store: UserStore, run: string): boolean {
  const closed = closedNow(store);
  return closed.some && (runReadClosed(store, run) || closed.any(savedBy(store, run)));
}

/** Whether a row a run saved is no longer there: undone, or deleted since. */
const undone = (store: UserStore, run: string) =>
  savedBy(store, run).some((id) => store.get(id, { body: false })?.entity.deleted !== undefined);

/** What became of the row at `at` of what a run asked: its proposal, or the run's when one card held them all. */
const answerTo = (proposals: readonly ProposalRow[], at: number) =>
  proposals.find((p) => runRowOf(p) === at) ?? proposals.find((p) => runRowOf(p) === null);

/**
 * The example a run of the step makes, or null: it asked for more than rows to create, he has not answered all of it,
 * one went into a record he had, a row it saved is gone or closed to the models, its reads are its own code's, it does
 * not fit, or it would show nothing that came in.
 */
export function exampleOfRun(
  store: UserStore,
  doc: Automation,
  step: Step,
  run: string,
  zone: string,
): AgentExample | null {
  const ran = store.journal.automationRun(run);
  const first = ran?.proposal ? store.journal.proposal(ran.proposal) : null;
  if (!ran?.started || !first || step.params[AGENT_PARAMS.reads] === "code") return null;
  const read = readOfRun(store, doc, step, run);
  if (!read?.shown || runClosed(store, run) || undone(store, run)) return null;
  const clear = readNothingHidden(store, doc, step, run);

  const proposals = store.journal.proposalsOf(first.run);
  const asked = askedRows(store, run).map((a, at) => ({ a, p: answerTo(proposals, at) }));
  const want: string[] = [];
  for (const { a, p } of asked) {
    if (a.step !== step.id) continue;
    if (isPageAsked(a) || a.change.kind !== "create") return null;
    if (p?.status !== "accepted" && p?.status !== "rejected") return null;
    if (p.edits?.into || p.edits?.type) return null;
    if (p.status === "rejected") continue;
    const { collection, fields } = a.change;
    const cell = step.connections?.find((c) => c.collection === collection)?.create;
    const lines = [collection];
    // Only what the AI decides: a fixed field is the code's (AU-52).
    for (const key of (cell && cell.fields) || []) {
      const edit = p.edits?.values?.[key];
      const v = (edit ? edit.to : (a.values[key]?.value ?? fields[key])) as Cell | undefined;
      if (empty(v)) continue;
      const l = a.values[key]?.label;
      const mine = edit ? clear : l === undefined || plannerMaySee(l);
      lines.push(`  ${key}: ${mine ? said(v) : HIDDEN}`);
    }
    want.push(lines.join("\n"));
  }
  const example = { day: dayOf(ran.started, zone), read: read.text, want: want.join("\n") };
  return example.read.length <= AGENT_EXAMPLES.text && example.want.length <= AGENT_EXAMPLES.text
    ? example
    : null;
}
