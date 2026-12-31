/**
 * «Medir repitiendo» (docs/automatizaciones.md §5.17, AU-211 part 2b): a change of a model step's text is measured by
 * repeating the step as he published it, with only that change, over cases he already decided — never with a reading
 * of its own (`readOnce`), so what is measured is what would run. Each repetition is a test of the engine (`test`:
 * nothing written, nothing kept, no run), from the trigger with the row the case started with, up to the measured step
 * and no further; the steps before it run as published (code), or come pinned from the case's own run.
 *
 * Measuring spends the reviewer's own cap: its model calls count, before each one, in the day's count the mail
 * reviewer's measure always had (`reader:ext:<extension>:measure`, 45 a day), whichever step is measured. Past it no
 * model is called and the step fails: the measure stops there and nothing is suggested.
 */

import {
  type Automation,
  CannotRun,
  type Cell,
  REVIEW_CAP,
  runTest,
  type StartedBy,
  type StepRecord,
  type TestExecution,
} from "@boni/automations";
import type { Label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { aiFor } from "./ai.ts";
import { sandboxBox } from "./box.ts";
import { runDeps } from "./service.ts";

/** The reviewer's day of measuring, in the account's count but never in the mail's own (P13), so measuring leaves no mail unread. */
export const REVIEW_MEASURE_PER_DAY = REVIEW_CAP.perDay;
/** Its count in the journal: the old agent's key for the mail extension's measure budget (P13). */
export const reviewMeasureKey = (extension: string) => `reader:ext:${extension}:measure`;

/** The civil day of `now` in `zone`, as the journal counts it (the old agent's `today`). */
export const dayOf = (now: number, zone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/**
 * The cap a measure's model calls go through: asked before each call, it counts the one it lets go (conservative, as
 * `mailCap.ts`: a call that fails afterwards still counted) and refuses one past the day's.
 */
export function reviewerCap(
  store: UserStore,
  key: string,
  zone: string,
  perDay = REVIEW_MEASURE_PER_DAY,
  now: () => number = Date.now,
): () => boolean {
  return () => {
    const day = dayOf(now(), zone);
    if (store.journal.spent(day, key) >= perDay) return false;
    store.journal.spend(day, key, 1);
    return true;
  };
}

/** One repetition: the version measured, where it starts and with what, and the step it stops at. */
export interface Repetition {
  /** The automation's id, and its published version with the change (or without it, for «before»). */
  id: string;
  doc: Automation;
  trigger: string;
  fields: { json: Record<string, Cell>; label: Label };
  step: string;
  /** As the case started: a mail's run started alone (`schedule`), so «Regla del remitente» applies. */
  startedBy: StartedBy;
  /** Steps before `step` whose record the case's run kept: they do not run again. */
  pinned?: Record<string, StepRecord>;
  zone: string;
  cap: () => boolean;
}

/**
 * Repeats a published step as a test (nothing written, no run kept): the execution, or null when the version cannot
 * run that far (a problem the editor would show). Its model calls go through `cap` and are kept under the
 * automation's tests, as «Probar»'s.
 */
export async function repeatStep(store: UserStore, r: Repetition): Promise<TestExecution | null> {
  const hand = { device: "", now: Date.now(), trust: "personal" as const, zone: r.zone };
  // A document kept nowhere, and no run: `runDeps` only tries it (it refuses a run of an unsaved document).
  const unsaved = { id: r.id, automation: r.doc };
  const deps = runDeps(store, unsaved, hand, sandboxBox());
  const ai = aiFor(store, `test:${r.id}`, true, r.cap);
  try {
    return await runTest(
      {
        automation: r.doc,
        trigger: r.trigger,
        fields: r.fields,
        startedBy: r.startedBy,
        prints: {},
        step: r.step,
        published: true,
        kept: {},
        ...(r.pinned ? { pinned: r.pinned } : {}),
      },
      { ...deps, ...(ai ? { ai } : {}) },
    );
  } catch (e) {
    if (e instanceof CannotRun) return null;
    throw e;
  }
}

/** The rows a repeated step gave on its main output, or why it gave none: it failed (the cap, a refusal, a fault). */
export function repeatedRows(
  ex: TestExecution,
  step: string,
): { rows: Record<string, Cell>[] } | { failed: string } {
  const rec = ex.steps[step];
  if (!rec) return { rows: [] };
  if (rec.state === "failed")
    return { failed: String(rec.error?.failure?.code ?? rec.error?.rule ?? "failed") };
  const out = Object.values(rec.out).flat() as { json?: Record<string, Cell> }[];
  return { rows: out.flatMap((r) => (r?.json ? [r.json] : [])) };
}
