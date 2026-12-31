/**
 * What is kept of a run and what is pinned on a draft (docs/automatizaciones.md §5.8, phase F14d S2: AU-99, AU-93,
 * AU-100), shared by «Probar» (service.ts) and a run for real (runs.ts): one step's record and rows into the
 * store's tables of runs, a step's record read back as the screen sees it, and the pins of a draft.
 *
 * A step's record is kept as the engine gave it, but for its rows, which go apart, 50 to a chunk (as a kept test's),
 * and for its «Código»'s writes, of which it keeps the counts: what it saved, asked or would save. The rows of the
 * log are the operations it saved, each with the run's id (AU-18); the record says how many, never which.
 */

import {
  type AnyAsked,
  type Automation,
  type Cell,
  type Execution,
  isTrigger,
  outputsOf,
  type Row,
  type StepRecord,
  type StepWrites,
  stepPrints,
  WEB_LIMITS,
} from "@boni/automations";
import { newId } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { sha256 } from "../sha256.ts";
import { closeKept } from "./closed.ts";
import type { KeptRecord } from "./service.ts";

const BASE32 = "0123456789abcdefghjkmnpqrstvwxyz";
/** The id after `id` in the ids' order: its last character up by one, carrying as in a sum. */
function after(id: string): string {
  const chars = id.split("");
  for (let i = chars.length - 1; i > 1; i--) {
    const n = BASE32.indexOf(chars[i] as string);
    if (n < BASE32.length - 1) {
      chars[i] = BASE32[n + 1] as string;
      return chars.join("");
    }
    chars[i] = "0";
  }
  return chars.join("");
}
let lastRunId = "";

/**
 * A run's id: what every operation it saves carries in the log (`ops.run`). Each is after the one before, even in the
 * same millisecond (a missed hour and a run cut by a restart are kept at the same instant at start-up): «Ejecuciones»
 * lists runs by when they were asked and then by id (`automationRuns`), and a streak of failures is opened by the
 * first one kept (`streakMark`), so two runs of one instant are listed in the order they were kept (AU-99, AU-102).
 */
export function newRunId(): string {
  const fresh = newId("o").replace(/^o_/, "r_");
  lastRunId = fresh > lastRunId ? fresh : after(lastRunId);
  return lastRunId;
}

/** What a step's «Código» saved, asked or would save, in a run's record: counts, never the rows. */
export interface WritesCount {
  saved: number;
  asked: number;
  /** A test: what it would save (AU-181). */
  would: number;
}

/** A step's record as a run keeps it: the engine's, with counts for its rows and its writes. */
export type RunRecord = Omit<StepRecord, "out" | "writes"> & {
  out: Record<string, number>;
  writes?: WritesCount;
};

/** A step of a run as the screen sees it (AU-99): its record. Steps the run did not reach have none. */
export type RunStepView = RunRecord;

const writesCount = (w: StepWrites | undefined): WritesCount | undefined => {
  if (!w || w.records.length === 0) return undefined;
  const n = w.records.length;
  return w.kind === "applied"
    ? { saved: n, asked: 0, would: 0 }
    : w.kind === "asked"
      ? { saved: 0, asked: n, would: 0 }
      : { saved: 0, asked: 0, would: n };
};

/** One step's record without its rows. */
export function recordOfStep(record: StepRecord): RunRecord {
  const { out, writes, ...rest } = record;
  const counted = writesCount(writes);
  return {
    ...rest,
    out: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])),
    ...(counted ? { writes: counted } : {}),
  };
}

/** Keeps one decided step of a run, `n` its place in the order: its record and its rows, in one transaction. */
export function keepStep(
  store: UserStore,
  run: string,
  n: number,
  step: string,
  record: StepRecord,
): void {
  const rows: Record<string, string[]> = {};
  // Of what a web gave, the first rows; how many there were is in its record (IN-12).
  const kept = record.web
    ? {
        ...record,
        out: Object.fromEntries(
          Object.entries(record.out).map(([k, v]) => [k, v.slice(0, WEB_LIMITS.keptRows)]),
        ),
      }
    : record;
  for (const [output, list] of Object.entries(kept.out))
    rows[output] = list.map((r) => JSON.stringify(r));
  store.journal.keepAutomationRunStep(run, {
    step,
    n,
    record: JSON.stringify(recordOfStep(kept)),
    rows,
  });
}

/** The step under which a run keeps what it asked for the owner to accept, and its whole reply: no step has this id. */
export const ASKED_STEP = "";

/** A run's reply as its view gives it (AU-202): the «Responder» that gave it and its text, whole and plain. */
export interface KeptReply {
  step: string;
  text: string;
}

/**
 * Keeps what a run asked (the engine's `asked`, in order), for the proposal S3 makes of it (AU-193), and its reply
 * whole (AU-202): its line carries only the first characters. Both go when the run's steps do (AU-103).
 */
export function keepAsked(
  store: UserStore,
  run: string,
  asked: readonly AnyAsked[],
  reply?: KeptReply,
): void {
  if (!asked.length && !reply) return;
  store.journal.keepAutomationRunStep(run, {
    step: ASKED_STEP,
    n: -1,
    record: JSON.stringify({
      asked: asked.length,
      ...(reply ? { reply: { step: reply.step, text: reply.text } } : {}),
    }),
    rows: asked.length ? { asked: asked.map((a) => JSON.stringify(a)) } : {},
  });
}

