/**
 * The row «Falla una automatización» gives (docs/automatizaciones.md §5.9, AU-118): which automation failed, in which step,
 * why, when and its run, in the code's words (notices.ts), never what a row or a code wrote. For a run, of the one that
 * failed; for «Probar», of the last failure that this trigger would have heard, or a sample when there is none.
 */
import { codeLabel } from "@boni/agent";
import { type Automation, type Cell, FAILURE_ROW, FAILURE_TYPE } from "@boni/automations";
import type { Label } from "@boni/entities";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { hearsOf, mayHear } from "./calls.ts";
import { noRoom } from "./mailAgain.ts";
import { failureOf, NOTICE_REASONS } from "./notices.ts";

/** How many of an automation's last failures «Probar» looks through for one this trigger would have heard. */
const LOOKED = 20;

/** What a run that failed gives the ones that hear it. */
export function failureRow(store: UserStore, r: AutomationRunRow): Record<string, Cell> {
  const f = failureOf(store, r);
  return {
    [FAILURE_ROW.automation]: r.automation,
    [FAILURE_ROW.name]: f.name,
    [FAILURE_ROW.step]: f.step,
    [FAILURE_ROW.reason]: f.reason,
    [FAILURE_ROW.date]: r.ended ?? r.at,
    [FAILURE_ROW.run]: r.id,
  };
}

/** What `trigger` of `a` is tried with, when it is a «Falla una automatización»; null for any other. */
export function failureTestRow(
  store: UserStore,
  a: Automation,
  trigger: string,
  now: number,
): { json: Record<string, Cell>; label: Label } | null {
  const step = a.steps.find((s) => s.id === trigger);
  if (step?.type !== FAILURE_TYPE) return null;
  const of = hearsOf(step);
  let last: AutomationRunRow | null = null;
  for (const { id } of store.journal.automations()) {
    if (id === a.id || (of && !of.has(id))) continue;
    const r = store.journal
      .automationRuns(id, { filter: "failed", limit: LOOKED })
      .find((x) => !noRoom(x) && mayHear(store, x, of));
    if (r && (!last || r.at > last.at)) last = r;
  }
  const json = last
    ? failureRow(store, last)
    : {
        [FAILURE_ROW.automation]: "",
        [FAILURE_ROW.name]: "Otra automatización",
        [FAILURE_ROW.step]: "Un paso",
        [FAILURE_ROW.reason]: NOTICE_REASONS.other,
        [FAILURE_ROW.date]: now,
        [FAILURE_ROW.run]: "",
      };
  return { json, label: codeLabel("failure") };
}
