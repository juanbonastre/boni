import type { Failed } from "./fails.ts";

/** One evaluation's result, as the «Modelos» page shows it (decided 2026-10-24: a model changes a role only after it). */
export interface EvalResult {
  /** Cases as expected, of all. */
  right: number;
  total: number;
  /** Cases it got wrong outright (for the decider: decided and wrong; asking the owner is not wrong). */
  wrong: number;
  /** Cases whose answer is shown as it helps most (a list for several mails, a chart for numbers to compare). */
  shown?: number;
  /**
   * For a decider: at each level of the confidence it declared, how many it decided alone and how many of those
   * were right (docs/fiabilidad.md §3.3: a model that says 0.8 and is right 6 in 10 shows here).
   */
  calibration?: { from: number; to: number; judged: number; right: number }[];
  /** What it cost, in dollars, when the provider said so. */
  cost: number;
  tokens: number;
  cases: {
    name: string;
    ok: boolean;
    /** Why it failed, in the evaluation's own words for the logs (English, a code, never painted). */
    note: string;
    /** Why it failed, as fixed codes the page says in words (task 132): who failed and what. */
    failed?: Failed;
    /** For a case not as expected: how its run ended and its plan, step by step (printed by eval.ts). */
    detail?: string;
    /** How its answer is shown, when it could be shown better ("" or absent: well shown). */
    format?: string;
  }[];
}