/** The reply a run kept whole (AU-202), or null: it gave none, its steps are gone, or a server of before ran it. */
export function replyKept(store: UserStore, run: string): KeptReply | null {
  const kept = store.journal.automationRunSteps(run).find((s) => s.step === ASKED_STEP);
  return kept ? ((JSON.parse(kept.record) as { reply?: KeptReply }).reply ?? null) : null;
}

/**
 * A whole «Probar» kept as a run marked as a test (AU-99): the draft as it ran, each step's record and rows. It saved
 * nothing, so it has nothing to undo; «Probar paso» is not kept. It is no operation of the log.
 */
export function keepTestRun(
  store: UserStore,
  id: string,
  a: Automation,
  e: Execution,
  request: { trigger: string; fields: Record<string, Cell> },
  hand: { device: string },
): string {
  const run = newRunId();
  store.journal.createAutomationRun({
    id: run,
    automation: id,
    version: null,
    test: true,
    state: "running",
    trigger: request.trigger,
    fields: JSON.stringify(request.fields),
    startedBy: "user",
    device: hand.device,
    retryOf: null,
    at: e.started,
    started: e.started,
    doc: JSON.stringify(a),
  });
  e.order.forEach((step, n) => {
    const record = e.steps[step];
    if (record) keepStep(store, run, n, step, record);
  });
  keepAsked(store, run, [], e.reply);
  store.journal.endAutomationRun(run, {
    state: e.state,
    ended: e.started + e.ms,
    ms: e.ms,
    step: e.error?.step ?? null,
    error: e.error ? JSON.stringify(e.error) : null,
    line: JSON.stringify({ writes: [], asked: [], outside: false }),
  });
  return run;
}

/** A pinned output as the screen sees it (AU-93): when it was tested, how many rows by output, and whether the step changed since. */
export interface PinView {
  at: number;
  out: Record<string, number>;
  stale: boolean;
}

/**
 * The pins of a draft's steps that are still in it, with `prints` the draft's of now. A pinned trigger is compared
 * with the print it has with the fields of its own pinned row (`triggerPrint`), not with the last test's: pinned from
 * a run (AU-100), its row is that run's, and only a change of the step makes it stale.
 */
export function pinsView(
  store: UserStore,
  id: string,
  a: Automation,
  prints: Readonly<Record<string, string>>,
  tested: Readonly<Record<string, Record<string, Cell>>>,
): Record<string, PinView> {
  const steps = new Set(a.steps.map((s) => s.id));
  const out: Record<string, PinView> = {};
  for (const p of store.journal.automationPins(id)) {
    if (!steps.has(p.step)) continue;
    const k = JSON.parse(p.record) as KeptRecord;
    const output = triggerOutput(a, p.step);
    const [first] = output
      ? (store.journal.automationPinRows(id, p.step, output, 0, 1) as Row[])
      : [];
    const now = first ? triggerPrint(a, tested, p.step, first.json, sha256) : prints[p.step];
    out[p.step] = { at: p.at, out: k.out, stale: now !== p.print };
  }
  return out;
}

/** A kept row without what a test said it would do: the row as the engine gave it. */
const rowOf = (k: Row & { would?: unknown; before?: unknown }): Row => {
  const { would: _w, before: _b, ...row } = k;
  return row;
};

/**
 * The pinned steps of a draft as the engine takes them (AU-93): each one's record with its pinned rows read back,
 * each row with the label it had. Steps no longer in the draft are not given.
 */
export function pinnedRecords(
  store: UserStore,
  id: string,
  a: Automation,
): {
  records: Record<string, StepRecord>;
  pins: Map<string, { print: string; at: number; record: string; rows: Record<string, string[]> }>;
} {
  const steps = new Set(a.steps.map((s) => s.id));
  const records: Record<string, StepRecord> = {};
  const pins = new Map<
    string,
    { print: string; at: number; record: string; rows: Record<string, string[]> }
  >();
  for (const p of store.journal.automationPins(id)) {
    if (!steps.has(p.step)) continue;
    const k = JSON.parse(p.record) as KeptRecord;
    const rows: Record<string, Row[]> = {};
    const kept: Record<string, string[]> = {};
    for (const [output, n] of Object.entries(k.out)) {
      const list = store.journal.automationPinRows(id, p.step, output, 0, n) as Row[];
      rows[output] = list.map(rowOf);
      kept[output] = list.map((r) => JSON.stringify(r));
    }
    const { out: _o, wouldWrite: _w, trigger: _t, clock: _c, would: _wd, ...rest } = k;
    records[p.step] = { ...rest, state: "done", out: rows };
    pins.set(p.step, { print: p.print, at: p.at, record: p.record, rows: kept });
  }
  return { records: closeKept(store, a, records, (s) => pins.get(s)?.at ?? 0), pins };
}

/**
 * The print a trigger's pinned output has in a draft: the trigger's with the fields of the row it gave (AU-94), as
 * `stepPrints` makes it for a test with those fields.
 */
export function triggerPrint(
  a: Automation,
  tested: Readonly<Record<string, Record<string, Cell>>>,
  trigger: string,
  fields: Record<string, Cell>,
  digest: (text: string) => string,
): string {
  return stepPrints(a, { ...tested, [trigger]: fields }, digest)[trigger] ?? "";
}

/** The first output of a trigger step: where its one row comes out. */
export const triggerOutput = (a: Automation, trigger: string): string | undefined => {
  const s = a.steps.find((x) => x.id === trigger);
  return s && isTrigger(s) ? outputsOf(s)[0] : undefined;
};
