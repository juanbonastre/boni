/**
 * A turn's plan step by step on the new engine (docs/automatizaciones.md AU-267, F16): the document of a plan the
 * translator does not say as «Colección» steps with the same labels (`TURN_STEPS`). The engine keeps the order, runs
 * what a condition lets run (a «Si»), walks a list (one unit per item) and waits for the owner in the step that asked;
 * the agent, inside the turn, works out every value from the plan's own expressions and does each step with the code
 * of always (`execStep`), so its labels, its calls to the policy and its cards are the ones it always had.
 *
 * Nothing of the plan is in the document but its steps' ids: no value, no expression and no quoted word travels in the
 * engine's rows, so the engine decides nothing by them. It is never kept, shown or saved.
 */
import {
  type Arrow,
  type Automation,
  BONI_ACTION_TYPE,
  BONI_PARAMS,
  BONI_VALUE,
  FORMAT,
  MAIN,
  OUT,
  type ParamValue,
  type StepSettings,
} from "@boni/automations";
import type { Plan } from "./plan.ts";

/** What a step of the document asks the agent for: whether a plan step runs, the items it walks, or to do it. */
export const TURN_PART = { when: "turn.when", items: "turn.items", run: "turn.step" } as const;
export type TurnPart = (typeof TURN_PART)[keyof typeof TURN_PART];
/** The field of an item's row that says which item of the list it is. */
export const TURN_ITEM = "item";

/** A turn's plan as the document the engine runs step by step, and which plan step each of its steps asks for. */
export interface TurnBySteps {
  automation: Automation;
  /** The plan step (its place in the plan) and the part of it an automation step asks the agent for. */
  part: (automationStep: string) => { at: number; part: TurnPart } | null;
}

/**
 * The document of `plan`, with the turn's limits. Each plan step is one «Acción de Boni»; before it, with `when`, one
 * that says whether it runs and a «Si», and with `each`, one that gives a row per item. What follows hangs from the
 * step and from the last one that always gives a row (`anchor`), so it runs once whatever the branch or the list did.
 * `from`: the plan step it starts at (a rehearsal runs dry only what comes after it, AU-261).
 */
export function turnBySteps(
  plan: Plan,
  id: string,
  limits: NonNullable<Automation["settings"]>["limits"],
  from = 0,
): TurnBySteps {
  const steps: Automation["steps"] = [
    { id: "trigger", name: "Disparado por el usuario", type: "manual", params: { fields: [] } },
  ];
  const arrows: Arrow[] = [];
  const parts = new Map<string, { at: number; part: TurnPart }>();
  // Runs once with whatever reached it, and only when something did.
  const settings: Partial<StepSettings> = { continueEmpty: false };
  // The last step that always gives a row, and all that the next one hangs from: it first, so the next always runs.
  let anchor: Arrow["from"] = { step: "trigger", output: MAIN };
  let tail: Arrow["from"][] = [anchor];
  const add = (
    step: string,
    name: string,
    type: string,
    params: Record<string, ParamValue>,
    feeds: readonly Arrow["from"][],
  ): Arrow["from"] => {
    steps.push({ id: step, name, type, params, settings });
    for (const f of feeds) arrows.push({ from: f, to: { step, input: MAIN } });
    return { step, output: MAIN };
  };
  const ask = (at: number, step: string, name: string, part: TurnPart, feeds: Arrow["from"][]) => {
    parts.set(step, { at, part });
    // One unit per item where the rows that reach it are items.
    const perRow = part === TURN_PART.run && plan.steps[at]?.each !== undefined;
    return add(
      step,
      name,
      BONI_ACTION_TYPE,
      { [BONI_PARAMS.action]: part, ...(perRow ? { [BONI_PARAMS.mode]: "perRow" } : {}) },
      feeds,
    );
  };
  for (const [at, s] of plan.steps.entries()) {
    if (at < from) continue;
    const own = `p-${s.id}`;
    let feed = tail;
    if (s.when !== undefined) {
      anchor = ask(at, `${own}-when`, `${s.id} · condición`, TURN_PART.when, feed);
      const where = [{ field: BONI_VALUE, op: "checked" }];
      const branch = add(`${own}-if`, `${s.id} · si`, "if", { where }, [anchor]);
      feed = [{ ...branch, output: OUT.yes }];
    }
    if (s.each !== undefined)
      feed = [ask(at, `${own}-items`, `${s.id} · elementos`, TURN_PART.items, feed)];
    const done = ask(at, own, s.id, TURN_PART.run, feed);
    if (s.when === undefined && s.each === undefined) anchor = done;
    tail = anchor.step === done.step ? [done] : [anchor, done];
  }
  return {
    automation: {
      format: FORMAT,
      id,
      version: 0,
      name: "Turno",
      steps,
      arrows,
      settings: { limits },
    },
    part: (step) => parts.get(step) ?? null,
  };
}
