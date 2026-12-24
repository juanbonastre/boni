/**
 * What an automation does that a page may not start by itself without the owner's word (docs/automatizaciones.md §5.9,
 * AU-116, phase F17): as a control changes or the page opens nobody pressed anything, so one that writes his data, uses the
 * AI, or tells or asks people something starts only if he said so where he set it (`PageEvent.acts`). Read from the version
 * that runs, each time: a later version that begins to write is held to it too. It says yes for any step it does not know.
 */
import { CALL_TYPE } from "./calls.ts";
import { actionOf, flowStep, readerStep, stepType } from "./catalogue.ts";
import { AGENT_TYPE, CODE_TYPE } from "./code.ts";
import type { Automation, Step } from "./format.ts";
import { PAGE_READ_TYPE, PAGE_SET_TYPE } from "./pageControls.ts";
import { PAGE_SHOW_TYPE } from "./pageShow.ts";
import { ASK_TYPE, NOTIFY_TYPE, REPLY_TYPE } from "./people.ts";
import { stepChanges } from "./writes.ts";

/** What it does besides reading, calculating and showing: `writes` his data, uses the `ai`, `tells` or asks him. */
export const DOES_ALONE = ["writes", "ai", "tells"] as const;
export type DoesAlone = (typeof DOES_ALONE)[number];

function ofStep(
  step: Step,
  context: { collectionNamed(name: string): string | undefined },
): readonly DoesAlone[] {
  const writes = stepChanges(step, context).some((c) => c.actions.some((a) => a.mode !== false));
  if (step.type === AGENT_TYPE || readerStep(step.type)) return writes ? ["writes", "ai"] : ["ai"];
  if (step.type === CODE_TYPE) return writes ? ["writes"] : [];
  if (step.type === NOTIFY_TYPE || step.type === ASK_TYPE) return ["tells"];
  // What the other one does is not in this document: its word is asked as if it did all.
  if (step.type === CALL_TYPE) return DOES_ALONE;
  if (flowStep(step.type)) return [];
  if ([PAGE_SHOW_TYPE, PAGE_READ_TYPE, PAGE_SET_TYPE, REPLY_TYPE].includes(step.type)) return [];
  if (!stepType(step.type)) return ["writes", "ai"];
  return writes || actionOf(step)?.effect === "write" ? ["writes"] : [];
}

/** What `automation` does that needs the owner's word to start by itself, in a fixed order; a step that is off, nothing. */
export function doesAlone(
  automation: Pick<Automation, "steps">,
  context: { collectionNamed(name: string): string | undefined },
): DoesAlone[] {
  const all = new Set(automation.steps.flatMap((s) => (s.settings?.off ? [] : ofStep(s, context))));
  return DOES_ALONE.filter((d) => all.has(d));
}
