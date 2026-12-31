/**
 * The moment a run was for, when something other than a hand started it: its hour, or when a situation of his began or ended (D-127).
 * What asks him something then, a call among others, goes by it: how late is too late, and what is not in the way.
 */
import { SITUATION_TYPE } from "@boni/automations";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { stillHolds } from "../situations.ts";
import { situationOfRun } from "./situation.ts";

const MIN = 60_000;

export interface Moment {
  at: number;
  /** How late it may still ask for his attention; absent, as late as anything else. */
  late?: number;
  /** An event of his that ends within so long of it is the one he comes from. */
  leaving?: number;
}

/** Null for a hand's, and for a repeat of any. */
export function momentOf(
  r: Pick<AutomationRunRow, "slot" | "startedBy" | "retryOf" | "fields">,
): Moment | null {
  if (r.startedBy !== SITUATION_TYPE || r.retryOf !== null)
    return r.slot === null ? null : { at: r.slot };
  const { date } = JSON.parse(r.fields) as { date?: unknown };
  // His phone may have had no network as it happened.
  return typeof date === "number" ? { at: date, late: 30 * MIN, leaving: 30 * MIN } : null;
}

/** Whether what started a run still holds: the situation it waited for goes on as then. True for any other run. */
export function stillDue(store: UserStore, run: string, now: number): boolean {
  const r = store.journal.automationRun(run);
  if (!r || !momentOf(r)?.late) return true;
  const of = situationOfRun(store, r);
  return !!of && stillHolds(store, of, now);
}
