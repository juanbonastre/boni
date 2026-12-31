/** The account's models, as the AI steps and Boni's own pieces both ask for them. */
import type { UserStore } from "@boni/store";
import type { AccountModels } from "../models.ts";

/** What the port needs of «Modelos». */
export type AiModels = Pick<AccountModels, "stepProvider" | "overBudget">;

/**
 * How runs reach «Modelos»: main.ts sets it once, with the account a store is of. Without it (a server with no data
 * folder, a test that sets none) no run has a port, and the AI steps are `step.unknownType` as before F15.
 */
export interface AutomationModels {
  models: AiModels & Pick<AccountModels, "resolveModel" | "offered">;
  accountOf(store: UserStore): number | null;
  /** The clock the runs' model calls are kept with: the server's, which «Modelos» counts the month's spending by. */
  now?: () => number;
}

let wired: AutomationModels | null = null;

/** Sets (or, with null, clears) how runs reach «Modelos». */
export function wireAutomationModels(m: AutomationModels | null): void {
  wired = m;
}

/** The clock the model calls are kept with, when the server gave one. */
export const modelClock = (): { now?: () => number } => (wired?.now ? { now: wired.now } : {});

/** «Modelos» of the account `store` is of, when the server has them. */
export function modelsOf(
  store: UserStore,
): { models: AutomationModels["models"]; account: number } | null {
  const account = wired?.accountOf(store) ?? null;
  return wired && account !== null ? { models: wired.models, account } : null;
}
